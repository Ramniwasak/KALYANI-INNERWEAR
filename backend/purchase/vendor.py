"""The orders of the vendor who is logged in (accounts/vendors.py).

A vendor sees only the own POs, only after the office approved them, with the same money as on the PO copy that
the vendor gets. What a vendor does here is information for the office. It never changes stock.
"""
from decimal import Decimal

from django.db import transaction
from django.db.models import Prefetch
from django.utils import timezone
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_protect
from rest_framework.response import Response

from accounts.base import Base, Refused
from accounts.vendors import IsVendor
from masters.views import ONE, plain, read, stamp
from server import notices
from store.models import CANCELLED, GateEntry

from .models import ACCEPT, APPROVED, DISPATCH, DONE, PROCESS, REJECT, SENT, PurchaseOrder, PurchaseOrderItem
from .trail import log, now_sent

#: Step -> from which vendor status, to which. A dispatch can come in parts, so its end is worked out.
STEPS = {'accept': ([''], ACCEPT), 'reject': ([''], REJECT), 'process': ([ACCEPT], PROCESS), 'done': ([PROCESS], DONE),
         'dispatch': ([PROCESS, DONE], None)}
FIELDS = {f.name: f for m in (PurchaseOrder, PurchaseOrderItem) for f in m._meta.fields}


def mine(vendor):
    return PurchaseOrder.objects.filter(vendor_id=vendor.name, status__in=(APPROVED, SENT))


def to_json(orders):
    """Named one by one, so that a new column of the PO is never shown to vendors by itself."""
    orders = orders.prefetch_related(Prefetch('lines', PurchaseOrderItem.objects.order_by('line')))
    return [{
        'id': o.code, 'date': o.date.isoformat(), 'delivery': o.delivery.isoformat() if o.delivery else '', 'remarks': o.remarks,
        'terms': o.terms, 'vendorStatus': o.vendorStatus, 'vendorNote': o.vendorNote,
        'vendorStatusBy': o.vendorStatusBy, 'vendorStatusOn': stamp(o.vendorStatusOn) if o.vendorStatusOn else '', 'savedOn': stamp(o.saved_on),
        **{k: plain(getattr(o, k)) for k in ('subTotal', 'gstAmt', 'freight', 'netTotal')},
        'lines': [{'line': x.line, 'itemName': x.itemName, 'colour': x.colour, 'technicalName': x.technicalName, 'gsm': x.gsm, 'width': x.width,
                   'unit': x.unit, 'remarks': x.remarks, 'delivery': x.due(o).isoformat() if x.due(o) else '', 'qty': plain(x.qty), 'dispatched': plain(x.dispatched),
                   'rate': plain(x.rate), 'gst': plain(x.gst), 'amount': plain(x.amount)} for x in o.lines.all()],
    } for o in sorted(orders, key=lambda o: (o.date, o.code), reverse=True)]


def dispatch(order, given):
    """Adds the quantities that go now. True when nothing is left to send."""
    if not isinstance(given, list) or not all(isinstance(x, dict) for x in given):
        raise Refused('Wrong data')
    lines = {str(x.line): x for x in order.lines.all()}
    now = Decimal(0)
    for x in given:
        line = lines.get(str(x.get('line')))
        if line is None:
            raise Refused('Wrong data')
        if x.get('dispatched') != plain(line.dispatched):  # pressed two times, or typed on another phone meanwhile
            raise Refused('The sent quantity was changed meanwhile. Look at the order again.')
        qty = read('po', FIELDS['qty'], x.get('qty') or '0', {})
        left = line.qty - line.dispatched
        if qty > left:
            raise Refused(f'{line.itemName}{line.colour and ", " + line.colour}: only {plain(left)} {line.unit} is left to send')
        line.dispatched += qty
        now += qty
    if not now:
        raise Refused('Type the quantity that you are sending')
    PurchaseOrderItem.objects.bulk_update(lines.values(), ['dispatched'])
    return all(x.dispatched >= x.qty for x in lines.values())


class MyOrdersView(Base):
    permission_classes = [IsVendor]

    def get(self, request):
        return Response({'orders': to_json(mine(request.vendor))})


@method_decorator(csrf_protect, name='dispatch')
class MyOrderStepView(Base):
    permission_classes = [IsVendor]

    def post(self, request, step):
        from chat import lifecycle
        if step not in STEPS:
            raise Refused('There is no such step', 404)
        start, end = STEPS[step]
        with ONE, transaction.atomic():
            order = mine(request.vendor).filter(code=str(request.data.get('id') or '')).first()
            if order is None or request.data.get('savedOn') != stamp(order.saved_on):
                raise Refused('Kalyani changed this order meanwhile. Look at the list again.')
            if order.vendorStatus not in start:
                raise Refused('This was done already. Look at the order again.')
            if step == 'reject':
                order.vendorNote = read('po', FIELDS['vendorNote'], request.data.get('note'), {})
                if not order.vendorNote:
                    raise Refused('Write why you cannot do this order')
                if GateEntry.objects.filter(order=order).exclude(status=CANCELLED).exists():  # else that delivery could not be counted any more
                    raise Refused('Material of this order came to Kalyani already, so it cannot be rejected. Talk to Kalyani.')
            sent = now_sent(order, request.data.get('lines')) if step == 'dispatch' else ''
            if step == 'dispatch':
                end = DISPATCH if dispatch(order, request.data.get('lines')) else order.vendorStatus
            order.vendorStatus, order.vendorStatusOn = end, timezone.now()
            order.vendorStatusBy = request.person.name
            order.save(update_fields=['vendorStatus', 'vendorNote', 'vendorStatusOn', 'vendorStatusBy'])
            log(order.code, f'Vendor: {step.capitalize()}', f'{request.person.name} ({request.vendor.name})', order.vendorNote if step == 'reject' else sent)
            if step == 'reject':
                lifecycle.update(order.code, request.person.name)
            else:
                lifecycle.tell(order.code)  # to the other people of this vendor
            notices.later('vendor', '', order.code, step)
        return Response(to_json(mine(request.vendor).filter(code=order.code))[0])
