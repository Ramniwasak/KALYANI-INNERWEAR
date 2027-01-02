"""QC: check, approval and what is done with the rejected quantity."""
import re
from datetime import datetime, time
from decimal import Decimal

from django.db.models import Q, Sum
from django.utils import timezone

from accounts.base import Refused
from masters.units import MOST, split
from masters.views import plain, stamp
from purchase.models import PurchaseOrderItem
from purchase.views import money

from .ledger import ITEM_MASTER, MEASURED, ZERO, after_receipt, entered_json, find_all, item_json, items, measures, newest, next_code, past, quantity, read, reason_of, rows_of, roll_json, same, words
from .models import APPROVED, CANCELLED, DEBIT_NOTE, NEW_PRICE, PENDING, PLACES, REVERSED, SUBMITTED, WAITING, Check, Movement, Stock, SupplierReturn
from .receiving import new_check, settle

WHAT, MEASURE = 'QC approval', 'QC measurement'


def measured_here(units, c):
    """The first check of a roll that came in is where its GSM and width are measured. After that they stay, because material
    is given out by them."""
    return c.round == 1 and c.source.startswith('MR/') and bool(units.of(c.stock.item))


def held(c):
    """What this check is about, in the unit of the stock."""
    return c.qty if c.stockQty is None else c.stockQty


def read_measure(c, name, value, needed):
    """An actual GSM or width. The width is in inches."""
    number, called = read('store', Check._meta.get_field(name), value, {}), 'GSM' if name == 'gsm' else 'Width (IN)'
    if number is None and needed:
        raise Refused(f'{c.stock_id}: type the actual {called}')
    if number is not None and not 1 <= number <= MOST[name]:
        raise Refused(f'{c.stock_id}: the actual {called} must be from 1 to {MOST[name]}')
    return number


def qc_list(mine, first=None):
    known = items()
    # All rolls of a QC number stay together
    start = first and timezone.make_aware(datetime.combine(first, time.min))
    checks, older = newest(Check.objects.all(), start, 'saved_on', Q(code__in=Check.objects.filter(status__in=(PENDING, SUBMITTED)).values('code')))
    if first:
        checks = Check.objects.filter(code__in=checks.values('code'))
    rows = list(checks.select_related('stock__receipt').order_by('-pk'))
    for c in rows:
        c.stock.item = known[c.stock.item_id]
    return {'older': older, 'checks': [{
        'id': c.pk, 'code': c.code, 'source': c.source, 'stock': c.stock_id, 'vendorRoll': c.stock.vendorRoll, 'vendor': c.stock.receipt.vendor_id, 'order': c.stock.order_id,
        'mr': c.stock.receipt_id, 'from': c.place, 'round': c.round, **item_json(known[c.stock.item_id], c.unit), 'qty': plain(c.qty),
        **roll_json(c.stock, known[c.stock.item_id]), 'toMeasure': measured_here(c.stock.item.units, c), 'actualGsm': plain(c.gsm) if c.gsm else '', 'actualWidth': plain(c.width) if c.width else '',
        **{k: plain(getattr(c, k)) for k in ('accepted', 'rejected', 'hold')}, 'reason': c.reason, 'status': c.status, 'checkedBy': c.checked_by,
        'checkedOn': stamp(c.checked_on) if c.checked_on else '', 'approvedBy': c.approved_by, 'approvedOn': stamp(c.approved_on) if c.approved_on else '', 'savedOn': stamp(c.saved_on),
    } for c in rows]}


def pick(data, status):
    """The ticked checks of one QC number, as the person sees them."""
    given = {str(x.get('id')): x for x in rows_of(data.get('rows'), 'roll')}
    rows = list(Check.objects.filter(pk__in=[k for k in given if re.fullmatch('[1-9][0-9]{0,17}', k)]).select_related('stock__item__category').order_by('pk'))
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
        total, unit = c.accepted + c.rejected + c.hold, work.units.name(c.stock.item, c.unit)
        if total > c.qty or submit and total != c.qty:
            raise Refused(f'{c.stock_id}: accepted, rejected and hold together are {plain(total)} {unit}, but {plain(c.qty)} {unit} has to be checked')
        if submit and (c.rejected or c.hold) and not c.reason:
            raise Refused(f'{c.stock_id}: write the reason for the reject or hold')
        if measured_here(work.units, c):
            c.gsm, c.width = (read_measure(c, k, x.get(name), submit) for k, name in (('gsm', 'actualGsm'), ('width', 'actualWidth')))
        if submit:
            c.status = SUBMITTED
        c.checked_by, c.checked_on = work.by, work.now
        work.save(c)
    work.log(rows[0][0].code, 'Submitted' if submit else 'Saved', ', '.join(c.stock_id for c, _ in rows)[:500])
    return rows[0][0].code


