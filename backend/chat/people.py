"""Who somebody is, and which chats and documents this person may see. Asked again at every call.

Private chat: only its two people. The chat with a vendor: that vendor, while the PO is in the vendor login, and users who may
view Purchase order. The chat of the team: only those users. A document follows the record it belongs to.
"""
from functools import cached_property

from rest_framework.permissions import BasePermission

from accounts.base import Base, Refused
from accounts.models import User
from accounts.rights import my_rights, rights_of
from accounts.vendors import people as people_of
from accounts.vendors import vendor_of
from purchase.models import APPROVED, SENT, PurchaseOrder

from .lifecycle import ENDED, Status
from .models import PO_TEAM, PO_VENDOR, PRIVATE, REMOVED, Chat, Document, Member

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


class ChatBase(Base):
    permission_classes = [Somebody]


def same_side(kind, a, b):
    """In the chat with a vendor there are two sides. Everywhere else each person is one."""
    return a[:2] == b[:2] if kind == PO_VENDOR else a == b


NOT_YOURS = 'This chat is not there, or you may not see it.'


class Room:
    """One chat as one person sees it. A chat of a PO is a row only from its first message on."""

    def __init__(self, me, chat, order=None):
        self.me, self.chat, self.order, self.kind = me, chat, order, chat.kind

    @cached_property
    def status(self):
        return Status(self.order)

    @cached_property
    def members(self):
        return list(Member.objects.filter(chat=self.chat).values_list('person', 'last_read')) if self.chat.pk else []

    @cached_property
    def closed(self):
        """Why nobody can write here now, or blank."""
        if self.kind == PRIVATE:
            other = next(iter(self.others))
            return '' if User.objects.filter(username=other[2:], is_active=True).exists() else f'{other[2:]} cannot log in any more.'
        if self.status.name in ENDED:
            return 'This PO is completed. The chat can only be read.' if self.status.name != 'Destroyed' else 'This PO is destroyed. The chat can only be read.'
        if self.kind == PO_VENDOR:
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
        if self.kind == PRIVATE:
            return {f'u:{n}' for n in self.chat.key.split(':', 1)[1].split('|')} - {self.me.key}
        there = {p for p, _ in self.members} or self.first_members()
        return {p for p in there if not same_side(self.kind, p, self.me.key)}

    def first_members(self):
        """The purchaser, who approved it, and the people of the vendor."""
        if self.kind == PRIVATE:
            return self.others | {self.me.key}
        office = {f'u:{n}' for n in (self.order.made_by, self.order.approved_by) if n}
        return office | (vendor_people(self.chat.vendor) if self.kind == PO_VENDOR else set())


def vendor_people(vendor):
    return {f'v:{vendor.code}:{key}' for key in people_of(vendor)}


def room_of(me, chat):
    """The chat, when this person may see it."""
    if chat.kind == PRIVATE:
        if me.user is None or me.user.get_username() not in chat.key.split(':', 1)[1].split('|'):
            raise Refused(NOT_YOURS)
        return Room(me, chat)
    order = chat.order
    if me.vendor:
        fine = chat.kind == PO_VENDOR and chat.vendor_id == me.vendor.name == order.vendor_id and order.status in (APPROVED, SENT)
    else:
        fine = me.may(PO)
    if not fine:
        raise Refused(NOT_YOURS)
    return Room(me, chat, order)


def find_room(me, given):
    """By the number of the chat, by its PO (`order`, and `side` team or vendor), or by the other user (`to`)."""
    chats = Chat.objects.select_related('order', 'vendor')
    if given.get('id'):
        chat = chats.filter(pk=number(given['id'])).first()
        if chat is None:
            raise Refused(NOT_YOURS)
    elif given.get('order'):
        order = PurchaseOrder.objects.select_related('vendor').filter(code=str(given['order'])).first()
        if order is None:
            raise Refused(NOT_YOURS)
        vendor = None if me.user and given.get('side') == 'team' else order.vendor
        key = f'po:{order.code}:' + (f'vendor:{vendor.code}' if vendor else 'team')
        chat = chats.filter(key=key).first() or Chat(kind=PO_VENDOR if vendor else PO_TEAM, key=key, order=order, vendor=vendor)
    else:
        to = str(given.get('to') or '')
        if me.user is None or to == me.user.get_username() or not User.objects.filter(username=to).exists():
            raise Refused('Choose the person')
        key = 'private:' + '|'.join(sorted([me.user.get_username(), to]))
        chat = chats.filter(key=key).first() or Chat(kind=PRIVATE, key=key)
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
    if room.kind != PRIVATE:
        rights = rights_of([n for n, main in users.items() if not main])
        users = {n: main for n, main in users.items() if main or rights.get(n, {}).get(PO)}
    there = vendor_people(room.chat.vendor) if room.kind == PO_VENDOR and room.order.vendor_id == room.chat.vendor_id and room.order.status in (APPROVED, SENT) else set()
    return {f'u:{n}' for n in users} | {p for p in members if p in there}


def my_chats(me):
    """The places of this person in the chats that may be seen now."""
    mine = Member.objects.filter(person=me.key, chat__last_message__gt=0)
    if me.vendor:
        return mine.filter(chat__kind=PO_VENDOR, chat__vendor=me.vendor.name, chat__order__vendor=me.vendor.name, chat__order__status__in=(APPROVED, SENT))
    return mine if me.may(PO) else mine.filter(chat__kind=PRIVATE)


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
        fine = any(page in PAGES and me.may(PAGES[page]) for page, _ in links) or Member.objects.filter(chat__in=[int(c) for p, c in links if p == 'chat'], chat__kind=PRIVATE, person=me.key).exists()
    if not fine:
        raise Refused('This document is not there, or you may not see it.')
    return found
