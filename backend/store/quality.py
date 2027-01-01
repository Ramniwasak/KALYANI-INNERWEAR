"""QC: check, approval and what is done with the rejected quantity."""
import re
from datetime import datetime, time
from decimal import Decimal

from django.db.models import Q, Sum
from django.utils import timezone

from accounts.base import Refused
from masters.views import plain, stamp
from purchase.models import PurchaseOrderItem
from purchase.views import money

from .ledger import ZERO, after_receipt, find_all, item_json, items, newest, next_code, past, quantity, read, reason_of, rows_of, same, words
from .models import APPROVED, CANCELLED, DEBIT_NOTE, NEW_PRICE, PENDING, REVERSED, SUBMITTED, WAITING, Check, Stock, SupplierReturn
from .receiving import new_check, settle

WHAT = 'QC approval'


def qc_list(mine, first=None):
    known = items()
    # All rolls of a QC number stay together
    start = first and timezone.make_aware(datetime.combine(first, time.min))
    checks, older = newest(Check.objects.all(), start, 'saved_on', Q(code__in=Check.objects.filter(status__in=(PENDING, SUBMITTED)).values('code')))
    if first:
        checks = Check.objects.filter(code__in=checks.values('code'))
    return {'older': older, 'checks': [{
        'id': c.pk, 'code': c.code, 'source': c.source, 'stock': c.stock_id, 'vendorRoll': c.stock.vendorRoll, 'vendor': c.stock.receipt.vendor_id, 'order': c.stock.order_id,
        'mr': c.stock.receipt_id, 'from': c.place, 'round': c.round, **item_json(known[c.stock.item_id]), 'qty': plain(c.qty),
        **{k: plain(getattr(c, k)) for k in ('accepted', 'rejected', 'hold')}, 'reason': c.reason, 'status': c.status, 'checkedBy': c.checked_by,
        'checkedOn': stamp(c.checked_on) if c.checked_on else '', 'approvedBy': c.approved_by, 'approvedOn': stamp(c.approved_on) if c.approved_on else '', 'savedOn': stamp(c.saved_on),
    } for c in checks.select_related('stock__receipt').order_by('-pk')]}


def pick(data, status):
    """The ticked checks of one QC number, as the person sees them."""
    given = {str(x.get('id')): x for x in rows_of(data.get('rows'), 'roll')}
    rows = list(Check.objects.filter(pk__in=[k for k in given if re.fullmatch('[1-9][0-9]{0,17}', k)]).select_related('stock__item').order_by('pk'))
    if len(rows) != len(given):
        raise Refused('A roll is not there any more. Open the list again.')
    if len({c.code for c in rows}) > 1:
        raise Refused('Do one QC number at a time')
    for c in rows:
        same(c, given[str(c.pk)])
        if c.status != status:
            raise Refused(f'{c.stock_id} is {c.status} already. Open the list again.')
    return [(c, given[str(c.pk)]) for c in rows]


def qc_save(work, data, mine):
    """Keeps what was typed. With `submit` it goes to the approval, and then every quantity must be there."""
    submit, rows = data.get('submit') is True, pick(data, PENDING)
    for c, x in rows:
        c.accepted, c.rejected, c.hold = (quantity(x.get(k), blank=True) for k in ('accepted', 'rejected', 'hold'))
        c.reason = words(Check, 'reason', x.get('reason'))
        total, unit = c.accepted + c.rejected + c.hold, c.stock.item.unit_id
        if total > c.qty or submit and total != c.qty:
            raise Refused(f'{c.stock_id}: accepted, rejected and hold together are {plain(total)} {unit}, but {plain(c.qty)} {unit} has to be checked')
        if submit and (c.rejected or c.hold) and not c.reason:
            raise Refused(f'{c.stock_id}: write the reason for the reject or hold')
        if submit:
            c.status = SUBMITTED
        c.checked_by, c.checked_on = work.by, work.now
        work.save(c)
    work.log(rows[0][0].code, 'Submitted' if submit else 'Saved', ', '.join(c.stock_id for c, _ in rows)[:500])
    return rows[0][0].code