def effect(c):
    """What the approval of this check changes in the stock."""
    changes = dict(zip(('available', 'rejected', 'hold'), split(held(c), [c.accepted, c.rejected, c.hold])))
    return changes | {c.place: changes.get(c.place, ZERO) - held(c)}


def measure(work, c):
    """The roll gets the GSM and width of the QC. Stock in KG of a roll that was bought in MTR, or the other way, is then
    another quantity. Nothing of the roll was given out yet, because all of it waited for this check."""
    s, was = c.stock, held(c)
    s.gsm, s.width, s.measuredBy = c.gsm, c.width, MEASURED
    now = work.units.change(c.qty, c.unit, s.item.unit_id, (c.gsm, c.width))
    if not now:
        raise Refused(f'{s.code}: with this GSM and width the quantity is 0')
    s.received, c.stockQty = s.received + now - was, now
    work.move(s, {c.place: now - was}, MEASURE, c.code, c.pk, (c.qty, c.unit))


def unmeasure(work, c):
    """The roll is again as the MR made it."""
    s, first = c.stock, Movement.objects.get(document=c.source, stock=c.stock, place=PLACES['qc'], what='MR')
    change = held(c) - first.came
    s.gsm, s.width, s.measuredBy, s.received, c.stockQty = first.gsm, first.width, ITEM_MASTER, s.received - change, first.came
    work.undo(s, {c.place: change}, MEASURE, c.code, c.pk, (c.qty, c.unit))


def qc_approve(work, data, mine):
    rows, again = [c for c, _ in pick(data, SUBMITTED)], None
    for c in rows:
        if c.gsm and c.width:
            measure(work, c)
        changes = effect(c)
        work.move(c.stock, changes, WHAT, c.code, c.pk, (c.qty, c.unit))
        c.status, c.approved_by, c.approved_on = APPROVED, work.by, work.now
        work.save(c)
        if c.hold:
            again = again or next_code('QC', Check, timezone.localdate())
            new_check(work, c.stock, again, c.source, 'hold', c.round + 1, c.hold, c.unit, split(held(c), [c.accepted, c.rejected, c.hold])[2])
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
        accepted, rejected, _ = split(held(c), [c.accepted, c.rejected, c.hold])
        if rejected and c.stock.rejected - reserved(c.stock).get(c.stock_id, ZERO) < rejected:
            raise Refused(f'{c.stock_id}: the rejected quantity is in a Supplier return. First cancel that.')
        if accepted > c.stock.available:
            raise Refused(f'{c.stock_id}: some of it was given out already, so the QC cannot be undone. First cancel the Material issue.')
        if later:
            later.status = REVERSED
            work.save(later)
        work.undo(c.stock, effect(c), WHAT, c.code, c.pk, (c.qty, c.unit))
        if c.gsm and c.width:
            unmeasure(work, c)
        c.status = REVERSED
        work.save(c)
        new_check(work, c.stock, c.code, c.source, c.place, c.round, c.qty, c.unit, held(c))
    for source in {c.source for c in rows}:
        settle(work, source)
    work.log(rows[0].code, 'Approval undone', f'{reason} ({", ".join(c.stock_id for c in rows)})'[:500])
    return rows[0].code


# Rejected: debit note or new price

def rates(orders):
    return {(x.order_id, x.line): x for x in PurchaseOrderItem.objects.filter(order__in=orders)}


def to_decide(stocks, taken):
    """Roll -> what waits for a decision, in the unit of the stock, and as the QC typed it in the unit of the PO. The second
    is missing when it was typed in more than one unit, and is then worked out."""
    bad, gone = {}, {}
    for stock, unit, n in Check.objects.filter(stock__in=stocks, status=APPROVED, rejected__gt=0).values_list('stock_id', 'unit').annotate(Sum('rejected')):
        bad.setdefault(stock, {})[unit] = n
    for stock, entered, qty in SupplierReturn.objects.filter(stock__in=stocks).exclude(status=CANCELLED).values_list('stock_id', 'entered', 'qty'):
        gone[stock] = gone.get(stock, ZERO) + (qty if entered is None else entered)
    return {s.code: (s.rejected - taken.get(s.code, ZERO), (bad[s.code][s.originalUnit] - gone.get(s.code, ZERO), s.originalUnit) if set(bad.get(s.code, ())) == {s.originalUnit} else None) for s in stocks}


