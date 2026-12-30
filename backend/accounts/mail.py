"""Sends mails from the Gmail of the company.

The address and its app password are typed once in the software by the main admin. They are kept in a file on the
computer with the server (settings.MAIL_FILE), not in the database and never in this repository.
"""
import json
import logging
import smtplib

from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.mail import EmailMessage, get_connection
from django.core.validators import validate_email
from rest_framework.response import Response

from .base import Base, Refused

NOT_SET = 'The Gmail that sends the mails is not set yet. The main admin sets it in Manage users, button "Sending Gmail".'
log = logging.getLogger(__name__)


def account():
    try:
        return json.loads(settings.MAIL_FILE.read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return None


def send(to, subject, text, by=None):
    """Sends one mail, or raises Refused with the reason."""
    by = by or account()
    if not by:
        raise Refused(NOT_SET)
    try:
        gmail = get_connection(host='smtp.gmail.com', port=587, use_tls=True, username=by['address'], password=by['password'], timeout=20)
        EmailMessage(subject, text, f'Kalyani <{by["address"]}>', [to], connection=gmail).send()
    except smtplib.SMTPAuthenticationError as error:
        raise Refused('Gmail does not accept the address or the app password of the sending Gmail.') from error
    except smtplib.SMTPRecipientsRefused as error:
        raise Refused(f'Gmail does not accept the address {to}.') from error
    except (smtplib.SMTPException, OSError) as error:
        log.warning('Mail not sent: %s', type(error).__name__)
        raise Refused('The mail could not be sent. Check the internet and try again.') from error


class MailView(Base):
    """The sending Gmail. Its password is never sent back to a screen."""

    def get_permissions(self):
        from .views import IsAdmin
        return [IsAdmin()]

    def get(self, request):
        return Response({'address': (account() or {}).get('address', '')})

    def put(self, request):
        address = str(request.data.get('address') or '').strip().lower()
        password = ''.join(str(request.data.get('password') or '').split())  # Google shows it with spaces
        try:
            validate_email(address)
        except ValidationError:
            raise Refused('Type the full Gmail address.')
        if not password:
            raise Refused('Type the app password.')
        new = {'address': address, 'password': password}
        send(address, 'Kalyani software: test mail', 'This Gmail now sends the passwords and OTPs of the Kalyani software.', new)
        settings.MAIL_FILE.write_text(json.dumps(new), encoding='utf-8')
        return Response({'address': address})
