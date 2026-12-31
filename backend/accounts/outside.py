"""Opens the software for other devices, with a link that stays the same: the free fixed domain of an ngrok account.

The main admin types the ngrok token once. ngrok's Python library runs inside this server and is downloaded once. Only
this server is behind the link, never MySQL, and everybody still needs a login. The link is on until the main admin
turns it off: a restart of the server, for an update, opens the same link again.
"""
import hashlib
import importlib
import io
import json
import logging
import re
import sys
import threading
import time
import urllib.request
import zipfile

from django.conf import settings
from django.http import HttpResponseRedirect
from rest_framework.response import Response

from .base import Base, Refused

VERSION = '1.8.0'
FILE = ('https://files.pythonhosted.org/packages/4f/e5/e2227113ab8d197ec0eb9270ea6c052ddc53fb27c20dda99a4b5a7a1b1ff/'
        f'ngrok-{VERSION}-cp310-abi3-win_amd64.whl')
SHA256 = 'b12dd8a0f8b11f189ade25aed923c4783f82d599c4011d383c6255d5f226fdde'
SERVER = '127.0.0.1:8770'
GAP = 10  # seconds between two tries
TRIES, RESTART_TRIES = 6, 60  # after a restart nobody waits at the screen, and the internet may come later
NOT_HERE = ('The link is on, but this laptop\'s internet cannot open it. A phone on the same WiFi will have the same '
            'problem: turn off its WiFi and use mobile data.')
log = logging.getLogger(__name__)


class Problem(Exception):
    """A problem that the person can understand from its text. Trying again does not help."""


