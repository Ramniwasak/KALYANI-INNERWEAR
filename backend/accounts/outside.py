"""Opens the software for other devices, for testing: a free Cloudflare quick tunnel, turned on by the main admin.

cloudflared runs on the laptop and gives a new https address each time. Only this server is behind it, never MySQL.
It is off at every start of the server, and the address stops when the server stops. Everybody still needs a login.
"""
import atexit
import hashlib
import logging
import re
import subprocess
import threading
import urllib.request
from collections import deque
from urllib.parse import urlsplit

from django.conf import settings
from django.http import HttpResponseRedirect
from rest_framework.response import Response

from .base import Base, Refused

VERSION = '2026.12.2'
FILE = f'https://github.com/cloudflare/cloudflared/releases/download/{VERSION}/cloudflared-windows-amd64.exe'
SHA256 = '6957105acaf646bd45a85f651057bde93738a7124dc41d6324f8abfe530a7264'
SERVER = 'http://127.0.0.1:8770'
WAIT = 90  # seconds for the first connection
log = logging.getLogger(__name__)


class Problem(Exception):
    """A problem that the person can understand from its text."""


def program():
    """The path of cloudflared. It is downloaded once, and used only when it is exactly the file that we checked."""
    path = settings.OUTSIDE_FOLDER / f'cloudflared-{VERSION}.exe'
    if path.exists() and hashlib.sha256(path.read_bytes()).hexdigest() == SHA256:
        return path
    path.parent.mkdir(parents=True, exist_ok=True)
    try:
        with urllib.request.urlopen(FILE, timeout=60) as page:
            data = page.read()
    except OSError as error:
        raise Problem(f'Could not download the Cloudflare program. Check the internet and try again. ({error})') from error
    if hashlib.sha256(data).hexdigest() != SHA256:
        raise Problem('The Cloudflare program did not come complete. Try again.')
    path.write_bytes(data)
    return path


class Tunnel:
    """One at a time. The states: off, starting, on."""

    def __init__(self):
        self.lock = threading.Lock()
        self.state, self.link, self.error, self.process, self.turn = 'off', '', '', None, 0

    @property
    def host(self):
        return urlsplit(self.link).hostname

    def json(self):
        return {'state': self.state, 'link': self.link if self.state == 'on' else '', 'error': self.error}

    def start(self):
        with self.lock:
            if self.state != 'off':
                return
            self.turn += 1
            self.state, self.error = 'starting', ''
            threading.Thread(target=self.run, args=(self.turn,), daemon=True).start()

    def stop(self, error='', turn=None):
        with self.lock:
            if turn not in (None, self.turn):
                return  # an older run ends after a newer one began
            process, host = self.process, self.host
            self.turn += 1
            self.state, self.link, self.error, self.process = 'off', '', error, None
            if host in settings.ALLOWED_HOSTS:
                settings.ALLOWED_HOSTS.remove(host)
        if process:
            process.kill()

    def run(self, turn):
        last = deque(maxlen=5)
        try:
            path = program()
            with self.lock:
                if turn != self.turn:
                    return  # turned off during the download
                # In the same console as the server, so closing the black window ends it too
                process = self.process = subprocess.Popen(
                    [str(path), 'tunnel', '--no-autoupdate', '--url', SERVER], stdin=subprocess.DEVNULL,
                    stdout=subprocess.PIPE, stderr=subprocess.STDOUT, encoding='utf-8', errors='replace')
            late = threading.Timer(WAIT, self.too_late, [turn])
            late.daemon = True
            late.start()
            for line in process.stdout:
                last.append(line.strip()[-200:])
                self.read(line, turn)
            process.wait()
            late.cancel()
            log.warning('The link stopped: %s', ' | '.join(last))
            self.stop(f'The link stopped. Check the internet and turn it on again. ({last[-1] if last else "no answer"})', turn)
        except Problem as error:
            self.stop(str(error), turn)
        except Exception as error:
            log.exception('The link did not start')
            self.stop(f'Windows or the antivirus did not let the Cloudflare program start. ({error})', turn)

    def read(self, line, turn):
        """The address is printed first. It works only after the first connection."""
        with self.lock:
            if turn != self.turn:
                return
            found = re.search(r'https://(?!api\.)[a-z0-9-]+\.trycloudflare\.com', line)
            if found and not self.link:
                self.link = found[0]
                settings.ALLOWED_HOSTS.append(self.host)
            if self.link and 'Registered tunnel connection' in line:
                self.state = 'on'

    def too_late(self, turn):
        if self.state == 'starting':
            self.stop('Cloudflare does not answer. The network may block it (port 7844). Try once with the hotspot of your phone.', turn)


tunnel = Tunnel()
atexit.register(tunnel.stop)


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
        return response


class OutsideView(Base):
    """GET tells the state, PUT {on: true or false} changes it."""

    def get_permissions(self):
        from .views import IsAdmin
        return [IsAdmin()]

    def get(self, request):
        return Response(tunnel.json())

    def put(self, request):
        on = request.data.get('on')
        if not isinstance(on, bool):
            raise Refused('Wrong data')
        if not settings.LAPTOP:
            raise Refused('This works only on a laptop with Start Kalyani.')
        tunnel.start() if on else tunnel.stop()
        return Response(tunnel.json())
