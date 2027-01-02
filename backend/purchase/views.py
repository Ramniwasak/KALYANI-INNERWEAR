"""Read, save, approve and delete purchase orders. The rights are those of the page /po (accounts/rights.py).

Needs approval -> Approved -> Sent, or Destroyed. A PO can be changed only while it needs approval. Approve, destroy and
take back need the right "admin" on the page.
"""
import base64
import binascii
import re
from datetime import date
from decimal import ROUND_HALF_UP, Decimal

from django.db import transaction
from django.db.models import Prefetch
from django.utils import timezone
from rest_framework.response import Response

from accounts.base import unless_same
from accounts.mail import send as send_mail
from accounts.rights import my_rights
from accounts.views import Base, Refused
from masters import units
from masters.models import Article, Category, Item, ItemType, Unit, Vendor
from masters.views import ONE, plain, read, stamp
from server import notices
from store.models import CANCELLED, Check, GateEntry, Receipt, Stock

from .models import APPROVED, DESTROYED, SENT, TABLES, WAITING, PurchaseOrder, PurchaseOrderItem, VendorPrice
from .prices import PAGE as PRICES
from .prices import WAITS
from .trail import changes, log, picture

PAGE = '/po'
MONTHS = 'JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC'.split()
RAW = 'Raw material'  # only these vendors get a PO. Job work, stitching and finished goods have orders of their own
MOST = Decimal(10) ** 12
BIGGEST_PDF = 15 * 1024 * 1024  # Gmail takes 25 MB, and a file grows by a third in a mail
ORDER = {f.name: f for f in PurchaseOrder._meta.fields}
LINE = {f.name: f for f in PurchaseOrderItem._meta.fields}
#: Step -> from which status, to which status, the right it needs
STEPS = {
    'approve': ([WAITING], APPROVED, 'admin'),
    'send': ([APPROVED], SENT, 'update'),
    'destroy': ([WAITING, APPROVED], DESTROYED, 'admin'),
    'takeBack': ([APPROVED, SENT, DESTROYED], WAITING, 'admin'),
}
#: Step -> how the history of the PO calls it
WORDS = {'approve': 'Approved', 'send': 'Marked as sent', 'destroy': 'Destroyed', 'takeBack': 'Taken back'}


def need(user, right):
    """Stops the call when the person may not do this. Gives all rights on this page."""
    mine = my_rights(user).get(PAGE, [])
    if right not in mine:
        what = 'approve, destroy or take back a Purchase order' if right == 'admin' else f'{right} in Purchase order'
        raise Refused(f'You do not have the right to {what}. Ask the admin.')
    return mine


def money(value):
    """To the paisa, half a paisa up. frontend/src/domain/po.ts counts the same way."""
    return value.quantize(Decimal('0.01'), ROUND_HALF_UP)


def read_date(value, name, needed=False):
    text = str(value or '').strip()
    if not text:
        if needed:
            raise Refused(f'{name} is blank')
        return None
    try:
        day = date.fromisoformat(text)
    except ValueError:
        raise Refused(f'{name} is not a date')
    if not 2020 <= day.year <= timezone.localdate().year + 2:
        raise Refused(f'{name}: the year {day.year} looks wrong')
    return day


def next_number(day):
    """DEC26/0001. Every month starts at 1 again."""
    start = f'{MONTHS[day.month - 1]}{day:%y}/'
    used = [int(m[1]) for c in PurchaseOrder.objects.filter(code__startswith=start).values_list('code', flat=True)
            if (m := re.fullmatch(re.escape(start) + r'(\d{1,9})', c))]
    return f'{start}{max(used, default=0) + 1:04}'


def find(data):
    """The PO that the person has on the screen, as long as nobody changed it since."""
    order = PurchaseOrder.objects.filter(code=str(data.get('id') or '')).first()
    if order is None:
        raise Refused('This PO is not there any more. Open the list again.')
    if data.get('savedOn') != stamp(order.saved_on):
        raise Refused(f'{order.saved_by} changed {order.code} meanwhile. Open it again.')
    return order