def saved():
    """What is kept on this laptop: token, domain, and if the link should be on."""
    try:
        return json.loads((settings.OUTSIDE_FOLDER / 'ngrok.json').read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return {}


def keep(**new):
    settings.OUTSIDE_FOLDER.mkdir(parents=True, exist_ok=True)
    (settings.OUTSIDE_FOLDER / 'ngrok.json').write_text(json.dumps(saved() | new), encoding='utf-8')


def library():
    """ngrok's library. It is downloaded once, and used only when it is exactly the file that we checked."""
    folder = settings.OUTSIDE_FOLDER / f'ngrok-{VERSION}'
    if not (folder / 'ready.txt').exists():
        with urllib.request.urlopen(FILE, timeout=60) as page:
            data = page.read()
        if hashlib.sha256(data).hexdigest() != SHA256:
            raise OSError('the ngrok program did not come complete')
        zipfile.ZipFile(io.BytesIO(data)).extractall(folder)
        (folder / 'ready.txt').write_text('ok')
    if str(folder) not in sys.path:
        sys.path.append(str(folder))
    try:
        return importlib.import_module('ngrok')
    except ImportError as error:
        raise Problem(f'Windows or the antivirus did not let the ngrok program start. ({error})') from error


def meaning(said, domain):
    """What to do about an answer of ngrok that another try cannot change, or None."""
    code = re.search(r'ERR_NGROK_(\d+)', said)
    code = code[1] if code else ''
    if code in ('105', '106', '107', '4018') or 'authtoken' in said.lower():
        return 'ngrok does not accept this token. Press Change token and copy it once more from the ngrok page.'
    if code and code != '334':
        about = f' The link was {domain}. If your domain on the ngrok page is another one, press Change token and type it.' if domain else ''
        return f'ngrok did not open the link. It says: {said[:300]}{about}'
    return None


def opens(link):
    """Opens the link the way a person here would. ngrok needs a moment, so more than one try."""
    for wait in (0, 3, 5):
        time.sleep(wait)
        try:
            with urllib.request.urlopen(link + '/health', timeout=10) as page:
                if json.loads(page.read()).get('ok') is True:
                    return True
        except (OSError, ValueError):
            pass
    return False


class Tunnel:
    """One at a time. The states: off, starting, on."""

    def __init__(self):
        self.lock = threading.Lock()
        self.one = threading.Lock()  # only one run talks to ngrok
        self.state, self.link, self.error, self.note, self.turn = 'off', '', '', '', 0

    @property
    def host(self):
        return self.link.removeprefix('https://')

    def json(self):
        kept = saved()
        return {'state': self.state, 'link': self.link, 'error': self.error, 'note': self.note,
                'ready': bool(kept.get('token')), 'domain': kept.get('domain', '')}

    def start(self, tries=TRIES):
        with self.lock:
            if self.state != 'off':
                return
            self.turn += 1
            self.state, self.error, self.note = 'starting', '', ''
            threading.Thread(target=self.run, args=(self.turn, tries), daemon=True).start()

    def resume(self):
        """At the start of the server: on again when it was on. Tells the link, if there is one."""
        kept = saved()
        if kept.get('on') and kept.get('token'):
            self.start(RESTART_TRIES)
            return kept.get('domain')

    def stop(self, error='', turn=None):
        with self.lock:
            if turn not in (None, self.turn):
                return  # an older run ends after a newer one began
            link, host = self.link, self.host
            self.turn += 1
            self.state, self.link, self.error, self.note = 'off', '', error, ''
            if link and host in settings.ALLOWED_HOSTS:
                settings.ALLOWED_HOSTS.remove(host)
        if link:
            self.close(link)

    def close(self, link):
        try:
            library().disconnect(link)
        except Exception:  # it is off for us in any case: its address is not answered any more
            log.exception('ngrok did not close the link')

    def run(self, turn, tries):
        with self.one:
            for n in range(tries):
                if turn != self.turn:
                    return
                try:
                    return self.connect(turn)
                except Problem as error:
                    return self.stop(str(error), turn)
                except Exception as error:
                    said = ' '.join(' '.join(map(str, error.args)).split())
                    log.warning('The link did not open: %s', said)
                    final = meaning(said, saved().get('domain'))
                    if final:
                        return self.stop(final, turn)
                if n < tries - 1:
                    end = time.monotonic() + GAP
                    while turn == self.turn and time.monotonic() < end:
                        time.sleep(min(0.1, GAP))
            self.stop('This link is already open on another laptop. Turn it off there first.' if 'ERR_NGROK_334' in said else
                      f'Could not reach ngrok. Check the internet, or try once with the hotspot of your phone. ({said[:200]})', turn)

    def connect(self, turn):
        kept = saved()
        more = {'domain': kept['domain']} if kept.get('domain') else {}
        ngrok = library()
        link = ngrok.forward(SERVER, authtoken=kept['token'], compression=True, **more).url().rstrip('/')
        host = link.removeprefix('https://')
        with self.lock:
            mine = turn == self.turn
            if mine:
                self.link = link
                settings.ALLOWED_HOSTS.append(host)
        if not mine:  # turned off meanwhile
            return self.close(link)
        keep(domain=host)  # asked for by name from now on, so it can only be the same one
        note = '' if opens(link) else NOT_HERE
        with self.lock:
            if turn == self.turn:
                self.state, self.note = 'on', note


tunnel = Tunnel()


class OnlySafe:
    """On the outside address: always https, and cookies that go only over https."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        host = tunnel.host
        if not host or request.META.get('HTTP_HOST') != host:
            return self.get_response(request)
        if not request.is_secure():
            return HttpResponseRedirect(f'https://{host}/')
        response = self.get_response(request)
        for cookie in response.cookies.values():
            cookie['secure'] = True
        response['Strict-Transport-Security'] = 'max-age=2592000'  # the browser itself asks for https from now on
        return response


def clean_token(value):
    """The token, also when the whole command from the ngrok page was copied."""
    words = str(value or '').replace('"', ' ').replace("'", ' ').split()
    if not words or not re.fullmatch(r'[A-Za-z0-9_\-]{20,200}', words[-1]):
        raise Refused('This is not the ngrok token. On the ngrok page "Your Authtoken" press Copy, then paste it here.')
    return words[-1]


def clean_domain(value):
    domain = re.sub(r'^https?://', '', str(value or '').strip().lower()).split('/')[0]
    if domain and not re.fullmatch(r'[a-z0-9-]+(\.[a-z0-9-]+)+', domain):
        raise Refused('Type the domain as the ngrok page shows it, or leave it blank.')
    return domain


class OutsideView(Base):
    """GET tells the state. PUT {on} turns it on or off, PUT {token, domain} saves the account and turns it on."""

    def get_permissions(self):
        from .views import IsAdmin
        return [IsAdmin()]

    def get(self, request):
        return Response(tunnel.json())

    def put(self, request):
        if not settings.LAPTOP:
            raise Refused('This works only on a laptop with Start Kalyani.')
        on = request.data.get('on', True)
        if not isinstance(on, bool):
            raise Refused('Wrong data')
        if 'token' in request.data:
            token, domain = clean_token(request.data['token']), clean_domain(request.data.get('domain'))
            tunnel.stop()
            keep(token=token, domain=domain)
        if on and not saved().get('token'):
            raise Refused('Save the ngrok token first.')
        keep(on=on)
        tunnel.start() if on else tunnel.stop()
        return Response(tunnel.json())