def effect(c):
    """What the approval of this check changes in the stock."""
    changes = {'available': c.accepted, 'rejected': c.rejected, 'hold': c.hold}
    return changes | {c.place: changes.get(c.place, ZERO) - c.qty}


def qc_approve(work, data, mine):
    rows, again = [c for c, _ in pick(data, SUBMITTED)], None
    for c in rows:
        work.move(c.stock, effect(c), WHAT, c.code, c.pk)
        c.status, c.approved_by, c.approved_on = APPROVED, work.by, work.now
        work.save(c)
        if c.hold:
            again = again or next_code('QC', Check, timezone.localdate())
            new_check(work, c.stock, again, c.source, 'hold', c.round + 1, c.hold)
    for source in {c.source for c in rows}:
        settle(work, source)
    work.log(rows[0].code, 'Approved', (', '.join(c.stock_id for c in rows) + (f'. On hold: check again with {again}' if again else ''))[:500])
    return rows[0].code


def qc_back(work, data, mine):
    rows, reason = [c for c, _ in pick(data, SUBMITTED)], reason_of(data)
    for c in rows:
        c.status = PENDING
        work.save(c)
    work.log(rows[0].code, 'Sent back to check', reason)
    return rows[0].code


def reserved(stock=None):
    """Roll -> rejected quantity that is already in a return which waits for its approval."""
    rows = SupplierReturn.objects.filter(status=WAITING)
    return dict((rows if stock is None else rows.filter(stock=stock)).values_list('stock_id').annotate(Sum('qty')))


def qc_undo(work, data, mine):
    """Takes approvals back. The same quantity then waits to be checked again."""
    rows, reason = [c for c, _ in pick(data, APPROVED)], reason_of(data)
    for c in rows:
        later = Check.objects.filter(stock=c.stock, source=c.source, round=c.round + 1).exclude(status=REVERSED).first() if c.hold else None
        if later and later.status == APPROVED:
            raise Refused(f'{c.stock_id}: what was on hold is checked already. First undo {later.code}.')
        if c.rejected and c.stock.rejected - reserved(c.stock).get(c.stock_id, ZERO) < c.rejected:
            raise Refused(f'{c.stock_id}: the rejected quantity is in a Supplier return. First cancel that.')
        if c.accepted > c.stock.available:
            raise Refused(f'{c.stock_id}: some of it was given out already, so the QC cannot be undone. First cancel the Material issue.')
        if later:
            later.status = REVERSED
            work.save(later)
        work.undo(c.stock, effect(c), WHAT, c.code, c.pk)
        c.status = REVERSED
        work.save(c)
        new_check(work, c.stock, c.code, c.source, c.place, c.round, c.qty)
    for source in {c.source for c in rows}:
        settle(work, source)
    work.log(rows[0].code, 'Approval undone', f'{reason} ({", ".join(c.stock_id for c in rows)})'[:500])
    return rows[0].code


# Rejected: debit note or new price

def rates(orders):
    return {(x.order_id, x.line): x for x in PurchaseOrderItem.objects.filter(order__in=orders)}


def rejected_list(mine, first=None):
    known, taken = items(), reserved()
    rolls = [s for s in Stock.objects.filter(rejected__gt=0).select_related('receipt').order_by('code') if s.rejected > taken.get(s.code, ZERO)]
    lines = rates({s.order_id for s in rolls})
    reasons = {}
    for stock, reason in Check.objects.filter(stock__in=rolls, status=APPROVED, rejected__gt=0).order_by('pk').values_list('stock_id', 'reason'):
        reasons[stock] = reason
    returns, older = newest(SupplierReturn.objects.select_related('stock'), first, 'date', Q(status=WAITING))
    return {
        'older': older,
        'waiting': [{'stock': s.code, 'vendorRoll': s.vendorRoll, **item_json(known[s.item_id]), 'vendor': s.receipt.vendor_id, 'order': s.order_id, 'mr': s.receipt_id,
                     'qty': plain(s.rejected - taken.get(s.code, ZERO)), 'rate': plain(lines[s.order_id, s.line].rate), 'reason': reasons.get(s.code, '')} for s in rolls],
        'returns': [{'id': r.pk, 'code': r.code, 'date': r.date.isoformat(), 'way': r.way, 'vendor': r.vendor_id, 'order': r.order_id, 'mr': r.stock.receipt_id, 'stock': r.stock_id,
                     'vendorRoll': r.stock.vendorRoll, **item_json(known[r.stock.item_id]), 'qty': plain(r.qty), 'oldRate': plain(r.oldRate), 'rate': plain(r.rate), 'gst': plain(r.gst), 'amount': plain(r.amount),
                     'remarks': r.remarks, 'status': r.status, 'madeBy': r.made_by, 'approvedBy': r.approved_by, 'savedOn': stamp(r.saved_on)}
                    for r in returns.order_by('-pk')]}


