"""Who somebody is, and which chats and documents this person may see. Asked again at every call.

The chat of a PO: its vendor, while the PO is in the vendor login, and users who may view Purchase order. Users do not write to each
other. A document follows the record it belongs to.
"""
import time
from functools import cached_property

from django.core.cache import cache
from rest_framework.permissions import BasePermission

from accounts.base import Base, Refused
from accounts.models import User
from accounts.rights import my_rights, rights_of
from accounts.vendors import people as people_of
from accounts.vendors import vendor_of
from purchase.models import APPROVED, SENT, PurchaseOrder

from .lifecycle import ENDED, Status
from .models import PO_VENDOR, REMOVED, Chat, Document, Member

PO = '/po'
#: How a link names a record -> the page whose rights count
PAGES = {'po': PO, 'gate': '/store/gate', 'mr': '/store/mr', 'qc': '/store/qc', 'rejected': '/store/rejected', 'stock': '/store/stock', 'issue': '/store/issue', 'return': '/store/return'}


class Me:
    def __init__(self, user=None, vendor=None, person=None):
        self.user, self.vendor = user, vendor
        self.key = f'u:{user.get_username()}' if user else f'v:{vendor.code}:{person.key}'
        self.name = user.get_username() if user else person.name

    @cached_property
    def rights(self):
        return my_rights(self.user) if self.user else {}

    def may(self, page, right='view'):
        return right in self.rights.get(page, [])

    @property
    def writes_po(self):
        return self.may(PO, 'add') or self.may(PO, 'update')


class Somebody(BasePermission):
    """A user or a person of a vendor."""

    def has_permission(self, request, view):
        if request.user and request.user.is_authenticated:
            request.me = Me(user=request.user)
            return True
        found = vendor_of(request)
        request.me = Me(vendor=found[0], person=found[1]) if found else None
        return found is not None


#: So many calls that send something may come from one person in a minute. Nobody types or reads that fast
WRITES = 240


class ChatBase(Base):
    permission_classes = [Somebody]

    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        if request.method == 'POST':
            key = f'chat-writes-{request.me.key}-{int(time.time() // 60)}'
            count = cache.get(key, 0)
            if count >= WRITES:
                raise Refused('Too many messages at once. Wait one minute.', 429)
            cache.set(key, count + 1, 60)


def same_side(a, b):
    """A chat has two sides: the office and the vendor."""
    return a[:2] == b[:2]


NOT_YOURS = 'This chat is not there, or you may not see it.'


class Room:
    """One chat as one person sees it. A chat of a PO is a row only from its first message on."""

    def __init__(self, me, chat):
        self.me, self.chat, self.order = me, chat, chat.order

    @cached_property
    def status(self):
        return Status(self.order)

    @cached_property
    def members(self):
        return [(p, last) for p, last, _ in self.places]

    @cached_property
    def places(self):
        return list(Member.objects.filter(chat=self.chat).values_list('person', 'last_read', 'last_delivered')) if self.chat.pk else []

    @property
    def delivered(self):
        """Up to which message it reached somebody at the other side."""
        return max((max(read, came) for p, read, came in self.places if not same_side(p, self.me.key)), default=0)

    @cached_property
    def closed(self):
        """Why nobody can write here now, or blank."""
        if self.status.name in ENDED:
            return 'This PO is completed. The chat can only be read.' if self.status.name != 'Destroyed' else 'This PO is destroyed. The chat can only be read.'
        if self.chat.vendor_id != self.order.vendor_id:
            return f'The PO is with {self.order.vendor_id} now.'
        if self.order.status not in (APPROVED, SENT):
            return 'The vendor sees this PO, and this chat, after the PO is approved.'
        if self.me.user and not self.me.writes_po:
            return 'To write to the vendor you need the right Add or Update on Purchase order.'
        return ''

    @cached_property
    def others(self):
        """The people at the other side. For a chat that is not written yet: those who will get the first message."""
        there = {p for p, _ in self.members} or self.first_members()
        return {p for p in there if not same_side(p, self.me.key)}

    def first_members(self):
        """The purchaser, who approved it, and the people of the vendor."""
        return {f'u:{n}' for n in (self.order.made_by, self.order.approved_by) if n} | vendor_people(self.chat.vendor)