def read_lines(given, order):
    """Checks the lines, and takes the details of each item from the item master."""
    if not isinstance(given, list) or not all(isinstance(x, dict) for x in given):
        raise Refused('Wrong data')
    if not given:
        raise Refused('Add at least one item')
    items, known = {i.code: i for i in Item.objects.select_related('category').filter(code__in={str(x.get('item') or '') for x in given})}, units.Units()
    old = list(order.lines.all()) if order.code else []
    had_articles = {x.article for x in old}
    articles = {n.lower(): n for n in Article.objects.values_list('name', flat=True).distinct()}
    lines = []
    for n, x in enumerate(given, 1):
        try:
            item = items.get(str(x.get('item') or ''))
            if item is None:
                raise Refused('This item is not in the item master any more' if x.get('item') else 'Choose the item')
            article = str(x.get('article') or '').strip()
            if article and article not in had_articles:
                if article.lower() not in articles:
                    raise Refused(f'Article "{article}" is not in the article master')
                article = articles[article.lower()]
            unit = known.asked(item, x.get('unit'))
            known.change(Decimal(1), unit, item.unit_id, units.of_item(item))  # refuses what the MR could not take into the stock
            line = PurchaseOrderItem(
                line=n, item=item, itemName=item.name, colour=item.colour_id or '', technicalName=item.technicalName, category=item.category_id,
                gsm=item.gsm, width=item.width, unit=unit, article=article,
                **{k: read('po', LINE[k], x.get(k), {}) for k in ('qty', 'rate', 'remarks')},
                gst=read('po', LINE['gst'], x.get('gst') or '0', {}), delivery=read_date(x.get('delivery'), 'Delivery Date') or order.delivery)
            if line.delivery and line.delivery < order.date:
                raise Refused('Delivery Date is before the Order Date')
            if not line.qty:
                raise Refused('Qty must be more than 0')
            line.amount = money(line.qty * line.rate)
            if line.amount >= MOST:
                raise Refused('Amount is too big')
        except Refused as error:
            raise Refused(f'Line {n}: {error.message}')
        lines.append(line)
    return lines


def save(data, user):
    fresh = not data.get('id')
    need(user, 'add' if fresh else 'update')
    order = PurchaseOrder(made_by=user.get_username()) if fresh else find(data)
    if order.status != WAITING:
        raise Refused(f'{order.code} is {order.status}, so it cannot be changed. An admin can take it back first.')
    before = None if fresh else picture(order)
    order.date = read_date(data.get('date'), 'Order Date', True)
    order.delivery = read_date(data.get('delivery'), 'Delivery Date')
    if order.delivery and order.delivery < order.date:
        raise Refused('Delivery Date is before the Order Date')
    vendor = Vendor.objects.filter(code=str(data.get('vendor') or '')).first()
    if vendor is None:
        raise Refused('Choose the Party Name')
    if vendor.type != RAW and vendor.name != order.vendor_id:
        raise Refused(f'{vendor.name} is not a vendor for {RAW}')
    order.vendor_id = vendor.name
    order.remarks = read('po', ORDER['remarks'], data.get('remarks'), {})
    order.terms = read('po', ORDER['terms'], data.get('terms'), {})
    order.freight = read('po', ORDER['freight'], data.get('freight') or '0', {})
    lines = read_lines(data.get('lines'), order)
    order.totalQty = sum(x.qty for x in lines)
    order.subTotal = sum(x.amount for x in lines)
    order.gstAmt = sum(money(x.amount * x.gst / 100) for x in lines)
    order.netTotal = order.subTotal + order.gstAmt + order.freight
    if order.netTotal >= MOST:
        raise Refused('Net Total is too big')
    order.saved_by, order.saved_on = user.get_username(), timezone.now()
    if fresh:
        order.code = next_number(order.date)
        order.save(force_insert=True)
    else:
        order.save(force_update=True)
        order.lines.all().delete()
    for x in lines:
        x.order_id = order.code
    PurchaseOrderItem.objects.bulk_create(lines)
    log(order.code, 'Made' if fresh else 'Changed', order.saved_by, f'Net Total {plain(order.netTotal)}' if fresh else changes(before, picture(order)), data.get('form') if fresh else None)
    return order.code


