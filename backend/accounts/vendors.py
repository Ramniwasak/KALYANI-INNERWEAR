"""The login of vendors: mobile number, password, and then an OTP that comes by Gmail.

A vendor is a row of the Vendor master, not a user. Its login stands apart in the session, so for every other API view
a vendor is nobody and is refused. A view for vendors needs `permission_classes = [IsVendor]` and may show only what
belongs to request.vendor. The vendor, the coordinators and the owner each have an own login, and all see the same page.
"""
import secrets
import string
import threading
import time
from ipaddress import ip_address, ip_network
from typing import NamedTuple

from django.conf import settings
from django.contrib.auth.hashers import check_password, is_password_usable, make_password
from django.core.cache import cache
from django.db.models import Q
from django.utils import timezone
from django.utils.crypto import constant_time_compare, salted_hmac
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_protect
from rest_framework.permissions import AllowAny, BasePermission
from rest_framework.response import Response

from chat.live import hub
from masters.models import Vendor

from .base import Base, Refused, good_password
from .mail import WrongAddress, send

VALID, TRIES = 10 * 60, 5  # an OTP
MOST, HOUR = 5, 60 * 60  # OTPs for one vendor in an hour
GAP = 30  # seconds before another OTP
WRONG_TRIES, WRONG_FROM_ONE_PLACE, WAIT = 8, 40, 15 * 60  # the same for users, see LoginView
ONE = threading.Lock()  # counting must not run side by side


def new_password():
    """12 letters, numbers and signs, without the ones that look alike."""
    kinds = ['ABCDEFGHJKMNPQRSTUVWXYZ', 'abcdefghjkmnpqrstuvwxyz', '23456789', '@#%+=?']
    letters = [secrets.choice(k) for k in kinds] + [secrets.choice(''.join(kinds[:3])) for _ in range(8)]
    secrets.SystemRandom().shuffle(letters)
    return ''.join(letters)


class Person(NamedTuple):
    """Somebody of a vendor with an own login: the mobile number is the user name, and `hash` stands for the password."""
    key: str
    who: str
    name: str
    phone: str
    email: str
    hash: str


#: Key of a person -> the column with the hash of the password
HASHES = {'vendor': 'password', 'c1': 'c1Password', 'c2': 'c2Password', 'c3': 'c3Password', 'owner': 'ownerPassword'}


def people(vendor):
    """Everybody of a vendor who can log in, by key. The same mobile number two times is one person, such as an owner
    who is also a coordinator. The screens show the same list (people in frontend/src/domain/vendor.ts)."""
    all_five = [('vendor', 'Vendor', vendor.name, vendor.phone, vendor.email)]
    all_five += [(f'c{i}', f'Coordinator {i}', *(getattr(vendor, f'c{i}{x}') for x in ('Name', 'Phone', 'Email'))) for i in (1, 2, 3)]
    all_five += [('owner', 'Owner', vendor.ownerName, vendor.ownerPhone, vendor.ownerEmail)]
    found = {}
    for key, who, name, phone, email in all_five:
        if not name or not phone:
            continue
        same = next((p for p in found.values() if p.phone == phone), None)
        if same:
            found[same.key] = same._replace(who=f'{same.who}, {who}', email=same.email or email)
        else:
            found[key] = Person(key, who, name, phone, email, getattr(vendor, HASHES[key]))
    return found


def has_login(vendor):
    """Keys of the people who got a password already."""
    return [key for key, p in people(vendor).items() if p.hash and is_password_usable(p.hash)]


def password_text(vendor, person, password):
    return f'''Hello {person.name},

This is your login for the Kalyani software{"" if person.key == "vendor" else f", for {vendor.name}"}.

User name: {person.phone} (your mobile number)
Password: {password}

After the password, an OTP comes to {"your Gmail " + person.email if person.email else f"the Gmail of {vendor.name}, {vendor.email},"} each time you log in.
You can change the password after the login. Do not share the password or the OTP with anybody.

Kalyani
'''


