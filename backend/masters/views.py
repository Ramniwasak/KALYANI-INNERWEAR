"""Read and save the masters. Every call needs a login (see REST_FRAMEWORK in settings.py)."""
import re
import threading
from datetime import UTC
from decimal import Decimal, InvalidOperation

from django.contrib.auth.hashers import make_password
from django.db import IntegrityError, connection, models, transaction
from django.utils import timezone
from rest_framework.response import Response

from accounts.views import Base, Refused

from . import articles
from .models import CHOICES, MASTERS, SIZES

#: Goes up when the screens need something new here. LEVEL in frontend/src/api/masters.ts is the one they ask for.
LEVEL = 9
LABELS = {
    'technicalName': 'Technical Name', 'refCode': 'Ref Code', 'hsnCode': 'HSN Code', 'subCategory1': 'Sub Category 1',
    'subCategory2': 'Sub Category 2', 'attributeType': 'Attribute Type', 'itemType': 'Item Type', 'gsm': 'GSM',
    'issuePrice': 'M_Issue_Price', 'gst': 'Gst(%)', 'minStock': 'Min Stock', 'reorderQty': 'Reorder Qty',
    'lifoFifo': 'Lifo/Fifo', 'qcReq': 'QC Req.', 'active': 'Active/Deactive',
    'kind': 'Fabric or material', 'fgCategory': 'Article category', 'packingType': 'Packing Type',
    'mrp': 'MRP', 'wsp': 'WSP', 'boxMrp': 'Box MRP', 'packingQty': 'Packing Qty'}
OWN = ('code', 'articleCode', 'itemCode', 'saved_by', 'saved_on')
#: One save at a time. The server is one process, so this also gives every new row its own number.
ONE = threading.Lock()


def label(field):
    return LABELS.get(field.name, field.name.capitalize())


def fields_of(model):
    return [f for f in model._meta.fields if f.name not in OWN]


def plain(number):
    text = f'{number:f}'
    return text.rstrip('0').rstrip('.') if '.' in text else text


def stamp(moment):
    """One way of writing a time, whatever zone the database gives it in."""
    return moment.astimezone(UTC).isoformat()


class Codes:
    """The screens point to a master by its code, the tables by its name. Read once for each call."""

    def __init__(self):
        self.known = {}

    def pairs(self, model):
        if model not in self.known:
            self.known[model] = list(model.objects.values_list('code', 'name'))
        return self.known[model]

    def names(self, model):
        return dict(self.pairs(model))

    def codes(self, model):
        return {name.lower(): code for code, name in self.pairs(model)}


def to_json(rows, model, codes=None):
    """Rows as the screens keep them: every value is text. A password never leaves the server."""
    codes = codes or Codes()
    fields = [(f, codes.codes(f.related_model) if isinstance(f, models.ForeignKey) else None) for f in fields_of(model)]

    def show(field, back, row):
        value = getattr(row, field.attname)
        if value is None or field.name == 'password':
            return ''
        if back is not None:
            return back.get(value.lower(), value)
        return plain(value) if isinstance(field, models.DecimalField) else str(value)

    return [{'id': r.code, **{f.name: show(f, back, r) for f, back in fields}, 'savedBy': r.saved_by,
             'savedOn': stamp(r.saved_on), **({'itemCode': r.itemCode} if hasattr(r, 'itemCode') else {})} for r in rows]


def once(model):
    """The fields that together must not repeat."""
    if model._meta.constraints:
        return model._meta.constraints[0].fields
    return [f.name for f in fields_of(model) if f.unique]


def read(master, field, value, links):
    """Checks one value that came from a screen. Raises Refused with a text for the person."""
    text = str(value if value is not None else '').strip()
    if not text:
        if field.null:
            return None
        if field.has_default() or field.blank:
            return field.get_default()
        raise Refused(f'{label(field)} is blank')
    if isinstance(field, models.ForeignKey):
        if text not in links[field.name]:
            raise Refused(f'{label(field)} "{text}" is not in its master')
        return links[field.name][text]
    if isinstance(field, models.DecimalField):
        try:
            number = Decimal(text)
            if not number.is_finite() or number < 0:
                raise InvalidOperation
        except InvalidOperation:
            raise Refused(f'{label(field)} must be a number, 0 or more')
        if field.name == 'gst' and number > 100:
            raise Refused(f'{label(field)} cannot be more than 100')
        if number >= 10 ** 10:
            raise Refused(f'{label(field)} is too big')
        places = field.decimal_places
        if number != round(number, places):
            raise Refused(f'{label(field)} can have only {places} digits after the point' if places else f'{label(field)} must be a whole number')
        return round(number, places)
    if field.name == 'size':
        text = re.sub(r'^X{2,5}L$', lambda m: f'{len(m[0]) - 1}XL', text.upper())  # XXL is 2XL
        if not any(text in sizes for sizes in SIZES.values()):
            raise Refused(f'Size {text} is not in the list. Bra: 28 to 52, even numbers. Panty: XS to 5XL')
    if (master, field.name) in CHOICES and text not in CHOICES[master, field.name]:
        raise Refused(f'{label(field)} must be {" or ".join(CHOICES[master, field.name])}')
    if field.name == 'password':
        return make_password(text)
    if len(text) > field.max_length:
        raise Refused(f'{label(field)} is too long: {field.max_length} letters at most')
    return text


