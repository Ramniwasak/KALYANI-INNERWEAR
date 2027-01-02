"""The prices of raw material. The vendor types them in the vendor login, the office says yes or no, and a new PO takes the
accepted price (lists in views.py). A PO that is already made keeps its rate.

A vendor sees the items of the item master, without the details that are only for Kalyani, and only the own prices.
"""
from django.db import transaction
from django.utils import timezone
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_protect
from rest_framework.response import Response

from accounts.base import Base, Refused, unless_same
from accounts.rights import my_rights
from accounts.vendors import IsVendor
from chat.live import hub
from masters import units
from masters.models import Item, ItemType, Unit, Vendor
from masters.views import ONE, plain, read, stamp
from server import notices

from .models import PurchaseOrderItem, VendorPrice

PAGE = '/vendor-price'
RAW = 'Raw material'  # the other vendors sell no raw material
WAITS, YES, NO = 'Waiting', 'Accepted', 'Refused'
FIELDS = {f.name: f for f in VendorPrice._meta.fields}
#: Step -> the right it needs
STEPS = {'accept': 'update', 'refuse': 'update', 'delete': 'delete'}


def text(number):
    return '' if number is None else plain(number)


def price_json(p):
    return {'price': text(p.price), 'newPrice': text(p.newPrice), 'status': p.status, 'note': p.note, 'sentBy': p.sentBy, 'sentOn': stamp(p.sentOn)}


NOTHING = {'price': '', 'newPrice': '', 'status': '', 'note': '', 'sentBy': '', 'sentOn': ''}


def price_unit(known, item, p=None):
    """What a price is for. A price that is there keeps its unit, so 320 for 1 KG never becomes 320 for 1 MTR. Without one
    it is the Purchase Unit of the item."""
    there = p is not None and (p.price is not None or p.status == WAITS)
    return known.name(item, p.unit if there else item.purchaseUnit if known.of(item) else '')


def my_prices(vendor):
    """Named one by one, so that a new column of the item master is never shown to vendors by itself."""
    if vendor.type != RAW:
        return []
    prices, known = {p.item_id: p for p in VendorPrice.objects.filter(vendor_id=vendor.name)}, units.Units()
    bought = set(PurchaseOrderItem.objects.filter(order__vendor_id=vendor.name).values_list('item_id', flat=True))
    items = Item.objects.only('code', 'name', 'colour', 'technicalName', 'category', 'subCategory1', 'gsm', 'width', 'unit', 'purchaseUnit', 'category__name', 'category__itemType').select_related('category').order_by('name', 'colour_id')
    return [{'id': i.code, 'name': i.name, 'colour': i.colour_id or '', 'technicalName': i.technicalName, 'category': i.category_id,
             'subCategory': i.subCategory1, 'gsm': i.gsm, 'width': i.width, 'unit': price_unit(known, i, prices.get(i.code)), 'bought': i.code in bought,
             **(price_json(prices[i.code]) if i.code in prices else NOTHING)} for i in items]


def send(vendor, person, given):
    """Saves what the vendor typed, all or nothing. The office answers it later. Gives how many wait now because of this."""
    if vendor.type != RAW:
        raise Refused('Only vendors of raw material send prices here')
    if not isinstance(given, list) or not all(isinstance(x, dict) for x in given):
        raise Refused('Wrong data')
    codes = {str(x.get('item') or '') for x in given}
    if not codes:
        raise Refused('Type a price first')
    if len(codes) != len(given):
        raise Refused('Wrong data')
    items, known = {i.code: i for i in Item.objects.select_related('category').filter(code__in=codes)}, units.Units()
    there = {p.item_id: p for p in VendorPrice.objects.filter(vendor_id=vendor.name, item_id__in=codes)}
    now, add, change, waiting = timezone.now(), [], [], 0
    for x in given:
        item = items.get(str(x.get('item') or ''))
        if item is None:
            raise Refused('An item is not in the list any more. Open the page again.')
        try:
            price = read('price', FIELDS['price'], x.get('price'), {})
            if not price:
                raise Refused('the price must be more than 0')
        except Refused as error:
            raise Refused(f'{item.name}{item.colour_id and ", " + item.colour_id or ""}: {error.message}. Nothing was sent.')
        row = there.get(item.code)
        unit = price_unit(known, item, row)
        if x.get('unit') and x['unit'] != unit:
            raise Refused(f'Kalyani buys {item.name} in {unit} now. Open the page again and type the price for 1 {unit}. Nothing was sent.')
        if row and row.price == price:
            if row.newPrice is None:
                continue
            row.newPrice, row.status, row.note = None, YES, ''  # back to the accepted price, so there is nothing to ask
        elif row and row.newPrice == price and row.status == WAITS:
            continue
        else:
            row = row or VendorPrice(vendor_id=vendor.name, item=item)
            row.newPrice, row.status, row.note, row.unit = price, WAITS, '', '' if unit == item.unit_id else unit
            waiting += 1
        row.sentBy, row.sentOn = person.name, now
        (change if row.pk else add).append(row)
    VendorPrice.objects.bulk_create(add, batch_size=500)
    VendorPrice.objects.bulk_update(change, ['unit', 'newPrice', 'status', 'note', 'sentBy', 'sentOn'], batch_size=200)
    return waiting