def orders_json(orders):
    from store.ledger import progress  # the store is built on the PO, so it cannot be read before this file
    came = progress()
    types = dict(Item.objects.values_list('code', 'category__itemType'))
    vendors = {name.lower(): code for code, name in Vendor.objects.values_list('code', 'name')}
    orders = orders.prefetch_related(Prefetch('lines', PurchaseOrderItem.objects.order_by('line')))
    return [{
        'id': o.code, 'date': o.date.isoformat(), 'vendor': vendors.get(o.vendor_id.lower(), ''), 'vendorName': o.vendor_id,
        'delivery': o.delivery.isoformat() if o.delivery else '', 'remarks': o.remarks, 'terms': o.terms, 'status': o.status,
        **{k: plain(getattr(o, k)) for k in ('totalQty', 'subTotal', 'gstAmt', 'freight', 'netTotal')},
        'madeBy': o.made_by, 'approvedBy': o.approved_by, 'approvedOn': stamp(o.approved_on) if o.approved_on else '',
        'vendorStatus': o.vendorStatus, 'vendorNote': o.vendorNote, 'vendorStatusBy': o.vendorStatusBy, 'vendorStatusOn': stamp(o.vendorStatusOn) if o.vendorStatusOn else '',
        'savedBy': o.saved_by, 'savedOn': stamp(o.saved_on),
        'lines': [{'item': x.item_id, 'itemType': types.get(x.item_id) or '', 'delivery': x.due(o).isoformat() if x.due(o) else '',
                   **{k: getattr(x, k) for k in ('itemName', 'colour', 'technicalName', 'category', 'gsm', 'width', 'unit', 'article', 'remarks')},
                   **{k: plain(getattr(x, k)) for k in ('qty', 'rate', 'gst', 'amount', 'dispatched')},
                   **{k: plain(n) for k, n in came[o.code, x.line].items()}} for x in o.lines.all()],
    } for o in orders]


def lists():
    """What the PO form can choose from. Only the details that a PO shows: somebody with the right on the PO may have none
    on the masters."""
    # Only the columns that are shown, because this is read each time somebody looks at the page
    vendors = Vendor.objects.only('code', 'name', 'phone', 'email').filter(type=RAW).order_by('name')
    items = Item.objects.only('code', 'name', 'colour', 'technicalName', 'category', 'subCategory1', 'gsm', 'width', 'unit', 'purchaseUnit', 'gst', 'category__name', 'category__itemType').select_related('category').order_by('name', 'colour_id')
    prices, named, known = {}, {}, units.Units()  # vendor -> item -> the accepted price, and what that is for: KG, MTR or YD. Blank: for the unit of the item
    codes = {v.name.lower(): v.code for v in vendors}
    for name, item, price, unit in VendorPrice.objects.exclude(price=None).values_list('vendor_id', 'item_id', 'price', 'unit'):
        if name.lower() in codes:
            prices.setdefault(codes[name.lower()], {})[item] = plain(price)
            if unit:
                named.setdefault(codes[name.lower()], {})[item] = known.kind(unit)
    return {
        'prices': prices, 'priceUnits': named,
        'vendors': [{'id': v.code, 'name': v.name, 'phone': v.phone if re.fullmatch(r'\d{10}', v.phone) else '', 'email': v.email} for v in vendors],
        'items': [{'id': i.code, 'name': i.name, 'colour': i.colour_id or '', 'technicalName': i.technicalName, 'itemType': i.category.itemType_id or '' if i.category_id else '', 'category': i.category_id, 'subCategory': i.subCategory1, 'gsm': i.gsm,
                   'width': i.width, 'unit': i.unit_id, 'gst': plain(i.gst) if i.gst is not None else '', 'kind': known.of(i), 'purchaseUnit': i.purchaseUnit}
                  for i in items],
        'articles': list(Article.objects.exclude(active='Deactive').order_by('name').values_list('name', flat=True).distinct()),
    }


class OrdersView(Base):
    def get(self, request):
        mine = need(request.user, 'view')
        writes = bool({'add', 'update'} & set(mine))
        answers = 'update' in my_rights(request.user).get(PRICES, [])

        def make():
            orders = orders_json(PurchaseOrder.objects.all())
            orders.sort(key=lambda o: (o['date'], o['id']), reverse=True)
            waiting = VendorPrice.objects.filter(status=WAITS).count() if answers else 0
            return {'orders': orders, 'lists': lists() if writes else None, 'pricesWaiting': waiting}
        return unless_same(request, [*TABLES, Vendor, Item, Category, ItemType, Unit, Article, Receipt, Stock, Check], ('orders', writes, answers), make)

    def post(self, request):
        with ONE, transaction.atomic():
            code = save(request.data, request.user)
            if not request.data.get('id'):
                notices.later('new', request.user.get_username(), code)
        return Response(orders_json(PurchaseOrder.objects.filter(code=code))[0])


