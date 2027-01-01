"""What all pages of the store share: the one place where stock changes, numbers, history and small checks."""
import re
from collections import defaultdict
from datetime import timedelta
from decimal import Decimal

from django.db.models import Q, Sum
from django.utils import timezone

from accounts.base import Refused
from accounts.rights import PAGES, my_rights
from masters.models import Item
from masters.views import plain, read, stamp
from purchase.models import APPROVED as PO_APPROVED
from purchase.models import REJECT, SENT, PurchaseOrder
from purchase.views import MONTHS, read_date

from .models import APPROVED, CANCELLED, PENDING, PLACES, SUBMITTED, Check, GateEntryItem, History, Movement, Stock

ZERO = Decimal(0)
#: A roll is asked for by these words in a message
WORDS = {'qc': 'waiting for QC', 'available': 'available', 'hold': 'on hold', 'rejected': 'rejected'}


def need(user, page, right):
    """Stops the call when the person may not do this. Gives all rights on this page."""
    mine = my_rights(user).get(page, [])
    if right not in mine:
        what = 'approve or undo' if right == 'admin' else 'cancel' if right == 'delete' else right
        raise Refused(f'You do not have the right to {what} in {PAGES[page][2]}. Ask the admin.')
    return mine


class Work:
    """One save: who does it, when, and the movements it makes."""

    def __init__(self, user):
        self.user, self.by, self.now = user, user.get_username(), timezone.now()
        self.orders = set()  # the POs of what was changed

    def save(self, row):
        self.orders.add(getattr(row, 'order_id', None))
        row.saved_by, row.saved_on = self.by, self.now
        row.save()

    def log(self, document, what, note='', form=None):
        """`form` is a key that the screen makes once for each form it opens, so a form that is sent twice is saved once."""
        form = str(form or '')[:40] or None
        if form and History.objects.filter(form=form).exists():
            raise Refused('This was saved already. Look at the list.')
        History.objects.create(document=document, what=what, note=note, form=form, saved_by=self.by, saved_on=self.now)

    def move(self, stock, changes, what, document, line):
        """The only way a quantity changes. `changes` is place -> how much more (or less) is there now."""
        rows = []
        for place, change in changes.items():
            if not change:
                continue
            left = getattr(stock, place) + change
            if left < 0:
                raise Refused(f'{stock.code}: only {plain(getattr(stock, place))} {stock.item.unit_id} is {WORDS[place]}')
            setattr(stock, place, left)
            rows.append(Movement(moved_on=self.now, stock=stock, item_id=stock.item_id, place=PLACES[place], came=max(change, ZERO), went=max(-change, ZERO),
                                 balance=left, what=what, document=document, line=line, saved_by=self.by))
        self.save(stock)
        Movement.objects.bulk_create(rows)

    def undo(self, stock, changes, what, document, line):
        """Writes the opposite. The first line stays in the ledger."""
        self.move(stock, {place: -change for place, change in changes.items()}, f'{what}, cancelled', document, line)


def next_code(prefix, model, day):
    """GE/JAN27/0001. Every month starts at 1 again, as a PO does."""
    start = f'{prefix}/{MONTHS[day.month - 1]}{day:%y}/'
    used = [int(m[1]) for c in model.objects.filter(code__startswith=start).values_list('code', flat=True).distinct()
            if (m := re.fullmatch(re.escape(start) + r'(\d{1,9})', c))]
    return f'{start}{max(used, default=0) + 1:04}'


def stock_codes(found, day):
    """A Roll ID for each of these items: F0101270001 is the first letter of the item type, the day of the MR and a number.
    Item types with the same letter share the numbers, so no ID comes twice. Rolls from before
    version 38 keep theirs (R2700001). X: an item without an item type."""
    last, out = {}, []
    for item in found:
        start = f'{next((c for c in type_of(item).upper() if "A" <= c <= "Z"), "X")}{day:%d%m%y}'
        if start not in last:
            last[start] = max((int(c[7:]) for c in Stock.objects.filter(code__startswith=start).values_list('code', flat=True)), default=0)
        last[start] += 1
        out.append(f'{start}{last[start]:04}')
    return out


def type_of(item):
    """The item type, which an item has through its category."""
    return item.category.itemType_id or '' if item.category_id else ''


def past(value, name):
    day = read_date(value, name, True)
    if day > timezone.localdate():
        raise Refused(f'{name} is in the future')
    return day