@method_decorator(csrf_protect, name='dispatch')
class MyPricesView(Base):
    permission_classes = [IsVendor]

    def get(self, request):
        return Response({'items': my_prices(request.vendor)})

    def post(self, request):
        with ONE, transaction.atomic():
            waiting = send(request.vendor, request.person, request.data.get('prices'))
            if waiting:
                notices.later('prices sent', '', request.vendor.name, waiting)
        return Response({'items': my_prices(request.vendor), 'waiting': waiting})


def need(user, right):
    if right not in my_rights(user).get(PAGE, []):
        raise Refused(f'You do not have the right to {right} in Vendor prices. Ask the admin.')


def all_prices():
    items, known = {i.code: i for i in Item.objects.only('code', 'name', 'colour', 'technicalName', 'category', 'gsm', 'width', 'unit')}, units.Units()
    found = [(p, items[p.item_id]) for p in VendorPrice.objects.order_by('vendor_id') if p.item_id in items]
    found.sort(key=lambda x: (x[0].vendor_id.lower(), x[1].name.lower(), (x[1].colour_id or '').lower()))
    return [{'id': p.pk, 'vendor': p.vendor_id, 'item': i.code, 'name': i.name, 'colour': i.colour_id or '', 'technicalName': i.technicalName,
             'category': i.category_id, 'gsm': i.gsm, 'width': i.width, 'unit': known.name(i, p.unit), **price_json(p), 'answeredBy': p.answeredBy,
             'answeredOn': stamp(p.answeredOn) if p.answeredOn else ''} for p, i in found]


class PricesView(Base):
    def get(self, request):
        need(request.user, 'view')
        return unless_same(request, [VendorPrice, Vendor, Item, ItemType, Unit], 'prices', lambda: {'prices': all_prices()})


class PriceStepView(Base):
    """The answer of the office to one or many prices: all of them, or none."""

    def post(self, request, step):
        if step not in STEPS:
            raise Refused('There is no such step', 404)
        need(request.user, STEPS[step])
        given = request.data.get('rows')
        if not isinstance(given, list) or not given or not all(isinstance(x, dict) and isinstance(x.get('id'), int) for x in given):
            raise Refused('Wrong data')
        seen = {x['id']: x for x in given}
        with ONE, transaction.atomic():
            rows = list(VendorPrice.objects.filter(pk__in=seen))
            if len(rows) != len(seen):
                raise Refused('A price is not there any more. Open the list again.')
            for p in rows:  # nobody says yes to a price that is not the one on the screen
                if seen[p.pk].get('sentOn') != stamp(p.sentOn) or seen[p.pk].get('status') != p.status:
                    raise Refused(f'{p.vendor_id} or somebody here changed a price meanwhile. Look at the list again.')
                if step != 'delete' and p.status != WAITS:
                    raise Refused('This price was answered already')
            if step == 'delete':
                VendorPrice.objects.filter(pk__in=seen).delete()
            else:
                note = read('price', FIELDS['note'], request.data.get('note'), {}) if step == 'refuse' else ''
                for p in rows:
                    if step == 'accept':
                        p.price, p.newPrice, p.status = p.newPrice, None, YES
                    else:
                        p.status, p.note = NO, note
                    p.answeredBy, p.answeredOn = request.user.get_username(), timezone.now()
                VendorPrice.objects.bulk_update(rows, ['price', 'newPrice', 'status', 'note', 'answeredBy', 'answeredOn'], batch_size=200)
                for name in sorted({p.vendor_id for p in rows}):
                    notices.later('prices answered', '', name, step)
            codes = list(Vendor.objects.filter(name__in={p.vendor_id for p in rows}).values_list('code', flat=True))
        for code in codes:
            hub.stale(('vendor/prices',), f'v:{code}:')
        return Response({'prices': all_prices()})