def send_password(code, share=None):
    """Makes a new strong password for each person in `share` (keys of `people`) and mails it. Without `share`, for all.

    The others keep theirs. When no mail at all can be sent, nothing changes. Somebody without a Gmail gets the password
    only on WhatsApp. The answer has the text for WhatsApp, which a person of the office sends from the own WhatsApp.
    This is the only time that a password leaves the server in an answer. Only a hash is kept.
    """
    vendor = Vendor.objects.filter(code=code).first()
    if not vendor:
        raise Refused('This vendor is not there any more.')
    if not vendor.phone or not vendor.email:
        raise Refused(f'{vendor.name} has no mobile number or Gmail yet. Press Update and fill them first.')
    everybody = people(vendor)
    share = list(everybody) if share is None else share
    if not isinstance(share, list) or not share or any(not isinstance(k, str) or k not in everybody for k in share):
        raise Refused('Choose who gets the password. Each one needs a name and a mobile number.')
    chosen = [p for key, p in everybody.items() if key in share]
    passwords = {p.key: new_password() for p in chosen}
    mailed, problems, stop = set(), {}, None
    for p in chosen:
        if not p.email:
            continue
        if stop:  # the connection does not work, so do not wait for it again
            problems[p.key] = stop
            continue
        try:
            send(p.email, 'Your Kalyani login', password_text(vendor, p, passwords[p.key]))
            mailed.add(p.key)
        except Refused as error:
            problems[p.key] = error.message
            stop = None if isinstance(error, WrongAddress) else error.message
    if problems and not mailed:
        raise Refused(next(iter(problems.values())))
    # Only these columns, so that a change of the row by somebody else meanwhile stays
    Vendor.objects.filter(code=code).update(passwordSent=timezone.now(), **{HASHES[k]: make_password(x) for k, x in passwords.items()})
    for key in passwords:
        hub.end(f'v:{code}:{key}')
    for p in chosen:
        cache.delete(tries_key(p.phone))
    return {'people': [{
        'key': p.key, 'who': p.who, 'name': p.name, 'email': p.email, 'mailed': p.key in mailed, 'problem': problems.get(p.key, ''),
        'to': '91' + p.phone, 'text': password_text(vendor, p, passwords[p.key]).strip()} for p in chosen]}


def tries_key(name):
    return 'login:' + name.encode().hex()


def place_key(request):
    """Where the tries come from, or None. Only on the laptop is the address sure (see serve in laptop/start.py)."""
    if not settings.LAPTOP:
        return None
    try:
        place = ip_address(request.META.get('REMOTE_ADDR', ''))
    except ValueError:
        return None
    # One line of the internet has very many addresses of the new kind, all with the same first half
    return f'from:{ip_network((place, 64), strict=False).network_address if place.version == 6 else place}'


class Guess:
    """One try of a password. It counts as wrong until `right` is called, so tries side by side are counted too.

    After 8 wrong ones a name is stopped, and after 40, for whatever names, the place where they come from.
    """

    def __init__(self, request, key):
        self.key, self.place = key, place_key(request)
        limits = {key: WRONG_TRIES, **({self.place: WRONG_FROM_ONE_PLACE} if self.place else {})}
        with ONE:
            if any(cache.get(k, 0) >= most for k, most in limits.items()):
                raise Refused('Too many wrong tries. Wait 15 minutes.', 429)
            for k in limits:
                cache.set(k, cache.get(k, 0) + 1, WAIT)

    def right(self):
        with ONE:
            cache.delete(self.key)
            if self.place:
                cache.set(self.place, max(0, cache.get(self.place, 1) - 1), WAIT)


def mark(person):
    """Changes with the password, so a new password ends the open logins."""
    return salted_hmac('kalyani.vendor', person.hash).hexdigest()


def hidden(email):
    name, _, host = email.partition('@')
    return f'{name[:2]}***@{host}'


def with_phone(phone):
    """Vendor and person for every login with this mobile number. One person can work for more than one vendor."""
    found = Vendor.objects.filter(Q(phone=phone) | Q(c1Phone=phone) | Q(c2Phone=phone) | Q(c3Phone=phone) | Q(ownerPhone=phone)).order_by('code')
    return [(v, p) for v in found for p in people(v).values() if p.phone == phone]


def check_vendor(phone, password):
    """The vendor and the person, or None. With more than one vendor the password says which one."""
    found = with_phone(phone)
    if not found:
        make_password(password)  # takes as long as a real check
    return next(((v, p) for v, p in found if check_password(password, p.hash)), None)