def after_receipt(day, stock):
    """Nothing can be given out or back before it came."""
    if day < stock.receipt.date:
        raise Refused(f'{stock.code} came in with {stock.receipt_id} on {stock.receipt.date:%d-%m-%Y}. The date cannot be before that.')


def since():
    """The lists show one year, and what is not finished however old it is. So they stay fast when the years go by."""
    return timezone.localdate() - timedelta(days=365)


def newest(rows, first, recent, unfinished):
    """The rows to show, and whether older ones are left out. `first` None: all rows."""
    if first is None:
        return rows, False
    wanted = Q(**{f'{recent}__gte': first}) | unfinished
    return rows.filter(wanted), rows.exclude(wanted).exists()


def quantity(value, blank=False):
    """A quantity that was typed. Blank counts as 0 where that is allowed."""
    return read('store', GateEntryItem._meta.get_field('qty'), value or ('0' if blank else ''), {})


def words(model, field, value):
    return read('store', model._meta.get_field(field), value, {})


def reason_of(data):
    reason = words(History, 'note', data.get('reason'))
    if not reason:
        raise Refused('Write the reason')
    return reason


def rows_of(value, name='line'):
    if not isinstance(value, list) or not all(isinstance(x, dict) for x in value):
        raise Refused('Wrong data')
    if not value:
        raise Refused(f'Add at least one {name}')
    return value


def same(row, data):
    """Stops a save on top of what somebody else did meanwhile."""
    if data.get('savedOn') != stamp(row.saved_on):
        raise Refused(f'{row.saved_by} changed {getattr(row, "code", "this")} meanwhile. Open it again.')
    return row


def find(model, data):
    row = model.objects.filter(pk=str(data.get('id') or '')).first()
    if row is None:
        raise Refused('This is not there any more. Open the list again.')
    return same(row, data)


def find_all(model, data):
    """The lines of a document that has one row for each roll."""
    rows = list(model.objects.filter(code=str(data.get('id') or '')).select_related('stock__item').order_by('pk'))
    if not rows:
        raise Refused('This is not there any more. Open the list again.')
    same(max(rows, key=lambda r: r.saved_on), data)
    return rows


# What is shown of an item, and how much of a PO came

def items(codes=None):
    found = Item.objects.only('code', 'name', 'colour', 'technicalName', 'category', 'unit', 'lifoFifo', 'qcReq', 'gsm', 'width', 'category__name', 'category__itemType').select_related('category')
    return {i.code: i for i in (found if codes is None else found.filter(code__in=codes))}


def item_json(item):
    return {'item': item.code, 'name': item.name, 'colour': item.colour_id or '', 'technicalName': item.technicalName, 'itemType': type_of(item), 'category': item.category_id, 'unit': item.unit_id,
            'gsm': item.gsm, 'width': item.width}


def open_orders():
    """POs for which material may come in."""
    return PurchaseOrder.objects.filter(status__in=(PO_APPROVED, SENT)).exclude(vendorStatus=REJECT)


def progress(orders=None):
    """(PO, line) -> received, accepted, rejected, hold and inQc. Always added up from the rolls and their checks."""
    out = defaultdict(lambda: dict.fromkeys(('received', 'accepted', 'rejected', 'hold', 'inQc'), ZERO))
    rolls = Stock.objects.exclude(receipt__status=CANCELLED)
    checks = Check.objects.filter(source__startswith='MR/', status__in=(PENDING, SUBMITTED, APPROVED))
    if orders is not None:
        rolls, checks = rolls.filter(order__in=orders), checks.filter(stock__order__in=orders)
    for r in rolls.values('order_id', 'line').annotate(n=Sum('received')):
        out[r['order_id'], r['line']]['received'] = r['n']
    for c in checks.values('stock__order_id', 'stock__line', 'status', 'place').annotate(q=Sum('qty'), a=Sum('accepted'), r=Sum('rejected')):
        line = out[c['stock__order_id'], c['stock__line']]
        if c['status'] == APPROVED:
            line['accepted'] += c['a']
            line['rejected'] += c['r']
        else:
            line['hold' if c['place'] == 'hold' else 'inQc'] += c['q']
    # Items that need no QC are accepted when they are received
    for r in rolls.exclude(checks__source__startswith='MR/').values('order_id', 'line').annotate(n=Sum('received')):
        out[r['order_id'], r['line']]['accepted'] += r['n']
    return out