def rejected_save(work, data, mine):
    way = data.get('way')
    if way not in (DEBIT_NOTE, NEW_PRICE):
        raise Refused('Choose Debit note or New price')
    given = {str(x.get('stock') or ''): x for x in rows_of(data.get('rows'), 'roll')}
    stocks = list(Stock.objects.filter(code__in=given).select_related('item', 'receipt').order_by('code'))
    if len(stocks) != len(given) or len(given) != len(data['rows']):
        raise Refused('A roll is not there any more. Open the list again.')
    if len({s.receipt.vendor_id for s in stocks}) > 1:
        raise Refused('Choose the rolls of one vendor')
    day, remarks = past(data.get('date'), 'Date'), words(SupplierReturn, 'remarks', data.get('remarks'))
    taken, lines, code = reserved(), rates({s.order_id for s in stocks}), next_code('SR', SupplierReturn, day)
    for s in stocks:
        after_receipt(day, s)
        x, line = given[s.code], lines[s.order_id, s.line]
        qty, left = quantity(x.get('qty')), s.rejected - taken.get(s.code, ZERO)
        if not qty or qty > left:
            raise Refused(f'{s.code}: type a quantity up to {plain(left)} {s.item.unit_id}')
        rate = line.rate
        if way == NEW_PRICE:
            rate = read('store', SupplierReturn._meta.get_field('rate'), x.get('rate'), {})
            if not rate or rate >= line.rate:
                raise Refused(f'{s.code}: the new price must be less than the PO rate {plain(line.rate)}')
        amount = money(qty * rate)
        if amount >= Decimal(10) ** 12:
            raise Refused('Amount is too big')
        work.save(SupplierReturn(code=code, date=day, way=way, vendor_id=s.receipt.vendor_id, order_id=s.order_id, stock=s, qty=qty, oldRate=line.rate, rate=rate, gst=line.gst,
                                 amount=amount, remarks=remarks, made_by=work.by))
    work.log(code, 'Made', way, form=data.get('form'))
    return code


def settled(r):
    """A debit note sends the goods away. With a new price they stay and can be used."""
    return {'rejected': -r.qty} | ({'available': r.qty} if r.way == NEW_PRICE else {})


def rejected_approve(work, data, mine):
    rows = find_all(SupplierReturn, data)
    for r in rows:
        if r.status != WAITING:
            raise Refused(f'{r.code} is {r.status} already')
        work.move(r.stock, settled(r), r.way, r.code, r.pk)
        r.status, r.approved_by = APPROVED, work.by
        work.save(r)
    work.log(rows[0].code, 'Approved')
    return rows[0].code


def rejected_cancel(work, data, mine):
    rows, reason = find_all(SupplierReturn, data), reason_of(data)
    if rows[0].status == CANCELLED:
        raise Refused(f'{rows[0].code} is cancelled already')
    if rows[0].status == APPROVED and 'admin' not in mine:
        raise Refused(f'{rows[0].code} is approved. Only an admin of this page can cancel it.')
    for r in rows:
        if r.status == APPROVED:
            work.undo(r.stock, settled(r), r.way, r.code, r.pk)
        r.status = CANCELLED
        work.save(r)
    work.log(rows[0].code, 'Cancelled', reason)
    return rows[0].code
