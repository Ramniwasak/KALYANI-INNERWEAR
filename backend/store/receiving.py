"""Gate entry and MR (material receipt). The vendor, the PO and the items come from the PO, the MR takes them from the gate."""
from django.db.models import Prefetch, Q
from django.db.models.functions import Length

from accounts.base import Refused
from masters.models import Bin, Item
from masters.views import plain, stamp
from purchase.models import PurchaseOrderItem

from .ledger import ZERO, find, item_json, items, measures, newest, next_code, open_orders, order_units, past, progress, quantity, read_date, reason_of, rows_of, stock_codes, words
from .models import (APPROVED, AT_GATE, CANCELLED, COMPLETED, DRAFT, PARTLY, PENDING, QC_PENDING, RECEIVED, REVERSED, SUBMITTED, Check, GateEntry, GateEntryItem,
                     ProductionReturn, Receipt, Stock)

MOST_ROLLS = 500


def live(model):
    return model.objects.exclude(status=CANCELLED)


# Gate entry

def orders_json():
    """POs that still wait for material, with what each line waits for."""
    # One that is completed waits for nothing. Without them the list stays short when the years go by
    orders = list(open_orders().filter(completed_on=None).prefetch_related(Prefetch('lines', PurchaseOrderItem.objects.order_by('line'))))
    codes = [o.code for o in orders]
    came, known = progress(codes), items()
    at_gate = {}  # came to the gate before, counted or not
    for order, line, qty in GateEntryItem.objects.filter(entry__order__in=codes).exclude(entry__status=CANCELLED).values_list('entry__order_id', 'line', 'qty'):
        at_gate[order, line] = at_gate.get((order, line), ZERO) + qty
    out = []
    for o in sorted(orders, key=lambda o: (o.date, o.code), reverse=True):
        lines = [{**item_json(known[x.item_id], x.unit), 'line': x.line, 'ordered': plain(x.qty), 'received': plain(came[o.code, x.line]['received']),
                  'pending': plain(max(x.qty - came[o.code, x.line]['received'], ZERO)),
                  # What the vendor said was sent, and did not come to the gate yet
                  'onTheWay': plain(max(x.dispatched - at_gate.get((o.code, x.line), ZERO), ZERO))} for x in o.lines.all()]
        if any(x['pending'] != '0' for x in lines):
            out.append({'id': o.code, 'date': o.date.isoformat(), 'vendor': o.vendor_id, 'lines': lines})
    return out


def entries_json(entries, known):
    receipts, ordered = dict(live(Receipt).values_list('entry_id', 'code')), order_units(entries.values('order'))
    return [{'id': e.code, 'date': e.date.isoformat(), 'order': e.order_id, 'vendor': e.vendor_id, 'challanNo': e.challanNo, 'challanDate': e.challanDate.isoformat() if e.challanDate else '',
             'vehicleNo': e.vehicleNo, 'packages': e.packages, 'remarks': e.remarks, 'status': e.status, 'mr': receipts.get(e.code, ''), 'madeBy': e.made_by, 'savedOn': stamp(e.saved_on),
             'lines': [{**item_json(known[x.item_id], ordered.get((e.order_id, x.line))), 'line': x.line, 'qty': plain(x.qty)} for x in sorted(e.lines.all(), key=lambda x: x.line)]}
            for e in entries.prefetch_related('lines').order_by('-date', '-code')]


FINISHED = (COMPLETED, CANCELLED)


def gate_list(mine, first=None):
    entries, older = newest(GateEntry.objects.all(), first, 'date', ~Q(status__in=FINISHED))
    return {'entries': entries_json(entries, items()), 'older': older, 'orders': orders_json() if {'add', 'update'} & set(mine) else None}


