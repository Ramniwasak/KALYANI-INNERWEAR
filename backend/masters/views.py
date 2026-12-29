"""Read and save the masters. Every call needs a login (see REST_FRAMEWORK in settings.py)."""
import re
from datetime import UTC
from decimal import Decimal, InvalidOperation

from django.contrib.auth.hashers import make_password
from django.db import IntegrityError, models, transaction
from django.utils import timezone
from rest_framework.response import Response

from accounts.views import Base, Refused

from .models import CHOICES, MASTERS, READ_ONLY, Counter, History

#: Goes up when the screens need something new here. LEVEL in frontend/src/api/masters.ts is the one they ask for.
LEVEL = 4
LABELS = {
    'technicalName': 'Technical Name', 'refCode': 'Ref Code', 'hsnCode': 'HSN Code', 'subCategory1': 'Sub Category 1',
    'subCategory2': 'Sub Category 2', 'attributeType': 'Attribute Type', 'itemType': 'Item Type', 'gsm': 'GSM',
    'issuePrice': 'M_Issue_Price', 'gst': 'Gst(%)', 'minStock': 'Min Stock', 'reorderQty': 'Reorder Qty',
    'lifoFifo': 'Lifo/Fifo', 'qcReq': 'QC Req.', 'active': 'Active/Deactive',
    'kind': 'Fabric or material', 'perPc': 'Qty for 1 piece', 'perUnit': 'Sent for 1 unit back', 'output': 'Item we get back',
    'input': 'Item we send', 'item_code': 'Item Code', 'msl': 'MSL', 'note': 'Restriction'}
OWN = ('code', 'added_by', 'added_on', 'saved_by', 'saved_on')
MANY = ('colours', 'cups', 'sizes')


def label(field):
    return LABELS.get(field.name, field.name.capitalize())


def fields_of(model):
    return [f for f in model._meta.fields if f.name not in OWN]


def key_of(field):
    """The name of a field in the screens."""
    return 'code' if field.name == 'item_code' else field.name


def plain(number):
    text = f'{number:f}'
    return text.rstrip('0').rstrip('.') if '.' in text else text


def stamp(moment):
    """One way of writing a time, whatever zone the database gives it in."""
    return moment.astimezone(UTC).isoformat()


def show(field, row):
    """A value as the screens keep it: always text. A password never leaves the server."""
    if field.name == 'password':
        return ''
    value = getattr(row, field.attname)
    return '' if value is None else plain(value) if isinstance(field, models.DecimalField) else str(value)


def to_json(rows, model):
    fields = [(key_of(f), f) for f in fields_of(model)]
    out = [{'id': r.code, **{k: show(f, r) for k, f in fields}, 'savedBy': r.saved_by,
            'savedOn': stamp(r.saved_on)} for r in rows]
    if model is MASTERS['article']:
        for name in MANY:
            field = model._meta.get_field(name)
            lists = {}
            links = field.remote_field.through.objects.order_by('pk')
            for article, code in links.values_list('article_id', field.m2m_reverse_field_name() + '_id'):
                lists.setdefault(article, []).append(code)
            for row in out:
                row[name] = ','.join(lists.get(row['id'], []))
    return out


def once(model):
    """The fields that together must not repeat."""
    if model._meta.constraints:
        return model._meta.constraints[0].fields
    return [f.name for f in fields_of(model) if f.unique]


class Names:
    """Codes and names of the masters that rows point to, read once for each save."""

    def __init__(self):
        self.known = {}

    def __call__(self, model):
        if model not in self.known:
            self.known[model] = dict(model.objects.values_list('code', 'name'))
        return self.known[model]


def read(master, field, value, names):
    """Checks one value that came from a screen. Raises Refused with a text for the person."""
    text = str(value if value is not None else '').strip()
    if not text:
        if field.null:
            return None
        if field.has_default() or field.blank:
            return field.get_default()
        raise Refused(f'{label(field)} is blank')
    if isinstance(field, models.ForeignKey):
        if text not in names(field.related_model):
            raise Refused(f'{label(field)} "{text}" is not in its master')
        return text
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
    if len(text) > field.max_length:
        raise Refused(f'{label(field)} is too long: {field.max_length} letters at most')
    return text


def in_words(field, value, names):
    if value in (None, ''):
        return 'blank'
    if isinstance(field, models.ForeignKey):
        return names(field.related_model).get(value, value)
    return plain(value) if isinstance(value, Decimal) else str(value)


def new_codes(master, model, count):
    """The next free numbers: V007 for a vendor, item-0010 for the others."""
    prefix, digits = ('V', 3) if master == 'vendor' else (master + '-', 4)
    counter = Counter.objects.get(pk=master)
    used = [int(m[1]) for c in model.objects.filter(code__startswith=prefix).values_list('code', flat=True)
            if (m := re.fullmatch(re.escape(prefix) + r'(\d{1,9})', c))]
    start = max([counter.last, *used])
    counter.last = start + count
    counter.save()
    return [f'{prefix}{start + i + 1:0{digits}}' for i in range(count)]


