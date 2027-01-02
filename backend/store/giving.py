"""Stock, material issue, the scan at cutting, and what comes back from production."""
from datetime import date, datetime

from django.db.models import Q, Sum
from django.db.models.functions import Length
from django.utils import timezone

from accounts.base import Refused
from masters.models import Article, Bin, Vendor
from masters.views import plain, stamp

from .ledger import ZERO, after_receipt, entered_json, find, find_all, item_json, items, measures, newest, next_code, past, reason_of, roll_json, rows_of, words
from .models import (APPROVED, CANCELLED, COMPLETED, CUTTING, ISSUED, PLACES, QC_PENDING, REVERSED, TO_VENDOR, Check, Issue, IssueItem, Movement, ProductionReturn, Stock)
from .receiving import bins_json, new_check, place_json, read_bin, settle, stop_checks


def rolls_json(rolls, known):
    bins = {b.code: b for b in Bin.objects.all()}
    return [{'id': s.code, 'vendorRoll': s.vendorRoll, **item_json(known[s.item_id]), **roll_json(s, known[s.item_id]), 'originalQty': plain(s.received if s.originalQty is None else s.originalQty),
             'originalUnit': known[s.item_id].units.name(known[s.item_id], s.originalUnit), 'order': s.order_id, 'mr': s.receipt_id, 'vendor': s.receipt.vendor_id, 'date': s.receipt.date.isoformat(),
             **place_json(s, bins), 'received': plain(s.received), **{p: plain(getattr(s, p)) for p in PLACES}, 'savedOn': stamp(s.saved_on)} for s in rolls.select_related('receipt').order_by('receipt__date', Length('code'), 'code')]


def stock_list(mine, first=None):
    there = Q()
    for place in PLACES:
        there |= Q(**{f'{place}__gt': 0})
    return {'rolls': rolls_json(Stock.objects.filter(there), items()), 'bins': bins_json() if 'update' in mine else []}


def stock_bin(work, data, mine):
    """Rolls are put in another bin. No quantity changes."""
    stock, found = find(Stock, data), read_bin(data.get('bin'))
    was = stock.bin.name if stock.bin_id else 'no bin'
    stock.bin = found
    if found:
        stock.warehouse_id = found.warehouse_id
    work.save(stock)
    work.log(stock.code, 'Bin changed', f'{was} to {found.name if found else "no bin"}')
    return stock.code