class OrderStepView(Base):
    def post(self, request, step):
        from chat import lifecycle  # the chats are built on the PO, so they cannot be read before this file
        if step not in STEPS:
            raise Refused('There is no such step', 404)
        start, end, right = STEPS[step]
        need(request.user, right)
        with ONE, transaction.atomic():
            order = find(request.data)
            if order.status not in start:
                raise Refused(f'{order.code} is {order.status}. This cannot be done now.')
            entry = GateEntry.objects.filter(order=order).exclude(status=CANCELLED).first() if step in ('destroy', 'takeBack') else None
            if entry:
                raise Refused(f'Material of {order.code} came in with the Gate entry {entry.code}. First cancel that in the Store.')
            order.status, order.saved_by, order.saved_on = end, request.user.get_username(), timezone.now()
            if step == 'approve':
                order.approved_by, order.approved_on = order.saved_by, order.saved_on
            if step == 'takeBack':  # the vendor has to answer again
                order.vendorStatus, order.vendorNote, order.vendorStatusBy, order.vendorStatusOn = '', '', '', None
                order.lines.update(dispatched=0)
            order.save(force_update=True)
            log(order.code, WORDS[step], order.saved_by)
            lifecycle.update(order.code, order.saved_by)
            if step in notices.OFFICE:
                notices.later('office', order.saved_by, order.code, step)
        return Response(orders_json(PurchaseOrder.objects.filter(code=order.code))[0])


def day_text(day):
    return f'{day.day} {MONTHS[day.month - 1].title()} {day.year}'


class OrderMailView(Base):
    """Mails the PO copy to the vendor. The screen draws the PDF from the sheet that is also printed. A PO that went out
    this way is Sent."""

    def post(self, request):
        if not {'add', 'update'} & set(my_rights(request.user).get(PAGE, [])):
            need(request.user, 'update')
        order = find(request.data)
        if order.status not in (APPROVED, SENT):
            raise Refused(f'{order.code} is {order.status}. Only an approved PO goes to a vendor.')
        try:
            pdf = base64.b64decode(str(request.data.get('pdf') or ''), validate=True)
        except (binascii.Error, ValueError):
            pdf = b''
        if not pdf.startswith(b'%PDF-'):
            raise Refused('The PO copy did not arrive. Try again.')
        if len(pdf) > BIGGEST_PDF:
            raise Refused('The PO copy is too big for a mail. Send it on WhatsApp.')
        vendor = Vendor.objects.filter(name=order.vendor_id).first()
        if vendor is None or not vendor.email:
            raise Refused(f'{order.vendor_id} has no Gmail in the Vendor master. Fill it there, then try again.')
        days = {x.due(order) for x in order.lines.all()}
        delivery = '' if days == {None} else f'\nDelivery date: {day_text(*days)}\n' if len(days) == 1 else '\nThe delivery date of each item is in the PO.\n'
        # Outside the lock, because Gmail can take some seconds
        send_mail(vendor.email, f'Purchase Order {order.code} from Kalyani', f'''Hello {vendor.name},

Please find attached our Purchase Order {order.code} of {day_text(order.date)}.
{delivery}
Please confirm the order.

Kalyani
''', pdf=(f'PO {re.sub(r"[^A-Za-z0-9_-]", "-", order.code)}.pdf', pdf))
        with ONE, transaction.atomic():
            # Not when somebody changed the PO meanwhile, such as took it back
            PurchaseOrder.objects.filter(code=order.code, status=APPROVED, saved_on=order.saved_on).update(
                status=SENT, saved_by=request.user.get_username(), saved_on=timezone.now())
            log(order.code, 'Mailed to the vendor', request.user.get_username(), vendor.email)
        return Response({'sent': vendor.email})


class OrderDeleteView(Base):
    def post(self, request):
        from chat.views import forget_order
        need(request.user, 'delete')
        with ONE, transaction.atomic():
            order = find(request.data)
            if order.status != WAITING or order.approved_on:
                raise Refused(f'{order.code} was approved or destroyed, so its number must stay. It cannot be deleted.')
            forget_order(order.code)
            log(order.code, 'Deleted', request.user.get_username(), f'{order.vendor_id}, Net Total {plain(order.netTotal)}')
            order.delete()
        return Response({})