def gate_save(work, data, mine):
    fresh = not data.get('id')
    if fresh:
        order = open_orders().filter(code=str(data.get('order') or '')).first()
        if order is None:
            raise Refused('Choose the PO. Only an approved PO can get material.')
        entry = GateEntry(order=order, vendor_id=order.vendor_id, made_by=work.by)
    else:
        entry = find(GateEntry, data)
        order = entry.order
        draft = live(Receipt).filter(entry=entry).first()
        if entry.status != AT_GATE or draft:
            raise Refused(f'{entry.code} has the MR {draft.code}, so it cannot be changed' if draft else f'{entry.code} is {entry.status}, so it cannot be changed')
    entry.date = past(data.get('date'), 'Gate date')
    entry.challanNo = words(GateEntry, 'challanNo', data.get('challanNo')) if str(data.get('challanNo') or '').strip() else ''
    if not entry.challanNo:
        raise Refused('Vendor Challan No is blank')
    entry.challanDate = read_date(data.get('challanDate'), 'Challan date')
    for name in ('vehicleNo', 'packages', 'remarks'):
        setattr(entry, name, words(GateEntry, name, data.get(name)))
    twice = live(GateEntry).filter(order=order, challanNo__iexact=entry.challanNo).exclude(code=entry.code).first()
    if twice:
        raise Refused(f'The challan {entry.challanNo} of this PO came in already with {twice.code}')
    ordered, lines, seen = {str(x.line): x for x in order.lines.all()}, [], set()
    for x in rows_of(data.get('lines')):
        line = ordered.get(str(x.get('line')))
        if line is None or line.line in seen:
            raise Refused('Wrong data')
        seen.add(line.line)
        qty = quantity(x.get('qty'), blank=True)
        if qty:
            lines.append(GateEntryItem(line=line.line, item_id=line.item_id, qty=qty))
    if not lines:
        raise Refused('Type the quantity on the challan for at least one item')
    if fresh:
        entry.code = next_code('GE', GateEntry, entry.date)
    work.save(entry)
    entry.lines.all().delete()
    for x in lines:
        x.entry = entry
    GateEntryItem.objects.bulk_create(lines)
    work.log(entry.code, 'Made' if fresh else 'Changed', form=data.get('form'))
    return entry.code


def gate_cancel(work, data, mine):
    entry, reason = find(GateEntry, data), reason_of(data)
    receipt = live(Receipt).filter(entry=entry).first()
    if receipt:
        raise Refused(f'First cancel the MR {receipt.code} of this gate entry')
    if entry.status != AT_GATE:
        raise Refused(f'{entry.code} is {entry.status}')
    entry.status = CANCELLED
    work.save(entry)
    work.log(entry.code, 'Cancelled', reason)
    return entry.code


# MR

def place_json(stock, bins):
    """A bin belongs to a warehouse. Without a bin, the warehouse of the item counts."""
    found = bins.get(stock.bin_id)
    return {'bin': stock.bin_id or '', 'binName': found.name if found else '', 'warehouse': (found.warehouse_id if found else stock.warehouse_id) or ''}


def bins_json():
    return [{'id': b.code, 'name': f'{b.name}, {b.warehouse_id}'} for b in Bin.objects.order_by('warehouse_id', 'name')]


def read_bin(value):
    code = str(value or '')
    if not code:
        return None
    found = Bin.objects.filter(code=code).first()
    if found is None:
        raise Refused('This bin is not in the Bin master any more')
    return found


def mr_list(mine, first=None):
    known, writes = items(), bool({'add', 'update'} & set(mine))
    bins = {b.code: b for b in Bin.objects.all()}
    found, older = newest(Receipt.objects.all(), first, 'date', ~Q(status__in=FINISHED))
    receipts = found.select_related('entry').prefetch_related('entry__lines', Prefetch('rolls', Stock.objects.order_by(Length('code'), 'code')))
    ordered = order_units(found.values('order'))
    wait = entries_json(GateEntry.objects.filter(status=AT_GATE), known) if writes else []
    return {
        'older': older,
        'receipts': [{'id': r.code, 'date': r.date.isoformat(), 'entry': r.entry_id, 'challanNo': r.entry.challanNo, 'order': r.order_id, 'vendor': r.vendor_id, 'remarks': r.remarks, 'status': r.status,
                      'madeBy': r.made_by, 'savedOn': stamp(r.saved_on), 'draft': r.draft if r.status == DRAFT else [],
                      'lines': [{**item_json(known[x.item_id], ordered.get((r.order_id, x.line))), 'line': x.line, 'qty': plain(x.qty)} for x in sorted(r.entry.lines.all(), key=lambda x: x.line)],
                      'rolls': [{**item_json(known[s.item_id], s.originalUnit), 'id': s.code, 'line': s.line, 'vendorRoll': s.vendorRoll, 'qty': plain(s.received if s.originalQty is None else s.originalQty), **place_json(s, bins)} for s in r.rolls.all()]}
                     for r in receipts.order_by('-date', '-code')],
        'entries': [e for e in wait if not e['mr']], 'pending': {f'{order} {line}': n for order, line, n in pending_lines()} if writes else {}, 'bins': bins_json() if writes else []}


