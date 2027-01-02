"""The history of a PO: who did what, when, and what was changed. It stands in the table store_history, with that of the store."""
from django.utils import timezone

from accounts.base import Refused
from masters.views import plain
from store.models import History


def log(code, what, by, note='', form=None):
    """`form` is a key that the screen makes once for each form it opens, so a form that is sent twice makes one PO."""
    form = str(form or '')[:40] or None
    twice = History.objects.filter(form=form).first() if form else None
    if twice:
        raise Refused(f'This was saved already as {twice.document}. Look at the list.')
    History.objects.create(document=code, what=what, note=note[:500], form=form, saved_by=by[:150], saved_on=timezone.now())


def picture(order):
    """What a person would want to know about a change."""
    head = {'Party Name': order.vendor_id, 'Order Date': order.date.isoformat(), 'Delivery Date': order.delivery.isoformat() if order.delivery else '', 'Freight': plain(order.freight),
            'Net Total': plain(order.netTotal), 'Po Remarks': order.remarks, 'Terms': order.terms}
    lines = {f'Line {x.line}': f'{x.itemName}{x.colour and ", " + x.colour} {plain(x.qty)} {x.unit} at {plain(x.rate)}, GST {plain(x.gst)}%{x.article and ", for " + x.article}{x.remarks and ", " + x.remarks}{f", delivery {x.due(order)}" if x.due(order) else ""}'
             for x in order.lines.order_by('line')}
    return head | lines


def changes(before, after):
    """Net Total 100 to 200. Line 2: nothing to Hook 5 PCS at 2, GST 12%"""
    names = [*before, *(n for n in after if n not in before)]
    said = [f'{n}: {(before.get(n) or "nothing")[:120]} to {(after.get(n) or "nothing")[:120]}' for n in names if before.get(n, '') != after.get(n, '')]
    return '. '.join(said) or 'Nothing was different'


def now_sent(order, given):
    """The quantities that a vendor sends now, for the history. dispatch() in vendor.py checks them."""
    lines = {str(x.line): x for x in order.lines.all()}
    rows = [x for x in given if isinstance(x, dict)] if isinstance(given, list) else []
    return ', '.join(f'{lines[str(x["line"])].itemName} {x.get("qty")} {lines[str(x["line"])].unit}' for x in rows if str(x.get('line')) in lines and x.get('qty') not in (None, '', '0'))