def lock(master):
    """Two people who save the same master at once wait for each other."""
    Counter.objects.get_or_create(pk=master)
    Counter.objects.select_for_update().get(pk=master)


def save_rows(master, rows, user, copied=False):
    """Saves all rows or none. With `copied`, rows keep the codes they had in the browser."""
    model = MASTERS[master]
    now, by, names = timezone.now(), user.get_username(), Names()
    lock(master)
    if not isinstance(rows, list) or not all(isinstance(r, dict) for r in rows):
        raise Refused('Wrong data')
    fields, keys = fields_of(model), once(model)
    old = {r.code: r for r in model.objects.all()}
    attname = {f.name: f.attname for f in fields}

    def same(r):
        return tuple(str(getattr(r, attname[k])).lower() for k in keys)

    taken = {same(r): r.code for r in old.values()}
    add, change, log = [], [], []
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
            row = row or model(code=code, added_by=by, added_on=now)
            said = []
            for f in fields:
                value = data.get(key_of(f))
                if f.name == 'password' and not fresh and not str(value or '').strip():
                    continue  # left blank: the old password stays
                value = read(master, f, value, names)
                was = getattr(row, f.attname)
                if fresh or was != value:
                    setattr(row, f.attname, value)
                    if f.name == 'password':
                        said.append('New password')
                    elif not fresh:
                        said.append(f'{label(f)}: {in_words(f, was, names)} → {in_words(f, value, names)}')
            mine = same(row)
            if mine != before and mine in taken:
                raise Refused('Already in this master')
        except Refused as error:
            if len(rows) == 1:
                raise
            what = data.get('name') or code or f'Line {rows.index(data) + 1}'
            raise Refused(f'{what}: {error.message}. Nothing was saved.')
        if before and before != mine:
            del taken[before]
        taken[mine] = code or 'new'
        if not fresh and not said:
            continue
        row.saved_by, row.saved_on = by, now
        (add if fresh else change).append(row)
        log.append((row, 'Copied from the browser' if copied else 'Added' if fresh else ', '.join(said)))
    if add and not copied:
        for row, code in zip(add, new_codes(master, model, len(add))):
            row.code = code
    try:
        with transaction.atomic():
            model.objects.bulk_create(add, batch_size=500)
            if change:
                model.objects.bulk_update(change, [f.name for f in fields] + ['saved_by', 'saved_on'], batch_size=200)
    except IntegrityError:
        raise Refused('A line is already in this master. Nothing was saved.')
    History.objects.bulk_create(
        [History(saved_on=now, saved_by=by, master=master, code=r.code, what=what) for r, what in log], batch_size=500)
    return add + change


def all_masters():
    return {k: to_json(m.objects.order_by('added_on', 'code'), m) for k, m in MASTERS.items()}


def is_empty():
    return not any(m.objects.exists() for m in MASTERS.values())


class MastersView(Base):
    def get(self, request):
        return Response({'masters': all_masters(), 'level': LEVEL})


class CopyView(Base):
    """Once, while the database has no masters: takes over what one browser had, with the same codes."""

    def post(self, request):
        given = request.data.get('masters')
        if not isinstance(given, dict):
            raise Refused('Wrong data')
        with transaction.atomic():
            lock('all')
            if not is_empty():
                raise Refused('The database already has masters. Nothing was copied.', 409)
            for master in MASTERS:
                rows = given.get(master) or []
                try:
                    save_rows(master, rows, request.user, copied=True)
                except Refused as error:
                    raise Refused(f'{master}: {error.message}')
                if master == 'article':
                    self.lists(rows)
        return Response({'masters': all_masters()})

    @staticmethod
    def lists(rows):
        names = Names()
        for name in MANY:
            field = MASTERS['article']._meta.get_field(name)
            through, to = field.remote_field.through, field.m2m_reverse_field_name() + '_id'
            links = [(r['id'], c) for r in rows for c in dict.fromkeys(str(r.get(name) or '').split(',')) if c]
            for _, code in links:
                if code not in names(field.related_model):
                    raise Refused(f'article: {code} is not in its master')
            through.objects.bulk_create([through(**{'article_id': a, to: c}) for a, c in links])


class MasterView(Base):
    def post(self, request, master):
        if master not in MASTERS:
            raise Refused('There is no such master', 404)
        if master in READ_ONLY:
            raise Refused('This master is made in the FG software')
        with transaction.atomic():
            rows = save_rows(master, request.data.get('rows'), request.user)
        return Response({'rows': to_json(rows, MASTERS[master])})


class HistoryView(Base):
    def get(self, request, master, code):
        lines = History.objects.filter(master=master, code=code).order_by('-pk')[:200]
        return Response({'history': [{'at': stamp(h.saved_on), 'by': h.saved_by, 'text': h.what} for h in lines]})