def vendor_people(vendor):
    return {f'v:{vendor.code}:{key}' for key in people_of(vendor)}


def room_of(me, chat):
    """The chat, when this person may see it."""
    if chat.kind != PO_VENDOR:
        raise Refused(NOT_YOURS)
    order = chat.order
    if me.vendor:
        fine = chat.vendor_id == me.vendor.name == order.vendor_id and order.status in (APPROVED, SENT)
    else:
        fine = me.may(PO)
    if not fine:
        raise Refused(NOT_YOURS)
    return Room(me, chat)


def find_room(me, given):
    """By the number of the chat, or by its PO (`order`)."""
    # A page of version 41 that is still open somewhere: what was meant for the office must never go to the vendor
    if given.get('side') == 'team':
        raise Refused('The chat of the office was taken away. Load the page again.')
    chats = Chat.objects.filter(kind=PO_VENDOR).select_related('order', 'vendor')
    if given.get('id'):
        chat = chats.filter(pk=number(given['id'])).first()
    else:
        order = PurchaseOrder.objects.select_related('vendor').filter(code=str(given.get('order') or '')).first()
        key = f'po:{order.code}:vendor:{order.vendor.code}' if order else ''
        chat = order and (chats.filter(key=key).first() or Chat(kind=PO_VENDOR, key=key, order=order, vendor=order.vendor))
    if not chat:
        raise Refused(NOT_YOURS)
    return room_of(me, chat)


def number(value):
    try:
        return max(0, min(int(value), 2 ** 62))
    except (TypeError, ValueError):
        raise Refused('Wrong data')


def who_gets(room, members):
    """Of the members, those who may still see the chat: users who can log in and have the right, and people the vendor still has."""
    names = [p[2:] for p in members if p.startswith('u:')]
    users = dict(User.objects.filter(username__in=names, is_active=True).values_list('username', 'is_superuser'))
    rights = rights_of([n for n, main in users.items() if not main])
    users = {n: main for n, main in users.items() if main or rights.get(n, {}).get(PO)}
    there = vendor_people(room.chat.vendor) if room.order.vendor_id == room.chat.vendor_id and room.order.status in (APPROVED, SENT) else set()
    return {f'u:{n}' for n in users} | {p for p in members if p in there}


def my_chats(me):
    """The places of this person in the chats that may be seen now."""
    mine = Member.objects.filter(person=me.key, chat__last_message__gt=0, chat__kind=PO_VENDOR)
    if me.vendor:
        return mine.filter(chat__vendor=me.vendor.name, chat__order__vendor=me.vendor.name, chat__order__status__in=(APPROVED, SENT))
    return mine if me.may(PO) else mine.none()


def need_record(me, page, code):
    """Stops when this person may not see the documents of this record."""
    if me.vendor:
        fine = page == 'po' and PurchaseOrder.objects.filter(code=code, vendor=me.vendor.name, status__in=(APPROVED, SENT)).exists()
    else:
        fine = page in PAGES and me.may(PAGES[page])
    if not fine:
        raise Refused('You may not see the documents of this record.')


def my_document(me, pk):
    """The document with its links, when this person may see one of the records it belongs to."""
    found = Document.objects.exclude(status=REMOVED).prefetch_related('links').filter(pk=number(pk)).first()
    links = [(x.page, x.code) for x in found.links.all()] if found else []
    if me.vendor:
        orders = [code for page, code in links if page == 'po']
        fine = bool(orders) and found.vendor_id == me.vendor.name and PurchaseOrder.objects.filter(code__in=orders, vendor=me.vendor.name, status__in=(APPROVED, SENT)).exists()
    else:
        fine = any(page in PAGES and me.may(PAGES[page]) for page, _ in links)
    if not fine:
        raise Refused('This document is not there, or you may not see it.')
    return found