def pending_lines():
    """Of the POs with a delivery that still has to be counted."""
    orders = list(GateEntry.objects.filter(status=AT_GATE).values_list('order', flat=True).distinct())
    came = progress(orders)
    for x in PurchaseOrderItem.objects.filter(order__in=open_orders().filter(code__in=orders)):
        yield x.order_id, x.line, plain(x.qty - came[x.order_id, x.line]['received'])


def read_rolls(given, entry):
    """Line of the PO -> its rolls, as they were typed and checked."""
    lines = {str(x.line): x for x in entry.lines.all()}
    if not isinstance(given, list) or not all(isinstance(x, dict) for x in given):
        raise Refused('Wrong data')
    if len(given) > MOST_ROLLS:
        raise Refused(f'{MOST_ROLLS} rolls at most in one MR')
    rolls = []
    for x in given:
        if str(x.get('line')) not in lines:
            raise Refused('Wrong data')
        qty = quantity(x.get('qty'), blank=True)
        rolls.append({'line': int(x['line']), 'qty': plain(qty) if qty else '', 'vendorRoll': words(Stock, 'vendorRoll', x.get('vendorRoll')), 'bin': str(x.get('bin') or '')[:60]})
    return rolls


def mr_save(work, data, mine):
    fresh, confirm = not data.get('id'), data.get('confirm') is True
    if fresh:
        entry = GateEntry.objects.filter(code=str(data.get('entry') or '')).first()
        if entry is None:
            raise Refused('Choose the Gate entry')
        other = live(Receipt).filter(entry=entry).first()
        if entry.status != AT_GATE or other:
            raise Refused(f'{entry.code} has an MR already: {other.code}' if other else f'{entry.code} is {entry.status}')
        receipt = Receipt(entry=entry, order_id=entry.order_id, vendor_id=entry.vendor_id, made_by=work.by)
    else:
        receipt = find(Receipt, data)
        entry = receipt.entry
        if receipt.status != DRAFT:
            raise Refused(f'{receipt.code} is {receipt.status}, so it cannot be changed. It can be cancelled and made again.')
    receipt.date = past(data.get('date'), 'MR date')
    if receipt.date < entry.date:
        raise Refused(f'The MR date is before the gate date of {entry.code}')
    receipt.remarks, receipt.draft = words(Receipt, 'remarks', data.get('remarks')), read_rolls(data.get('rolls'), entry)
    if fresh:
        receipt.code = next_code('MR', Receipt, receipt.date)
    work.save(receipt)
    work.log(receipt.code, 'Draft made' if fresh else 'Draft changed', form=data.get('form'))
    if confirm:
        confirm_receipt(work, receipt, 'admin' in mine)
    return receipt.code