def new_codes(master, model, count):
    """The next free numbers: V007 for a vendor, 02 for a cup, 004 for a colour, item-0010 for an item."""
    prefix, digits = {'vendor': ('V', 3), 'cup': ('', articles.DIGITS[MASTERS['cup']]), 'colour': ('', articles.DIGITS[MASTERS['colour']]), 'fgCategory': ('article-category-', 4)}.get(master, (master + '-', 4))
    used = [int(m[1]) for c in model.objects.filter(code__startswith=prefix).values_list('code', flat=True)
            if (m := re.fullmatch(re.escape(prefix) + r'(\d{1,9})', c))]
    start = max(used, default=0)
    return [f'{prefix}{start + i + 1:0{digits}}' for i in range(count)]


def rename_links(model, names):
    """A name that was changed is changed in the rows that point to it. MySQL does it by itself (see make_tables.py)."""
    if connection.vendor != 'sqlite':
        return
    for other in MASTERS.values():
        for f in other._meta.local_fields:
            if isinstance(f, models.ForeignKey) and f.related_model is model:
                for was, now in names:
                    other.objects.filter(**{f.attname: was}).update(**{f.attname: now})


def save_rows(master, rows, user, copied=False):
    """Saves all rows or none. With `copied`, rows keep the codes they had in the browser."""
    model = MASTERS[master]
    now, by, codes = timezone.now(), user.get_username(), Codes()
    if not isinstance(rows, list) or not all(isinstance(r, dict) for r in rows):
        raise Refused('Wrong data')
    fields, keys = fields_of(model), once(model)
    links = {f.name: codes.names(f.related_model) for f in fields if isinstance(f, models.ForeignKey)}
    old = {r.code: r for r in model.objects.all()}
    attname = {f.name: f.attname for f in fields}

    def same(r):
        return tuple(str(getattr(r, attname[k])).lower() for k in keys)

    taken = {same(r): r.code for r in old.values()}
    add, change, renamed, before_all = [], [], [], {}
    for data in rows:
        code = str(data.get('id') or '')
        try:
            row = None if copied else old.get(code)
            if code and not copied and not row:
                raise Refused('This row is not there any more')
            if row and data.get('savedOn') and data['savedOn'] != stamp(row.saved_on):
                raise Refused(f'{row.saved_by} changed this row meanwhile. Open it again')
            if copied and not re.fullmatch(r'[\w .\-/]{1,60}', code):
                raise Refused('Wrong code')
            fresh = row is None
            before = None if fresh else same(row)
            if not fresh:
                before_all[code] = {a: getattr(row, a) for a in attname.values()}
            row = row or model(code=code)
            changed = False
            for f in fields:
                value = data.get(f.name)
                if f.name == 'password' and not fresh and not str(value or '').strip():
                    continue  # left blank: the old password stays
                value = read(master, f, value, links)
                was = getattr(row, f.attname)
                if fresh or was != value:
                    setattr(row, f.attname, value)
                    changed = True
                    if f.name == 'name' and not fresh:
                        renamed.append((was, value))
            mine = same(row)
            if mine != before and mine in taken:
                raise Refused('Already in this master')
        except Refused as error:
            if len(rows) == 1:
                raise
            what = data.get('name') or code or f'Line {rows.index(data) + 1}'
            if master == 'article':  # the same name stands on many lines, so say which colour, cup and size
                what = ', '.join([what, *(links[k][data[k]] for k in ('colour', 'cup') if data.get(k) in links[k]), *([str(data['size'])] if data.get('size') else [])])
            raise Refused(f'{what}: {error.message}. Nothing was saved.')
        if before and before != mine:
            del taken[before]
        taken[mine] = code or 'new'
        if not changed:
            continue
        row.saved_by, row.saved_on = by, now
        (add if fresh else change).append(row)
    if add and not copied:
        for row, code in zip(add, new_codes(master, model, len(add))):
            row.code = code
    if master == 'article':
        for row in articles.settle(add, change, old, before_all, fields, Refused, label):
            row.saved_by, row.saved_on = by, now
            change.append(row)
        articles.give_codes(add + change, old.values(), [(c, b['size']) for c, b in before_all.items()])
    try:
        with transaction.atomic():
            model.objects.bulk_create(add, batch_size=500)
            if change:
                model.objects.bulk_update(change, [f.name for f in fields] + (['articleCode', 'itemCode'] if master == 'article' else []) + ['saved_by', 'saved_on'], batch_size=200)
    except IntegrityError:
        raise Refused('A line%s is already in this master. Nothing was saved.' % (' or a barcode' if master == 'article' else ''))
    rename_links(model, renamed)
    return add + change


def all_masters():
    codes = Codes()
    # Rows in the order of their numbers: i2 stands before i10
    order = lambda r: [int(x) if x.isdigit() else x for x in re.split(r'(\d+)', r.code)]  # noqa: E731
    return {k: to_json(sorted(m.objects.all(), key=order), m, codes) for k, m in MASTERS.items()}


class MastersView(Base):
    def get(self, request):
        return Response({'masters': all_masters(), 'level': LEVEL})


class CopyView(Base):
    """Once, while the database has no masters: takes over what one browser had, with the same codes."""

    def post(self, request):
        given = request.data.get('masters')
        if not isinstance(given, dict):
            raise Refused('Wrong data')
        with ONE, transaction.atomic():
            if any(m.objects.exists() for m in MASTERS.values()):
                raise Refused('The database already has masters. Nothing was copied.', 409)
            for master in MASTERS:
                try:
                    save_rows(master, given.get(master) or [], request.user, copied=True)
                except Refused as error:
                    raise Refused(f'{master}: {error.message}')
        return Response({'masters': all_masters()})


class MasterView(Base):
    def post(self, request, master):
        if master not in MASTERS:
            raise Refused('There is no such master', 404)
        with ONE, transaction.atomic():
            rows = save_rows(master, request.data.get('rows'), request.user)
        return Response({'rows': to_json(rows, MASTERS[master])})
