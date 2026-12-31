"""The login of vendors: mobile number, password, and then an OTP that comes by Gmail.

A vendor is a row of the Vendor master, not a user. Its login stands apart in the session, so for every other API view
a vendor is nobody and is refused. A view for vendors needs `permission_classes = [IsVendor]` and may show only what
belongs to request.vendor.
"""
import secrets
import string
import threading
import time

from django.contrib.auth.hashers import check_password, make_password
from django.core.cache import cache
from django.utils import timezone
from django.utils.crypto import constant_time_compare, salted_hmac
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_protect
from rest_framework.permissions import AllowAny, BasePermission
from rest_framework.response import Response

from masters.models import Vendor

from .base import Base, Refused, good_password
from .mail import WrongAddress, send

VALID, TRIES = 10 * 60, 5  # an OTP
MOST, HOUR = 5, 60 * 60  # OTPs for one vendor in an hour
GAP = 30  # seconds before another OTP
WRONG_TRIES, WAIT = 8, 15 * 60  # the same for users, see LoginView
ONE = threading.Lock()  # counting must not run side by side


def new_password():
    """12 letters, numbers and signs, without the ones that look alike."""
    kinds = ['ABCDEFGHJKMNPQRSTUVWXYZ', 'abcdefghjkmnpqrstuvwxyz', '23456789', '@#%+=?']
    letters = [secrets.choice(k) for k in kinds] + [secrets.choice(''.join(kinds[:3])) for _ in range(8)]
    secrets.SystemRandom().shuffle(letters)
    return ''.join(letters)


def people(vendor):
    """Everybody of a vendor who can get the login: key -> who it is, name, mobile number, Gmail."""
    found = {'vendor': ('Vendor', vendor.name, vendor.phone, vendor.email)}
    for i in (1, 2, 3):
        found[f'c{i}'] = (f'Coordinator {i}', *(getattr(vendor, f'c{i}{x}') for x in ('Name', 'Phone', 'Email')))
    found['owner'] = ('Owner', vendor.ownerName, vendor.ownerPhone, vendor.ownerEmail)
    return {key: p for key, p in found.items() if p[1] and (p[2] or p[3])}


def password_text(vendor, key, name, password):
    own = key == 'vendor'
    return f'''Hello {name},

This is {"your login" if own else f"the login of {vendor.name}"} for the Kalyani software.

User name: {vendor.phone} ({"your" if own else "the"} mobile number{"" if own else f" of {vendor.name}"})
Password: {password}

After the password, an OTP comes to {"your" if own else "the"} Gmail {vendor.email} each time you log in.
You can change the password after the login. Do not share the password or the OTP with anybody.

Kalyani
'''


def send_password(code, share=None):
    """Makes a new strong password and mails it to the people in `share` (keys of `people`). Without it, to the vendor.

    The old password stays when no mail can be sent. Somebody without a Gmail gets it only on WhatsApp. The answer has
    the text for WhatsApp, which a person of the office sends from the own WhatsApp. This is the only time that the
    password leaves the server in an answer. Only a hash is kept.
    """
    vendor = Vendor.objects.filter(code=code).first()
    if not vendor:
        raise Refused('This vendor is not there any more.')
    if not vendor.phone or not vendor.email:
        raise Refused(f'{vendor.name} has no mobile number or Gmail yet. Press Update and fill them first.')
    everybody = people(vendor)
    share = ['vendor'] if share is None else share
    if not isinstance(share, list) or not share or any(not isinstance(k, str) or k not in everybody for k in share):
        raise Refused('Choose who gets the password. Each one needs a name, and a mobile number or Gmail.')
    password = new_password()
    got, problems, stop = set(), {}, None
    for key in dict.fromkeys(share):
        _, name, _, email = everybody[key]
        if not email or email in got or email in problems:
            continue
        if stop:  # the connection does not work, so do not wait for it again
            problems[email] = stop
            continue
        try:
            send(email, 'Your Kalyani vendor login', password_text(vendor, key, name, password))
            got.add(email)
        except Refused as error:
            problems[email] = error.message
            stop = None if isinstance(error, WrongAddress) else error.message
    if problems and not got:
        raise Refused(next(iter(problems.values())))
    # Only these two columns, so that a change of the row by somebody else meanwhile stays
    Vendor.objects.filter(code=code).update(password=make_password(password), passwordSent=timezone.now())
    cache.delete(tries_key(vendor.phone))
    return {'people': [{
        'key': key, 'who': who, 'name': name, 'email': email, 'mailed': email in got, 'problem': problems.get(email, ''),
        'to': phone and '91' + phone, 'text': password_text(vendor, key, name, password).strip(),
    } for key, (who, name, phone, email) in everybody.items() if key in share]}


def tries_key(name):
    return 'login:' + name.encode().hex()


def count_wrong(key):
    with ONE:
        cache.set(key, cache.get(key, 0) + 1, WAIT)


def stop_guessing(key):
    if cache.get(key, 0) >= WRONG_TRIES:
        raise Refused('Too many wrong tries. Wait 15 minutes.', 429)


