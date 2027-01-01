"""When the chats of a PO end, and when they are deleted.

Nothing looks at all POs again and again. Each step that changes a PO or its material calls `update`, and only then the PO is
looked at. A completed PO gets the day of the deletion written into `purchase_orders.chat_delete_on`, which has an index.
"""
import json
from datetime import timedelta

from django.conf import settings
from django.db import transaction
from django.utils import timezone

from accounts.base import Refused
from masters.views import ONE
from purchase.models import DESTROYED, REJECT, PurchaseOrder
from purchase.models import WAITING as NOT_APPROVED

from .live import hub
from .models import Chat, ChatHistory

NORMAL, LEAST, MOST = 45, 7, 3650  # days
NOTICE = 7  # days that a chat still has when somebody makes the time shorter
COMPLETED = 'Completed'
ENDED = (COMPLETED, 'Destroyed')
ISSUES = ('Replacement pending', 'Dispute pending')


def days():
    try:
        return int(json.loads(settings.CHAT_SETTINGS.read_text())['days'])
    except (OSError, ValueError, KeyError, TypeError):
        return NORMAL


class Status:
    """How far a PO is, from what the store has. It is worked out, as in the store, and never typed."""

    def __init__(self, order):
        self.lines = list(order.lines.order_by('line'))
        self.name = self.find(order)

    def find(self, order):
        from store.ledger import progress
        from store.models import AT_GATE, DRAFT, GateEntry, Receipt, Stock, SupplierReturn
        from store.models import WAITING as NOT_SETTLED
        if order.status == DESTROYED:
            return 'Destroyed'
        if order.status == NOT_APPROVED:
            return 'Needs approval'
        if order.open_issue:
            return order.open_issue
        if order.vendorStatus == REJECT:
            return 'Rejected by vendor'
        came = progress([order.code])
        lines = [(x, came[order.code, x.line]) for x in self.lines]
        if Stock.objects.filter(order=order, rejected__gt=0).exists() or SupplierReturn.objects.filter(order=order, status=NOT_SETTLED).exists():
            return 'Return pending'
        if any(n['inQc'] or n['hold'] for _, n in lines):
            return 'QC pending'
        if GateEntry.objects.filter(order=order, status=AT_GATE).exists() or Receipt.objects.filter(order=order, status=DRAFT).exists():
            return 'Material at gate'
        if lines and all(n['received'] >= x.qty for x, n in lines):
            return COMPLETED
        return 'Partly received' if any(n['received'] for _, n in lines) else 'Open'


def log(about, what, by, note=''):
    ChatHistory.objects.create(about=about, what=what, note=note[:500], saved_by=by, saved_on=timezone.now())


def update(code, by):
    """Called inside the save of a step, with its lock. Ends the chats of a PO, or opens them again."""
    order = PurchaseOrder.objects.filter(code=code).first()
    if order is None:
        return
    settle(order, Status(order).name in ENDED, by)
    tell(code)


def settle(order, ended, by):
    now = timezone.now()
    if ended and not order.completed_on:
        write(order, completed_on=now, chat_delete_on=delete_day(order, now))
        log(order.code, 'PO completed', by)
    elif not ended and order.completed_on:
        write(order, completed_on=None, chat_delete_on=None)
        log(order.code, 'PO opened again', by, 'The day of the deletion is taken away')


def write(order, **change):
    """Only these columns, so that a PO which somebody has open can still be saved."""
    PurchaseOrder.objects.filter(pk=order.pk).update(**change)
    for name, value in change.items():
        setattr(order, name, value)


def delete_day(order, completed):
    if order.legal_hold or not Chat.objects.filter(order=order).exists():
        return None
    return completed + timedelta(days=days())


def tell(code):
    """Open chats of this PO look at it again, and its vendor at the list of orders."""
    def go():
        chats = set(Chat.objects.filter(order=code).values_list('pk', flat=True))
        with hub.lock:
            to = {v.person for (_, chat), v in hub.looking.items() if chat in chats}
        if to:
            hub.publish(to, {'type': 'status', 'order': code})
        vendor = PurchaseOrder.objects.filter(code=code).values_list('vendor__code', flat=True).first()
        if vendor:
            hub.stale(('vendor/orders',), f'v:{vendor}:')
    transaction.on_commit(go)


def mark(order, by, issue=None, hold=None, note=''):
    """Something that the store cannot know: a dispute, goods that will be replaced, or a legal hold."""
    if issue is not None and issue != order.open_issue:
        write(order, open_issue=issue)
        log(order.code, issue or 'Issue settled', by, note)
    if hold is not None and hold != order.legal_hold:
        write(order, legal_hold=hold)
        log(order.code, 'Legal hold on' if hold else 'Legal hold off', by, note)
        if order.completed_on:
            write(order, chat_delete_on=delete_day(order, order.completed_on))
    update(order.code, by)


def waiting():
    return PurchaseOrder.objects.filter(chat_delete_on__isnull=False, completed_on__isnull=False)


def new_day(order, count, now):
    """A longer time counts for every chat that waits. A shorter one never deletes at once."""
    day = order.completed_on + timedelta(days=count)
    return day if day >= order.chat_delete_on else max(day, min(order.chat_delete_on, now + timedelta(days=NOTICE)))


def change_days(value, by, only_look=False):
    """Gives how many chats wait, and how many of them would now go within NOTICE days."""
    if isinstance(value, bool) or not isinstance(value, int) or not LEAST <= value <= MOST:
        raise Refused(f'Type the days as a number from {LEAST} to {MOST}')
    now = timezone.now()
    with ONE, transaction.atomic():
        orders = list(waiting().only('code', 'completed_on', 'chat_delete_on'))
        soon = 0
        for o in orders:
            o.chat_delete_on = new_day(o, value, now)
            soon += o.chat_delete_on <= now + timedelta(days=NOTICE)
        if not only_look:
            old = days()
            PurchaseOrder.objects.bulk_update(orders, ['chat_delete_on'], batch_size=500)
            log('chat', 'Days changed', by, f'{old} to {value} days')
            settings.CHAT_SETTINGS.parent.mkdir(parents=True, exist_ok=True)
            part = settings.CHAT_SETTINGS.with_suffix('.part')
            part.write_text(json.dumps({'days': value}))
            part.replace(settings.CHAT_SETTINGS)
    return {'waiting': len(orders), 'soon': soon}
