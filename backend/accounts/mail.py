"""Sends mails from the Gmail of the company.

The main admin signs in once with Google (google.py), or types an address and its app password. Both are kept in a file
on the computer with the server (settings.MAIL_FILE), not in the database and never in this repository.
"""
import json
import logging
import re
import smtplib
import socket
import ssl
from contextlib import suppress

from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.mail import EmailMessage, get_connection
from django.core.mail.backends.smtp import EmailBackend
from django.core.validators import validate_email
from django.http import HttpResponse
from django.utils.functional import cached_property
from django.utils.html import escape
from rest_framework.response import Response

from . import google
from .base import Base, Refused

HOST = 'smtp.gmail.com'
#: Port 587 starts plain and turns safe, 465 is safe from the start. Some networks close only one of them.
WAYS = [(587, {'use_tls': True, 'use_ssl': False}), (465, {'use_tls': False, 'use_ssl': True})]
NOT_SET = 'The Gmail that sends the mails is not set yet. The main admin sets it in Manage users, button "Sending Gmail".'
log = logging.getLogger(__name__)


def account():
    try:
        return json.loads(settings.MAIL_FILE.read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return None


class WrongAddress(Refused):
    """Gmail works, but not for this one address."""


class LoginCut(smtplib.SMTPServerDisconnected):
    """Gmail closed the line in answer to the login."""


class OneLogin:
    """Logs in with one method only. Python tries a second one after a refusal. When Gmail then closes the line, its
    real answer (a wrong password) is lost, and the fault looks like a blocked network."""

    def login(self, user, password, **more):
        self.ehlo_or_helo_if_needed()
        self.user, self.password = user, password
        try:
            return self.auth('PLAIN', self.auth_plain)
        except smtplib.SMTPServerDisconnected as error:
            raise LoginCut(str(error)) from error


class Plain(OneLogin, smtplib.SMTP):
    pass


class Safe(OneLogin, smtplib.SMTP_SSL):
    pass


class Gmail(EmailBackend):
    """Django's mail connection, with certificate rules that also work on an office computer."""

    @property
    def connection_class(self):
        return Safe if self.use_ssl else Plain

    @cached_property
    def ssl_context(self):
        return google.safe_rules()


def connect(by):
    """An open connection to Gmail. The second way is tried when the first is closed."""
    problems = []
    for port, way in WAYS:
        gmail = get_connection(host=HOST, port=port, username=by['address'], password=by['password'], timeout=10, **way)
        try:
            gmail.open()
            return gmail
        except smtplib.SMTPAuthenticationError as error:
            log.warning('Gmail refused the login: %s', answer_of(error))
            raise Refused('Gmail does not accept this address and app password. Make a new app password in the same Google '
                          f'account and copy all 16 letters. Gmail says: {answer_of(error)}') from error
        except LoginCut as error:
            log.warning('Gmail closed the line at the login: %s', error)
            raise Refused('Gmail was reached, but it closed the line at the login. Check the address, make a new app password in '
                          'the same Google account, and look there for a security mail from Google. (login)') from error
        except (smtplib.SMTPException, OSError) as error:
            problems.append(error)
            with suppress(smtplib.SMTPException, OSError):
                gmail.close()
    raise Refused(reason(problems)) from problems[0]


def internet():
    try:
        socket.create_connection(('www.google.com', 443), 5).close()
        return True
    except OSError:
        return False


def answer_of(error):
    """What Gmail itself said, such as "550 Daily sending limit exceeded"."""
    said = error.smtp_error
    said = said.decode(errors='replace') if isinstance(said, bytes) else str(said)
    return f'{error.smtp_code} {" ".join(said.split())[:200]}'


def reason(problems):
    """The real cause, in words that say what to do. The short code at the end is for finding the fault."""
    code = '; '.join(f'{type(e).__name__} {e}'[:120] for e in problems)
    log.warning('Mail not sent: %s', code)
    said = next((e for e in problems if isinstance(e, smtplib.SMTPResponseException) and e.smtp_code >= 400), None)
    if said:
        return f'Gmail did not take the mail. It says: {answer_of(said)}'
    if any(isinstance(e, ssl.SSLCertVerificationError) for e in problems):
        return ('The antivirus or the office firewall opens the safe connection to Gmail, so the software stopped. '
                f'Try once with the hotspot of your phone, or ask your IT person about "mail scanning" in the antivirus. ({code})')
    if internet():
        return ('The internet works, but the connection to the mail server of Gmail failed. The network or the antivirus may block it. Try once with the hotspot of '
                f'your phone. If that works, ask your IT person to open smtp.gmail.com, ports 587 and 465. ({code})')
    return f'This laptop has no internet now, or it cannot reach Google. Check it and try again. ({code})'


def send(to, subject, text, by=None, pdf=None):
    """Sends one mail, or raises Refused with the reason. `pdf` is a file to attach: its name and its bytes."""
    by = by or account()
    if not by:
        raise Refused(NOT_SET)
    files = [(*pdf, 'application/pdf')] if pdf else None
    mail = EmailMessage(subject, text, f'Kalyani <{by["address"]}>', [to], attachments=files)
    if 'refresh' in by:
        google.deliver(by, mail.message().as_bytes(linesep='\r\n'))
        return
    gmail = mail.connection = connect(by)
    try:
        mail.send()
    except smtplib.SMTPRecipientsRefused as error:
        raise WrongAddress(f'Gmail does not accept the address {to}.') from error
    except (smtplib.SMTPException, OSError) as error:
        raise Refused(reason([error])) from error
    finally:
        with suppress(smtplib.SMTPException, OSError):
            gmail.close()


def test_and_keep(new):
    send(new['address'], 'Kalyani software: test mail', 'This Gmail now sends the mails of the Kalyani software.', new)
    settings.MAIL_FILE.write_text(json.dumps(new), encoding='utf-8')


class MailView(Base):
    """The sending Gmail. Its password is never sent back to a screen."""

    def get_permissions(self):
        from .views import IsAdmin
        return [IsAdmin()]

    def get(self, request):
        by = account() or {}
        return Response({'address': by.get('address', ''), 'google': 'refresh' in by, 'ready': bool(google.client()), 'signIn': google.status()})

    def put(self, request):
        address = str(request.data.get('address') or '').strip().lower()
        password = ''.join(str(request.data.get('password') or '').split())  # Google shows it with spaces
        try:
            validate_email(address)
        except ValidationError:
            raise Refused('Type the full Gmail address.')
        if not re.fullmatch('[A-Za-z]{16}', password):
            raise Refused('The app password has 16 letters and no numbers. It is not your normal Gmail password: Google makes it, see step 2.')
        new = {'address': address, 'password': password}
        test_and_keep(new)
        return Response({'address': address})


class GoogleView(MailView):
    """PUT keeps the file of the one-time setup, POST begins the sign-in and gives the address of Google's page."""

    def put(self, request):
        google.save_client(str(request.data.get('file') or ''))
        return self.get(request)

    def post(self, request):
        host, _, port = request.get_host().partition(':')
        if not settings.LAPTOP or host not in ('localhost', '127.0.0.1'):
            raise Refused('Sign in with Google works only on the laptop where Start Kalyani runs. Open the software there.')
        return Response({'go': google.begin(f'http://127.0.0.1:{port or 80}/google')})


def signed_in(request):
    """Google sends the browser here after the sign-in. The secret `state` shows that it belongs to our own button."""
    mine = google.take(request.GET.get('state', ''))
    if not mine:
        return answer_page('This sign-in is over', 'Go back to the software and press "Sign in with Google" again.')
    try:
        if 'code' not in request.GET:
            raise Refused('You did not allow it at Google, so nothing was changed.' if request.GET.get('error') == 'access_denied'
                          else f'Google says: {request.GET.get("error", "")[:100]}')
        new = google.account_of(request.GET['code'], mine)
        test_and_keep(new)
    except Refused as error:
        google.end(mine, error.message)
        return answer_page('It did not work', error.message)
    except Exception:
        log.exception('The sign-in with Google failed')
        google.end(mine, 'The sign-in failed. Try again.')
        raise
    google.end(mine)
    return answer_page('Done', f'{new["address"]} now sends the mails. A test mail is on its way to it. Close this tab.')


def answer_page(title, text):
    page = HttpResponse(f'''<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>{escape(title)}</title><body style="font:18px/1.6 system-ui,sans-serif;max-width:520px;margin:15vh auto;padding:0 20px">
<h1 style="font-size:26px">{escape(title)}</h1><p>{escape(text)}</p></body></html>''')
    page['Cache-Control'], page['Referrer-Policy'] = 'no-store', 'no-referrer'
    return page