def mark(vendor):
    """Changes with the password, so a new password ends the open logins."""
    return salted_hmac('kalyani.vendor', vendor.password).hexdigest()


def hidden(email):
    name, _, host = email.partition('@')
    return f'{name[:2]}***@{host}'


def check_vendor(phone, password):
    vendor = Vendor.objects.filter(phone=phone).first()
    if not vendor:
        make_password(password)  # takes as long as a real check
        return None
    return vendor if check_password(password, vendor.password) else None


def send_otp(vendor):
    """The second step of the login. The ticket stands for the first step, which was right."""
    if not vendor.email:
        raise Refused('Your Gmail is not saved with Kalyani yet. Ask Kalyani to add it.')
    key = f'otp-sent:{vendor.code}'
    with ONE:
        sent = cache.get(key, 0)
        if sent >= MOST:
            raise Refused('Too many OTPs. Wait 1 hour.', 429)
        cache.set(key, sent + 1, HOUR)
    otp, ticket = f'{secrets.randbelow(10 ** 6):06}', secrets.token_urlsafe(32)
    try:
        send(vendor.email, 'Your Kalyani login OTP', f'''Your OTP is {otp}

It is valid for {VALID // 60} minutes. Did you not try to log in? Then tell Kalyani, and change your password.
''')
    except Refused:
        with ONE:
            cache.set(key, max(0, cache.get(key, 1) - 1), HOUR)
        raise
    now = time.time()
    cache.set(ticket_key(ticket), {'vendor': vendor.code, 'mark': mark(vendor), 'otp': otp, 'tries': 0, 'sent': now, 'until': now + VALID}, VALID)
    return {'otp': ticket, 'sentTo': hidden(vendor.email)}


ENDED = 'This OTP is over. Log in again with your password.'


def ticket_key(ticket):
    return 'otp:' + str(ticket or '')[:100].encode().hex()


def of_ticket(kept):
    vendor = Vendor.objects.filter(code=kept['vendor']).first() if kept else None
    if not vendor or mark(vendor) != kept['mark']:
        raise Refused(ENDED)
    return vendor


def vendor_of(request):
    """The vendor who is logged in, or None."""
    kept = request.session.get('vendor')
    vendor = Vendor.objects.filter(code=kept['code']).first() if kept else None
    return vendor if vendor and constant_time_compare(mark(vendor), kept['mark']) else None


def vendor_json(vendor):
    return {'user': vendor.phone, 'admin': False, 'rights': {},
            'vendor': {'id': vendor.code, 'name': vendor.name, 'work': vendor.type, 'phone': vendor.phone, 'email': vendor.email}}


class IsVendor(BasePermission):
    def has_permission(self, request, view):
        request.vendor = vendor_of(request)
        return request.vendor is not None


@method_decorator(csrf_protect, name='dispatch')
class OtpView(Base):
    """Second step: the right OTP opens the software."""
    permission_classes = [AllowAny]

    def post(self, request):
        key, typed = ticket_key(request.data.get('otp')), ''.join(str(request.data.get('code') or '').split())
        with ONE:
            kept = cache.get(key)
            left = kept['until'] - time.time() if kept else 0
            if left <= 0:
                raise Refused(ENDED)
            right = constant_time_compare(typed, kept['otp'])
            kept['tries'] += 1
            if right or kept['tries'] >= TRIES:
                cache.delete(key)  # good for one login only
            else:
                cache.set(key, kept, left)
        if not right:
            raise Refused(ENDED if kept['tries'] >= TRIES else 'This OTP is wrong. Look at the newest mail.')
        vendor = of_ticket(kept)
        request.session.flush()  # nothing of an earlier login stays
        request.session['vendor'] = {'code': vendor.code, 'mark': mark(vendor)}
        return Response(vendor_json(vendor))


@method_decorator(csrf_protect, name='dispatch')
class OtpAgainView(Base):
    permission_classes = [AllowAny]

    def post(self, request):
        key = ticket_key(request.data.get('otp'))
        kept = cache.get(key)
        vendor = of_ticket(kept)
        wait = int(kept['sent'] + GAP - time.time())
        if wait > 0:
            raise Refused(f'Wait {wait + 1} seconds, then ask again.', 429)
        answer = send_otp(vendor)
        cache.delete(key)  # only the newest OTP counts
        return Response(answer)


@method_decorator(csrf_protect, name='dispatch')
class VendorPasswordView(Base):
    """A vendor changes the own password. Other open logins of this vendor end."""
    permission_classes = [IsVendor]

    def post(self, request):
        vendor, key = request.vendor, tries_key(request.vendor.phone)
        stop_guessing(key)
        if not check_password(str(request.data.get('old') or ''), vendor.password):
            count_wrong(key)
            raise Refused('The present password is wrong.')
        vendor.password = make_password(good_password(request.data.get('new')))
        Vendor.objects.filter(code=vendor.code).update(password=vendor.password)
        cache.delete(key)
        request.session['vendor'] = {'code': vendor.code, 'mark': mark(vendor)}
        return Response({})