def confirm_receipt(work, receipt, may_more):
    rolls = [x for x in receipt.draft if x['qty']]
    if not rolls:
        raise Refused('Type the quantity that you received')
    if not open_orders().filter(code=receipt.order_id).exists():
        raise Refused(f'The PO {receipt.order_id} is not open any more')
    lines = {x.line: x for x in receipt.order.lines.all()}
    came, known = progress([receipt.order_id]), {i.code: i for i in Item.objects.select_related('category').filter(code__in=[x.item_id for x in lines.values()])}
    sums = {}
    for x in rolls:
        sums[x['line']] = sums.get(x['line'], ZERO) + quantity(x['qty'])
    for n, total in sums.items():
        left, item = lines[n].qty - came[receipt.order_id, n]['received'], known[lines[n].item_id]
        unit = work.units.name(item, lines[n].unit)
        if total > left and not may_more:
            raise Refused(f'{item.name}: {plain(total)} {unit} is more than the PO still waits for ({plain(max(left, ZERO))}). Only an admin of this page can take more.')
        if total > left:
            work.log(receipt.code, 'More than the PO', f'{item.name}: {plain(total)} {unit}, pending was {plain(max(left, ZERO))}')
    receipt.draft, receipt.status = [], QC_PENDING
    work.save(receipt)
    qc_no = None
    for x, code in zip(rolls, stock_codes([known[lines[x['line']].item_id] for x in rolls], receipt.date)):
        item, found = known[lines[x['line']].item_id], read_bin(x['bin'])
        stock = Stock(code=code, item=item, receipt=receipt, order_id=receipt.order_id, line=x['line'], vendorRoll=x['vendorRoll'],
                      warehouse_id=found.warehouse_id if found else item.warehouse_id, bin=found, originalQty=quantity(x['qty']),
                      originalUnit=work.units.name(item, lines[x['line']].unit))
        # Until the QC has measured this roll, the GSM and width of the item master count
        try:
            stock.received = work.units.change(stock.originalQty, stock.originalUnit, item.unit_id, measures(stock))
        except Refused as error:
            raise Refused(f'{item.name}: {error.message}')
        if not stock.received:
            raise Refused(f'{item.name}: {x["qty"]} {stock.originalUnit} is too little for a roll')
        work.save(stock)
        needs = item.qcReq != 'No'  # blank counts as Yes
        work.move(stock, {'qc' if needs else 'available': stock.received}, 'MR', receipt.code, x['line'], (stock.originalQty, stock.originalUnit))
        if needs:
            qc_no = qc_no or next_code('QC', Check, receipt.date)
            new_check(work, stock, qc_no, receipt.code, 'qc', 1, stock.originalQty, stock.originalUnit, stock.received)
    work.log(receipt.code, 'Confirmed', f'{len(rolls)} roll{"s" if len(rolls) > 1 else ""}' + (f', {qc_no}' if qc_no else ', no QC needed'))
    settle(work, receipt.code)


def new_check(work, stock, code, source, place, round_, qty, unit, stock_qty):
    """`qty` in `unit`, and the same in the unit of the stock."""
    work.save(Check(code=code, source=source, stock=stock, place=place, round=round_, qty=qty, unit=unit, stockQty=stock_qty))


def settle(work, source):
    """The status of an MR and its gate entry, or of a production return, follows from its checks."""
    checks = set(Check.objects.filter(source=source).exclude(status=REVERSED).values_list('status', flat=True))
    waits = bool(checks & {PENDING, SUBMITTED})
    status = COMPLETED if not waits else PARTLY if APPROVED in checks else QC_PENDING
    if source.startswith('PR/'):
        for row in ProductionReturn.objects.filter(code=source).exclude(status__in=(CANCELLED, status)):
            row.status = status
            work.save(row)
        return
    receipt = Receipt.objects.select_related('entry').get(code=source)
    if receipt.status != status:
        receipt.status = status
        work.save(receipt)
    gate = COMPLETED if status == COMPLETED else RECEIVED
    if receipt.entry.status != gate:
        receipt.entry.status = gate
        work.save(receipt.entry)


def stop_checks(work, source, document):
    """Before a document is cancelled: its checks must not have changed the stock yet."""
    checks = Check.objects.filter(source=source).exclude(status=REVERSED)
    done = checks.filter(status=APPROVED).first()
    if done:
        raise Refused(f'The QC {done.code} of {document} is approved. An admin of QC check has to undo that first.')
    for check in checks:
        check.status = REVERSED
        work.save(check)


def mr_cancel(work, data, mine):
    receipt, reason = find(Receipt, data), reason_of(data)
    if receipt.status == CANCELLED:
        raise Refused(f'{receipt.code} is cancelled already')
    checked = set(Check.objects.filter(source=receipt.code).values_list('stock_id', flat=True))
    stop_checks(work, receipt.code, receipt.code)
    for stock in receipt.rolls.select_related('item'):
        if stock.code not in checked and stock.available != stock.received:
            raise Refused(f'{stock.code} of this MR was given out already. First cancel that Material issue.')
        work.undo(stock, {'qc' if stock.code in checked else 'available': stock.received}, 'MR', receipt.code, stock.line, (stock.originalQty, stock.originalUnit))
    receipt.status, receipt.entry.status = CANCELLED, AT_GATE
    work.save(receipt)
    work.save(receipt.entry)
    work.log(receipt.code, 'Cancelled', reason)
    return receipt.code