def ledger_list(month):
    """One month, because this list only grows."""
    try:
        first = date.fromisoformat(f'{month}-01')
        last = date(first.year + first.month // 12, first.month % 12 + 1, 1)
    except ValueError:
        raise Refused('This is not a month')
    zone = timezone.get_current_timezone()
    start, end = (datetime(d.year, d.month, 1, tzinfo=zone) for d in (first, last))
    return {'rows': movements_json(Movement.objects.filter(moved_on__gte=start, moved_on__lt=end).order_by('-pk'), items())}


def movements_json(rows, known):
    return [{'id': m.pk, 'on': stamp(m.moved_on), 'stock': m.stock_id, **item_json(known[m.item_id]), 'place': m.place, 'came': plain(m.came), 'went': plain(m.went),
             'balance': plain(m.balance), 'what': m.what, 'document': m.document, 'by': m.saved_by, 'entered': '' if m.entered is None else plain(m.entered), 'enteredUnit': m.enteredUnit,
             'gsm': plain(m.gsm) if m.gsm else '', 'width': plain(m.width) if m.width else ''} for m in rows]


def roll_moves(code):
    """All that happened to one roll, with each conversion, the first one first."""
    rows = Movement.objects.filter(stock=code).order_by('pk')
    return {'rows': movements_json(rows, items(rows.values('item')))}


# Material issue

def returned():
    return dict(ProductionReturn.objects.exclude(status=CANCELLED).values_list('sent_id').annotate(Sum('qty')))


def issue_line(x, item, back):
    """One roll of an issue. What came back and what is still there, in the unit it was given out in."""
    x.stock.item = item
    given = entered_json(x, item)
    gone = back.get(x.pk, ZERO)

    def shown(n):
        return given['qty'] if n == x.qty else plain(item.units.change(n, item.unit_id, given['unit'], measures(x.stock)))
    return {'id': x.pk, 'stock': x.stock_id, **given, **roll_json(x.stock, item), 'returned': shown(gone), 'left': shown(x.qty - gone), 'stockLeft': plain(x.qty - gone),
            'scannedBy': x.scanned_by, 'scannedOn': stamp(x.scanned_on) if x.scanned_on else ''}


def issues_json(issues, known):
    back = returned()
    return [{'id': i.code, 'date': i.date.isoformat(), 'to': i.to, 'vendor': i.vendor_id or '', 'article': i.article, 'reference': i.reference, 'remarks': i.remarks, 'status': i.status, 'madeBy': i.made_by, 'savedOn': stamp(i.saved_on),
             'lines': [issue_line(x, known[x.item_id], back) for x in sorted(i.lines.all(), key=lambda x: x.pk)]}
            for i in issues.prefetch_related('lines__stock').order_by('-date', '-code')]


def issue_list(mine, first=None):
    known, lists = items(), None
    if 'add' in mine:
        lists = {'rolls': rolls_json(Stock.objects.filter(available__gt=0), known), 'newestFirst': [i.code for i in known.values() if i.lifoFifo == 'LIFO'],
                 'vendors': [{'id': name, 'name': name} for name in Vendor.objects.order_by('name').values_list('name', flat=True)],
                 'articles': list(Article.objects.exclude(active='Deactive').order_by('name').values_list('name', flat=True).distinct())}
    issues, older = newest(Issue.objects.all(), first, 'date', Q(status=ISSUED))
    return {'issues': issues_json(issues, known), 'lists': lists, 'older': older}


def issue_what(issue):
    return 'Issue to cutting' if issue.to == CUTTING else 'Issue to vendor'


def issue_save(work, data, mine):
    issue = Issue(to=data.get('to'), made_by=work.by, date=past(data.get('date'), 'Issue date'))
    if issue.to not in (CUTTING, TO_VENDOR):
        raise Refused('Choose where the material goes')
    if issue.to == TO_VENDOR:
        issue.vendor = Vendor.objects.filter(name=str(data.get('vendor') or '')).first()
        if issue.vendor is None:
            raise Refused('Choose the vendor')
    for name in ('article', 'reference', 'remarks'):
        setattr(issue, name, words(Issue, name, data.get(name)))
    if issue.article:
        known = Article.objects.filter(name__iexact=issue.article).first()
        if known is None:
            raise Refused(f'Article "{issue.article}" is not in the article master')
        issue.article = known.name
    given = rows_of(data.get('lines'), 'roll')
    asked = {str(x.get('stock') or ''): x for x in given}
    if len(asked) != len(given):
        raise Refused('A roll is there two times')
    stocks = {s.code: s for s in Stock.objects.filter(code__in=asked).select_related('item__category', 'receipt')}
    issue.code = next_code('MI', Issue, issue.date)
    issue.status = ISSUED if issue.to == CUTTING else COMPLETED  # a vendor does not scan here
    work.save(issue)
    for code, x in asked.items():
        stock = stocks.get(code)
        if stock is None:
            raise Refused(f'{code} is not in the stock')
        qty, entered, unit = work.typed(stock, x, stock.available, 'is available', (stock.originalQty, stock.originalUnit) if stock.originalQty and stock.available == stock.received else None)
        if not qty:
            raise Refused(f'{code}: the quantity must be more than 0')
        after_receipt(issue.date, stock)
        line = IssueItem.objects.create(issue=issue, stock=stock, item=stock.item, qty=qty, entered=entered, enteredUnit=unit)
        work.move(stock, {'available': -qty}, issue_what(issue), issue.code, line.pk, (entered, unit))
    work.log(issue.code, 'Issued', form=data.get('form'))
    return issue.code


def issue_cancel(work, data, mine):
    issue, reason = find(Issue, data), reason_of(data)
    if issue.status == CANCELLED:
        raise Refused(f'{issue.code} is cancelled already')
    back = ProductionReturn.objects.filter(issue=issue).exclude(status=CANCELLED).first()
    if back:
        raise Refused(f'First cancel the Production return {back.code}')
    for line in issue.lines.select_related('stock__item'):
        work.undo(line.stock, {'available': -line.qty}, issue_what(issue), issue.code, line.pk, (line.entered, line.enteredUnit))
    issue.status = CANCELLED
    work.save(issue)
    work.log(issue.code, 'Cancelled', reason)
    return issue.code


# Scan at cutting

def scan_list(mine, first=None):
    known = items()
    lines = IssueItem.objects.filter(issue__to=CUTTING).exclude(issue__status=CANCELLED).select_related('issue')
    start = timezone.localtime().replace(hour=0, minute=0, second=0, microsecond=0)
    return {'lines': [{'id': x.pk, 'issue': x.issue_id, 'date': x.issue.date.isoformat(), 'article': x.issue.article, 'stock': x.stock_id, **entered_json(x, known[x.item_id]),
                       'scannedBy': x.scanned_by, 'scannedOn': stamp(x.scanned_on) if x.scanned_on else ''}
                      for x in lines.filter(Q(scanned_on=None) | Q(scanned_on__gte=start)).order_by('issue__date', 'pk')]}


def scan(work, data, mine):
    """The issue is finished when all its rolls were scanned at cutting."""
    code = str(data.get('code') or '').strip().upper()
    lines = IssueItem.objects.filter(stock=code, issue__to=CUTTING).exclude(issue__status=CANCELLED).select_related('issue').order_by('issue__date', 'pk')
    line = lines.filter(scanned_on=None).first()
    if line is None:
        last = lines.last()
        if last:
            raise Refused(f'{code} was scanned already by {last.scanned_by}, with {last.issue_id}')
        raise Refused(f'{code} was not issued to cutting' if Stock.objects.filter(code=code).exists() else f'No roll has the barcode {code[:40]}')
    line.scanned_by, line.scanned_on = work.by, work.now
    line.save()
    work.log(line.issue_id, 'Scanned at cutting', code)
    if not line.issue.lines.filter(scanned_on=None).exists():
        line.issue.status = COMPLETED
        work.save(line.issue)
    return line.stock_id


# Production return

def return_list(mine, first=None):
    known = items()
    given, older = newest(Issue.objects.exclude(status=CANCELLED), first, 'date', Q(status=ISSUED))
    issues = issues_json(given, known) if 'add' in mine else []
    returns, more = newest(ProductionReturn.objects.select_related('issue', 'sent'), first, 'date', Q(status=QC_PENDING))
    for i in issues:  # only what production has, and did not give back yet
        i['lines'] = [x for x in i['lines'] if (i['to'] == TO_VENDOR or x['scannedOn']) and x['left'] != '0']
    return {'issues': [i for i in issues if i['lines']], 'older': older or more,
            'returns': [{'id': r.pk, 'code': r.code, 'date': r.date.isoformat(), 'issue': r.issue_id, 'from': r.issue.vendor_id or CUTTING, 'stock': r.stock_id, **entered_json(r, known[r.sent.item_id]),
                         'check': r.needsQc, 'reason': r.reason, 'status': r.status, 'madeBy': r.made_by, 'savedOn': stamp(r.saved_on)}
                        for r in returns.order_by('-pk')]}


WHAT = 'Production return'


def return_save(work, data, mine):
    issue = Issue.objects.filter(code=str(data.get('issue') or '')).exclude(status=CANCELLED).first()
    if issue is None:
        raise Refused('Choose the Material issue')
    day, reason, check = past(data.get('date'), 'Date'), words(ProductionReturn, 'reason', data.get('reason')), data.get('check') is True
    if day < issue.date:
        raise Refused(f'The date is before the date of {issue.code}')
    if not reason:
        raise Refused('Write why it comes back')
    sent, back, code, qc_no, seen = {str(x.pk): x for x in issue.lines.select_related('stock__item__category')}, returned(), next_code('PR', ProductionReturn, day), None, set()
    for x in rows_of(data.get('lines')):
        line = sent.get(str(x.get('id')))
        if line is None or line.pk in seen:
            raise Refused('Wrong data')
        seen.add(line.pk)
        if not x.get('qty'):
            continue
        if issue.to == CUTTING and not line.scanned_on:
            raise Refused(f'{line.stock_id} was not scanned at cutting yet')
        gone = back.get(line.pk, ZERO)
        qty, entered, unit = work.typed(line.stock, {'qty': x['qty'], 'unit': x.get('unit') or line.enteredUnit}, line.qty - gone, 'of it is with production', None if gone or line.entered is None else (line.entered, line.enteredUnit))
        if not qty:
            continue
        row = ProductionReturn(code=code, date=day, issue=issue, sent=line, stock=line.stock, qty=qty, entered=entered, enteredUnit=unit, needsQc=check, reason=reason, status=QC_PENDING if check else COMPLETED, made_by=work.by)
        work.save(row)
        work.move(line.stock, {'qc' if check else 'available': qty}, WHAT, code, row.pk, (entered, unit))
        if check:
            qc_no = qc_no or next_code('QC', Check, timezone.localdate())
            new_check(work, line.stock, qc_no, code, 'qc', 1, entered, unit, qty)
    if not ProductionReturn.objects.filter(code=code).exists():
        raise Refused('Type the quantity that comes back')
    work.log(code, 'Made', f'QC {qc_no}' if qc_no else '', form=data.get('form'))
    return code


def return_cancel(work, data, mine):
    rows, reason = find_all(ProductionReturn, data), reason_of(data)
    if rows[0].status == CANCELLED:
        raise Refused(f'{rows[0].code} is cancelled already')
    stop_checks(work, rows[0].code, rows[0].code)
    for r in rows:
        work.undo(r.stock, {'qc' if r.needsQc else 'available': r.qty}, WHAT, r.code, r.pk, (r.entered, r.enteredUnit))
        r.status = CANCELLED
        work.save(r)
    work.log(rows[0].code, 'Cancelled', reason)
    return rows[0].code