def rejected_list(mine, first=None):
    known, taken = items(), reserved()
    rolls = [s for s in Stock.objects.filter(rejected__gt=0).select_related('receipt').order_by('code') if s.rejected > taken.get(s.code, ZERO)]
    lines, wait = rates({s.order_id for s in rolls}), to_decide(rolls, taken)
    reasons = {}
    for stock, reason in Check.objects.filter(stock__in=rolls, status=APPROVED, rejected__gt=0).order_by('pk').values_list('stock_id', 'reason'):
        reasons[stock] = reason
    returns, older = newest(SupplierReturn.objects.select_related('stock'), first, 'date', Q(status=WAITING))
    def left(s):
        """In the unit of the PO, because the rate is for that one."""
        base, typed = wait[s.code]
        if typed:
            return plain(typed[0])
        item, s.item = known[s.item_id], known[s.item_id]
        return plain(item.units.change(base, item.unit_id, item.units.name(item, s.originalUnit), measures(s)))

    return {
        'older': older,
        'waiting': [{'stock': s.code, 'vendorRoll': s.vendorRoll, **item_json(known[s.item_id], s.originalUnit), 'vendor': s.receipt.vendor_id, 'order': s.order_id, 'mr': s.receipt_id,
                     'qty': left(s), 'rate': plain(lines[s.order_id, s.line].rate), 'reason': reasons.get(s.code, '')} for s in rolls],
        'returns': [{'id': r.pk, 'code': r.code, 'date': r.date.isoformat(), 'way': r.way, 'vendor': r.vendor_id, 'order': r.order_id, 'mr': r.stock.receipt_id, 'stock': r.stock_id,
                     'vendorRoll': r.stock.vendorRoll, **entered_json(r, known[r.stock.item_id]), 'oldRate': plain(r.oldRate), 'rate': plain(r.rate), 'gst': plain(r.gst), 'amount': plain(r.amount),
                     'remarks': r.remarks, 'status': r.status, 'madeBy': r.made_by, 'approvedBy': r.approved_by, 'savedOn': stamp(r.saved_on)}
                    for r in returns.order_by('-pk')]}


def rejected_save(work, data, mine):
    way = data.get('way')
    if way not in (DEBIT_NOTE, NEW_PRICE):
        raise Refused('Choose Debit note or New price')
    given = {str(x.get('stock') or ''): x for x in rows_of(data.get('rows'), 'roll')}
    stocks = list(Stock.objects.filter(code__in=given).select_related('item__category', 'receipt').order_by('code'))
    if len(stocks) != len(given) or len(given) != len(data['rows']):
        raise Refused('A roll is not there any more. Open the list again.')
    if len({s.receipt.vendor_id for s in stocks}) > 1:
        raise Refused('Choose the rolls of one vendor')
    day, remarks = past(data.get('date'), 'Date'), words(SupplierReturn, 'remarks', data.get('remarks'))
    wait, lines, code = to_decide(stocks, reserved()), rates({s.order_id for s in stocks}), next_code('SR', SupplierReturn, day)
    for s in stocks:
        after_receipt(day, s)
        x, line = given[s.code], lines[s.order_id, s.line]
        qty, entered, unit = work.typed(s, {'qty': x.get('qty'), 'unit': s.originalUnit}, wait[s.code][0], 'is rejected', wait[s.code][1])
        if not qty:
            raise Refused(f'{s.code}: type the quantity')
        rate = line.rate
        if way == NEW_PRICE:
            rate = read('store', SupplierReturn._meta.get_field('rate'), x.get('rate'), {})
            if not rate or rate >= line.rate:
                raise Refused(f'{s.code}: the new price must be less than the PO rate {plain(line.rate)}')
        amount = money(entered * rate)
        if amount >= Decimal(10) ** 12:
            raise Refused('Amount is too big')
        work.save(SupplierReturn(code=code, date=day, way=way, vendor_id=s.receipt.vendor_id, order_id=s.order_id, stock=s, qty=qty, entered=entered, enteredUnit=unit, oldRate=line.rate, rate=rate, gst=line.gst,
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
        work.move(r.stock, settled(r), r.way, r.code, r.pk, (r.entered, r.enteredUnit))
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
            work.undo(r.stock, settled(r), r.way, r.code, r.pk, (r.entered, r.enteredUnit))
        r.status = CANCELLED
        work.save(r)
    work.log(rows[0].code, 'Cancelled', reason)
    return rows[0].code
