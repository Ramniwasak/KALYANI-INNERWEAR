"""Sign in with Google for the Gmail that sends the mails, and sending through the Gmail API.

Google needs a "client" once, made in the Google Cloud Console (type Desktop app). Its file is chosen on the screen and
kept next to mail.json on the laptop, never in this repository. After that anybody with the main admin login presses the
button and chooses a Google account. We get a key (refresh token) that can only send mails, not read them.
https://developers.google.com/identity/protocols/oauth2/native-app
"""
import base64
import hashlib
import json
import logging
import secrets
import ssl
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

from django.conf import settings

from .base import Refused

ROOTS = Path(__file__).with_name('google-roots.pem')
LOGIN = 'https://accounts.google.com/o/oauth2/v2/auth'
TOKEN = 'https://oauth2.googleapis.com/token'
SEND = 'https://gmail.googleapis.com/upload/gmail/v1/users/me/messages/send?uploadType=media'
MAY_SEND = 'https://www.googleapis.com/auth/gmail.send'
VALID = 15 * 60  # seconds for the sign-in at Google
log = logging.getLogger(__name__)


def safe_rules():
    """Certificate rules that also work on an office computer."""
    rules = ssl.create_default_context()  # with the certificates that the computer trusts
    rules.load_verify_locations(ROOTS)
    # Many antivirus programs use a certificate of their own that breaks this newer, strict rule about its form.
    # The certificate and the name are still checked.
    rules.verify_flags &= ~ssl.VERIFY_X509_STRICT
    return rules


class Said(Exception):
    """Google answered with a refusal."""

    def __init__(self, status, answer):
        error = answer.get('error')
        details = error if isinstance(error, dict) else {}
        self.status, self.kind = status, error if isinstance(error, str) else str(details.get('status') or '')
        self.words = ' '.join(str(details.get('message') or answer.get('error_description') or error or status).split())[:300]
        self.off = 'SERVICE_DISABLED' in json.dumps(answer) or 'accessNotConfigured' in json.dumps(answer)
        super().__init__(f'{status} {self.kind} {self.words}')


def call(url, body, headers=None):
    """One request to Google. Its answer, or Said, or an OSError when it was not reached."""
    try:
        with urllib.request.urlopen(urllib.request.Request(url, body, headers or {}), timeout=30, context=safe_rules()) as page:
            return json.loads(page.read() or b'{}')
    except urllib.error.HTTPError as error:
        try:
            answer = json.loads(error.read())
        except ValueError:
            answer = {}
        raise Said(error.code, answer if isinstance(answer, dict) else {}) from error


def reach(url, body, headers=None):
    try:
        return call(url, body, headers)
    except Said:
        raise
    except ssl.SSLCertVerificationError as error:
        raise Refused(blocked(error)) from error
    except (OSError, ValueError) as error:
        if isinstance(getattr(error, 'reason', None), ssl.SSLCertVerificationError):
            raise Refused(blocked(error)) from error
        log.warning('Google was not reached: %s', error)
        raise Refused(f'This laptop cannot reach Google now. Check the internet and try again. ({str(error)[:120]})') from error


def blocked(error):
    log.warning('The connection to Google is not safe: %s', error)
    return 'The antivirus or the office firewall opens the safe connection to Google, so the software stopped. Try once with the hotspot of your phone.'


# ---- The file of the client

def client_file():
    return settings.MAIL_FILE.with_name('google.json')