def send_otp(vendor, person):
    """The second step of the login. The ticket stands for the first step, which was right."""
    to = person.email or vendor.email
    if not to:
        raise Refused('Your Gmail is not saved with Kalyani yet. Ask Kalyani to add it.')
    key = f'otp-sent:{vendor.code.encode().hex()}:{person.key}'
    with ONE:
        sent = cache.get(key, 0)
        if sent >= MOST:
            raise Refused('Too many OTPs. Wait 1 hour.', 429)
        cache.set(key, sent + 1, HOUR)
    otp, ticket = f'{secrets.randbelow(10 ** 6):06}', secrets.token_urlsafe(32)
    try:
        send(to, 'Your Kalyani login OTP', f'''Hello {person.name},

Your OTP is {otp}

It is valid for {VALID // 60} minutes. Did you not try to log in? Then tell Kalyani, and change your password.
''')
    except Refused:
        with ONE:
            cache.set(key, max(0, cache.get(key, 1) - 1), HOUR)
        raise
    now = time.time()
    cache.set(ticket_key(ticket), {**kept_login(vendor, person), 'otp': otp, 'tries': 0, 'sent': now, 'until': now + VALID}, VALID)
    return {'otp': ticket, 'sentTo': hidden(to)}


def kept_login(vendor, person):
    """What stands for this login in a ticket or a session."""
    return {'code': vendor.code, 'key': person.key, 'mark': mark(person)}


def of_login(kept):
    """The vendor and the person of a kept login, or None when the password is a new one or the person is gone."""
    vendor = Vendor.objects.filter(code=kept['code']).first() if kept else None
    person = people(vendor).get(kept['key']) if vendor else None
    return (vendor, person) if person and constant_time_compare(mark(person), kept['mark']) else None


ENDED = 'This OTP is over. Log in again with your password.'


def ticket_key(ticket):
    return 'otp:' + str(ticket or '')[:100].encode().hex()


def of_ticket(kept):
    found = of_login(kept)
    if not found:
        raise Refused(ENDED)
    return found


def vendor_of(request):
    """The vendor and the person who is logged in, or None."""
    return of_login(request.session.get('vendor'))


def vendor_json(vendor, person):
    return {'user': person.phone, 'admin': False, 'rights': {},
            'vendor': {'id': vendor.code, 'name': vendor.name, 'work': vendor.type, 'phone': person.phone,
                       'email': person.email or vendor.email, 'person': person.name, 'who': person.who}}


class IsVendor(BasePermission):
    def has_permission(self, request, view):
        request.vendor, request.person = vendor_of(request) or (None, None)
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
        vendor, person = of_ticket(kept)
        request.session.flush()  # nothing of an earlier login stays
        request.session['vendor'] = kept_login(vendor, person)
        return Response(vendor_json(vendor, person))


@method_decorator(csrf_protect, name='dispatch')
class OtpAgainView(Base):
    permission_classes = [AllowAny]

    def post(self, request):
        key = ticket_key(request.data.get('otp'))
        kept = cache.get(key)
        vendor, person = of_ticket(kept)
        wait = int(kept['sent'] + GAP - time.time())
        if wait > 0:
            raise Refused(f'Wait {wait + 1} seconds, then ask again.', 429)
        answer = send_otp(vendor, person)
        cache.delete(key)  # only the newest OTP counts
        return Response(answer)


@method_decorator(csrf_protect, name='dispatch')
class VendorPasswordView(Base):
    """A person changes the own password. Other open logins of this person end."""
    permission_classes = [IsVendor]

    def post(self, request):
        vendor, person = request.vendor, request.person
        guess = Guess(request, tries_key(person.phone))
        if not check_password(str(request.data.get('old') or ''), person.hash):
            raise Refused('The present password is wrong.')
        guess.right()
        new = good_password(request.data.get('new'))
        # The password says which vendor it is, when one mobile number is with more than one
        if any(check_password(new, p.hash) for v, p in with_phone(person.phone) if v.code != vendor.code):
            raise Refused('You use this password for another vendor. Choose another one.')
        person = person._replace(hash=make_password(new))
        Vendor.objects.filter(code=vendor.code).update(**{HASHES[person.key]: person.hash})
        request.session['vendor'] = kept_login(vendor, person)
        hub.end(f'v:{vendor.code}:{person.key}', but=request.session.session_key)
        return Response({})
