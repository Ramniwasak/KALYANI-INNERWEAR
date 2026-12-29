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

from .models import CHOICES, MASTERS, SIZES, Article

#: Goes up when the screens need something new here. LEVEL in frontend/src/api/masters.ts is the one they ask for.
LEVEL = 7
#: How the M code of an article looks: the letter, and how many digits at least. A change here is for new codes only.
M_CODE = ('M', 5)
LABELS = {
    'technicalName': 'Technical Name', 'refCode': 'Ref Code', 'hsnCode': 'HSN Code', 'subCategory1': 'Sub Category 1',
    'subCategory2': 'Sub Category 2', 'attributeType': 'Attribute Type', 'itemType': 'Item Type', 'gsm': 'GSM',
    'issuePrice': 'M_Issue_Price', 'gst': 'Gst(%)', 'minStock': 'Min Stock', 'reorderQty': 'Reorder Qty',
    'lifoFifo': 'Lifo/Fifo', 'qcReq': 'QC Req.', 'active': 'Active/Deactive',
    'kind': 'Fabric or material', 'fgCategory': 'Article category',
    'mCode': 'M Code', 'packingType': 'Packing Type'}
OWN = ('code', 'saved_by', 'saved_on')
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
             'savedOn': stamp(r.saved_on)} for r in rows]


def once(model):
    """The fields that together must not repeat."""
    if model._meta.constraints:
        return model._meta.constraints[0].fields
    return [f.name for f in fields_of(model) if f.unique]


def read_sizes(text):
    """'34, 32' -> '32, 34'. All of them bra sizes, or all of them panty sizes."""
    given = [s.upper() for s in re.split(r'[\s,]+', text) if s]
    given = {re.sub(r'^X{2,5}L$', lambda m: f'{len(m[0]) - 1}XL', s) for s in given}  # XXL is 2XL
    for sizes in SIZES.values():
        if given <= set(sizes):
            return ', '.join(s for s in sizes if s in given)
    wrong = sorted(given - {s for sizes in SIZES.values() for s in sizes})
    if wrong:
        raise Refused(f'Size {", ".join(wrong)} is not in the list. Bra: 28 to 52, even numbers. Panty: XS to 5XL')
    raise Refused('Bra sizes and panty sizes cannot be together in one article')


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
        if number != round(number, 4):
            raise Refused(f'{label(field)} can have only 4 digits after the point')
        return round(number, 4)
    if (master, field.name) in CHOICES and text not in CHOICES[master, field.name]:
        raise Refused(f'{label(field)} must be {" or ".join(CHOICES[master, field.name])}')
    if field.name == 'password':
        return make_password(text)
    if field.name == 'sizes':
        return read_sizes(text)
    if field.name == 'mCode':
        text = text.upper()
        if not re.fullmatch(r'M[A-Z0-9\-/]+', text):
            raise Refused('M Code must start with M, then letters or numbers, such as M00001')
    if len(text) > field.max_length:
        raise Refused(f'{label(field)} is too long: {field.max_length} letters at most')
    return text


def next_numbers(used, prefix, digits, count):
    """The numbers after the highest one that is used."""
    start = max((int(m[1]) for c in used if (m := re.fullmatch(re.escape(prefix) + r'(\d{1,9})', c))), default=0)
    return [f'{prefix}{start + i + 1:0{digits}}' for i in range(count)]


def give_m_codes(articles):
    """Gives an M code to the articles that have none."""
    blank = [a for a in articles if not a.mCode]
    used = [*Article.objects.exclude(mCode=None).values_list('mCode', flat=True), *(a.mCode for a in articles if a.mCode)]
    for article, m_code in zip(blank, next_numbers(used, *M_CODE, len(blank))):
        article.mCode = m_code
    return blank


def new_codes(master, model, count):
    """The next free numbers: V007 for a vendor, item-0010 for the others."""
    prefix, digits = {'vendor': ('V', 3), 'fgCategory': ('article-category-', 4)}.get(master, (master + '-', 4))
    return next_numbers(model.objects.filter(code__startswith=prefix).values_list('code', flat=True), prefix, digits, count)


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
    add, change, renamed = [], [], []
    m_codes = {r.mCode: r for r in old.values() if r.mCode} if master == 'article' else {}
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
            row = row or model(code=code)
            changed = False
            for f in fields:
                value = data.get(f.name)
                if f.name == 'password' and not fresh and not str(value or '').strip():
                    continue  # left blank: the old password stays
                if f.name == 'mCode' and not fresh and not str(value or '').strip():
                    continue  # and so does the old M code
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
            if master == 'article' and row.mCode:
                if m_codes.get(row.mCode, row) is not row:
                    raise Refused(f'M Code {row.mCode} is used by another article')
                m_codes[row.mCode] = row
        except Refused as error:
            if len(rows) == 1:
                raise
            what = data.get('name') or code or f'Line {rows.index(data) + 1}'
            if master == 'article':  # the same name stands on many lines, so say which colour and cup
                what = ', '.join([what, *(links[k][data[k]] for k in ('colour', 'cup') if data.get(k) in links[k])])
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
        give_m_codes(add + change)
    try:
        with transaction.atomic():
            model.objects.bulk_create(add, batch_size=500)
            if change:
                model.objects.bulk_update(change, [f.name for f in fields] + ['saved_by', 'saved_on'], batch_size=200)
    except IntegrityError:
        raise Refused('A line is already in this master. Nothing was saved.')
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