def client():
    try:
        return json.loads(client_file().read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return None


def save_client(text):
    try:
        kept = json.loads(text)['installed']
        new = {'id': str(kept['client_id']), 'secret': str(kept['client_secret'])}
    except (ValueError, KeyError, TypeError):
        raise Refused('This is not the right file. In the last step choose the type "Desktop app", then press Download JSON.')
    if not new['id'].endswith('.apps.googleusercontent.com') or not new['secret']:
        raise Refused('This file is not complete. Make a new client in the last step and download its JSON file.')
    client_file().write_text(json.dumps(new), encoding='utf-8')


# ---- The sign-in. One at a time, kept in memory.

ONE = threading.Lock()
now = {'state': 'off', 'error': ''}  # off, waiting, done


def status():
    with ONE:
        if now['state'] == 'waiting' and time.time() > now['until']:
            now.update(state='off', error='The sign-in took too long. Press the button again.')
        return {'state': now['state'], 'error': now['error']}


def begin(back):
    """The address of Google's sign-in page. Google sends the person back to `back` on this laptop."""
    kept = client()
    if not kept:
        raise Refused('The first-time setup is not done yet.')
    state, verifier = secrets.token_urlsafe(32), secrets.token_urlsafe(64)
    with ONE:
        now.clear()
        now.update(state='waiting', error='', key=state, verifier=verifier, back=back, until=time.time() + VALID)
    return LOGIN + '?' + urllib.parse.urlencode({
        'client_id': kept['id'], 'redirect_uri': back, 'response_type': 'code', 'scope': f'openid email {MAY_SEND}',
        'state': state, 'code_challenge': plain64(hashlib.sha256(verifier.encode()).digest()), 'code_challenge_method': 'S256',
        'access_type': 'offline', 'prompt': 'select_account consent'})


def plain64(data):
    return base64.urlsafe_b64encode(data).decode().rstrip('=')


def take(key):
    """The sign-in that this answer belongs to, once. None for any other caller."""
    with ONE:
        if now['state'] != 'waiting' or time.time() > now['until'] or not secrets.compare_digest(str(key).encode(), now['key'].encode()):
            return None
        mine = dict(now)
        now['key'] = secrets.token_urlsafe(32)  # good for one answer only
        return mine


def end(mine, error=''):
    with ONE:
        if now.get('verifier') == mine['verifier']:  # not when a newer sign-in began meanwhile
            now.update(state='off' if error else 'done', error=error)


def account_of(code, mine):
    """Changes the code from Google into the address and its key."""
    kept = client() or {}
    try:
        answer = reach(TOKEN, form(client_id=kept.get('id', ''), client_secret=kept.get('secret', ''), code=code, code_verifier=mine['verifier'],
                                   grant_type='authorization_code', redirect_uri=mine['back']))
    except Said as error:
        log.warning('Google refused the sign-in: %s', error)
        raise Refused(f'Google did not finish the sign-in. Try again. Google says: {error.words}') from error
    if MAY_SEND not in str(answer.get('scope', '')).split():
        raise Refused('The permission to send mails is missing. Sign in again and tick the box "Send email on your behalf".')
    # The answer came straight from Google over a safe connection, so the signature needs no check of its own
    part = str(answer.get('id_token', '')).split('.')[1:2]
    address = json.loads(base64.urlsafe_b64decode(part[0] + '=' * (-len(part[0]) % 4))).get('email') if part else ''
    if not address or not answer.get('refresh_token'):
        raise Refused('Google did not send everything that is needed. Sign in again.')
    return {'address': address.lower(), 'refresh': answer['refresh_token']}


def form(**fields):
    return urllib.parse.urlencode(fields).encode()


# ---- Sending

passes = {}  # refresh token: (access token, until), about one hour


def access(by):
    token, until = passes.get(by['refresh'], ('', 0))
    if time.time() < until:
        return token
    kept = client() or {}
    try:
        answer = reach(TOKEN, form(client_id=kept.get('id', ''), client_secret=kept.get('secret', ''), refresh_token=by['refresh'], grant_type='refresh_token'))
    except Said as error:
        log.warning('Google refused the key: %s', error)
        if error.kind == 'invalid_grant':
            raise Refused(f'Google ended the sign-in of {by["address"]}. This happens after a new Google password, or after 7 days when "Publish app" '
                          'was not pressed. The main admin signs in again: Manage users, Sending Gmail.') from error
        raise Refused(f'Google did not accept the sign-in of {by["address"]}. Google says: {error.words}') from error
    passes[by['refresh']] = answer['access_token'], time.time() + int(answer.get('expires_in', 0)) - 120
    return answer['access_token']


def deliver(by, message):
    """Sends a finished mail (bytes) from this account."""
    for last in (False, True):
        try:
            return reach(SEND, message, {'Authorization': f'Bearer {access(by)}', 'Content-Type': 'message/rfc822'})
        except Said as error:
            if error.status == 401 and not last:
                passes.pop(by['refresh'], None)  # it ended early, so ask for a new one
                continue
            log.warning('Gmail did not take the mail: %s', error)
            if error.off:
                raise Refused('The Gmail API is not turned on. Do step 1 of the first-time setup, wait 5 minutes and try again.') from error
            raise Refused(f'Gmail did not take the mail. It says: {error.words}') from error
