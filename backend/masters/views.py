"""Read, save and delete the masters. Every call needs a login (see REST_FRAMEWORK in settings.py) and the right for
that master (accounts/rights.py). A missing right answers 400, because the screens read 403 as "log in again"."""
import re
import threading
from datetime import UTC
from decimal import Decimal, InvalidOperation

from django.contrib.auth.hashers import make_password
from django.core.exceptions import ValidationError
from django.core.validators import validate_email
from django.db import IntegrityError, connection, models, transaction
from django.utils import timezone
from rest_framework.response import Response

from accounts.base import Base, Refused, mobile, unless_same
from accounts.rights import PAGES, my_rights
from accounts.vendors import has_login, send_password
from accounts.views import IsAdmin
from chat.models import Chat, Document
from purchase.models import DESTROYED, PurchaseOrder, PurchaseOrderItem, VendorPrice
from store.models import PAGE_TABLES, Issue

from . import articles, levels, units, vendor_details, vendor_files
from .models import CHOICES, MASTERS, SIZES

#: Goes up when the screens need something new here. LEVEL in frontend/src/api/masters.ts is the one they ask for.
LEVEL = 25
LABELS = {
    'technicalName': 'Technical Name', 'refCode': 'Ref Code', 'hsnCode': 'HSN Code', 'subCategory1': 'Sub Category',
    'itemType': 'Item Type', 'gsm': 'GSM', 'width': 'Width (IN)', 'purchaseUnit': 'Purchase Unit', 'issueUnit': 'Issue Unit', 'converts': 'Unit conversion', 'measures': 'Measures',
    'gst': 'Gst(%)',
    'lifoFifo': 'Lifo/Fifo', 'qcReq': 'QC Req.', 'active': 'Active/Deactive',
    'fgCategory': 'Article category', 'packingType': 'Packing Type',
    'mrp': 'MRP', 'wsp': 'WSP', 'boxMrp': 'Box MRP', 'packingQty': 'Packing Qty',
    'email': 'Gmail', **vendor_details.LABELS}
OWN = ('code', 'articleCode', 'itemCode', 'password', 'passwordSent', 'c1Password', 'c2Password', 'c3Password', 'ownerPassword', *vendor_files.DOCUMENTS, 'saved_by', 'saved_on')
#: What a list needs apart from the names: under which row of the level above each one stands
ABOVE = {'category': ('itemType',), 'subCategory': ('category',)}
#: One save at a time. The server is one process, so this also gives every new row its own number.
ONE = threading.Lock()


def label(field):
    return LABELS.get(field.name, field.name.capitalize())


def fields_of(model):
    return [f for f in model._meta.fields if f.name not in (*OWN, *getattr(model, 'UNUSED', ()))]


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

    def shown(field):
        """How a value of this field is written. Decided once, not again for each of many thousand rows."""
        if isinstance(field, models.ForeignKey):
            back = codes.codes(field.related_model)
            return lambda name: back.get(name.lower(), name)
        return plain if isinstance(field, models.DecimalField) else str

    fields = [(f.name, f.attname, shown(f)) for f in fields_of(model)]
    return [{'id': r.code, **{name: '' if (value := getattr(r, attname)) is None else show(value) for name, attname, show in fields}, 'savedBy': r.saved_by,
             'savedOn': stamp(r.saved_on), **({'itemCode': r.itemCode} if hasattr(r, 'itemCode') else {}),
             **({'passwordSent': stamp(r.passwordSent) if r.passwordSent else '', 'logins': ','.join(has_login(r)), **{f: getattr(r, f) for f in vendor_files.DOCUMENTS}}
                if hasattr(r, 'passwordSent') else {})} for r in rows]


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
    if isinstance(field, models.DateField):
        return vendor_details.birthday(label(field), text)
    if field.name == 'size':
        text = re.sub(r'^X{2,5}L$', lambda m: f'{len(m[0]) - 1}XL', text.upper())  # XXL is 2XL
        if not any(text in sizes for sizes in SIZES.values()):
            raise Refused(f'Size {text} is not in the list. Bra: 28 to 52, even numbers. Panty: XS to 5XL')
    if (master, field.name) in CHOICES and text not in CHOICES[master, field.name]:
        raise Refused(f'{label(field)} must be {" or ".join(CHOICES[master, field.name])}')
    if field.name == 'phone':
        text = mobile(text)
        if not text:
            raise Refused('Phone must be a mobile number with 10 digits, such as 9876543210')
    if master == 'vendor':
        text = vendor_details.check(field.name, label(field), text)
    if field.name.lower().endswith('email'):
        text = text.lower()
        try:
            validate_email(text)
        except ValidationError:
            raise Refused(f'{label(field)} "{text}" is not a full mail address')
    if len(text) > field.max_length:
        raise Refused(f'{label(field)} is too long: {field.max_length} letters at most')
    return text


def new_codes(master, model, count):
    """The next free numbers: V007 for a vendor, 02 for a cup, 004 for a colour, item-0010 for an item."""
    prefix, digits = {'vendor': ('V', 3), 'cup': ('', articles.DIGITS[MASTERS['cup']]), 'colour': ('', articles.DIGITS[MASTERS['colour']]), 'fgCategory': ('article-category-', 4),
                      'itemType': ('item-type-', 4), 'subCategory': ('sub-category-', 4)}.get(master, (master + '-', 4))
    used = [int(m[1]) for c in model.objects.filter(code__startswith=prefix).values_list('code', flat=True)
            if (m := re.fullmatch(re.escape(prefix) + r'(\d{1,9})', c))]
    start = max(used, default=0)
    return [f'{prefix}{start + i + 1:0{digits}}' for i in range(count)]


def rename_links(model, names):
    """A name that was changed is changed in the rows that point to it. MySQL does it by itself (see make_tables.py)."""
    if model is MASTERS['article']:  # its name stands on many lines, so no database can link to it
        for was, now in names:
            if not model.objects.filter(name=was).exists():
                PurchaseOrderItem.objects.filter(article=was).update(article=now)
                Issue.objects.filter(article=was).update(article=now)
    if connection.vendor != 'sqlite':
        return
    for _, other, f in links_to(model):
        for was, now in names if f.target_field.name == 'name' else ():
            other.objects.filter(**{f.attname: was}).update(**{f.attname: now})


def keep_unit(item, was):
    """A quantity or price that is saved already would silently mean something else: 100 KG would become 100 PCS."""
    line = PurchaseOrderItem.objects.filter(item=item.code).exclude(order__status=DESTROYED).first()
    price = None if line else VendorPrice.objects.filter(item=item.code).first()
    if line or price:
        where = f'the PO {line.order_id}' if line else f'a price of {price.vendor_id}'
        raise Refused(f'Unit cannot be changed from {was} to {item.unit_id}, because {where} has this item in {was}. Make a new item for the other unit')


def keep_measure(unit, was):
    """The stock of an item in MTR would silently become KG."""
    line = PurchaseOrderItem.objects.filter(item__unit=was['name']).first()
    if line:
        raise Refused(f'Measures cannot be changed from {was["measures"]} to {unit.measures}, because the PO {line.order_id} has an item in {was["name"]}')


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
    phones = {mobile(r.phone) or r.phone: r for r in old.values() if r.phone} if master == 'vendor' else {}
    add, change, renamed, before_all, ended = [], [], [], {}, []
    tree = levels.Levels() if master == 'item' else None
    measured = units.Units() if master == 'item' else None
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
                value = read(master, f, value, links)
                was = getattr(row, f.attname)
                if fresh or was != value:
                    setattr(row, f.attname, value)
                    changed = True
                    if f.name == 'name' and not fresh:
                        renamed.append((was, value))
            if master == 'vendor':
                if not copied and not (row.phone and row.email):
                    raise Refused(f'{"Gmail" if row.phone else "Phone"} is blank')
                changed = bool(vendor_details.settle(row, copied)) or changed
                if not fresh:
                    ended += [(row, name) for name in vendor_details.new_people(row, before_all[code])]
                if row.phone and phones.setdefault(row.phone, row) is not row:
                    raise Refused(f'{phones[row.phone].name} has the same mobile number. It is the user name, so each vendor needs an own one')
                if fresh:  # no password opens this login until one is sent
                    row.password = make_password((copied and data.get('password')) or None)
            if master == 'item' and not fresh and row.unit_id != before_all[code]['unit_id']:
                keep_unit(row, before_all[code]['unit_id'])
            if tree:
                changed = tree.settle(row, Refused) or changed
            changed = units.settle(master, row, fresh, before_all.get(code), measured) or changed
            if master == 'unit' and not fresh and row.measures != before_all[code]['measures'] and before_all[code]['measures']:
                keep_measure(row, before_all[code])
            if master == 'category' and not row.itemType_id and not copied:
                raise Refused('Item Type is blank')
            mine = same(row)
            if mine != before and mine in taken:
                raise Refused('Already in this master')
        except Refused as error:
            if len(rows) == 1:
                raise
            what = data.get('name') or code or f'Line {rows.index(data) + 1}'
            if master == 'article':  # the same name stands on many lines, so say which colour, cup and size
                what = ', '.join([what, *(links[k][data[k]] for k in ('colour', 'cup') if data.get(k) in links[k]), *([str(data['size'])] if data.get('size') else [])])
            if master == 'item' and data.get('colour') in links['colour']:
                what += f', {links["colour"][data["colour"]]}'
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
    for row, name in ended:
        setattr(row, name, '')
        model.objects.filter(code=row.code).update(**{name: ''})
    rename_links(model, renamed)
    if master == 'item':
        for row in change:  # a PO follows the new name of an item
            if row.name != before_all[row.code]['name']:
                PurchaseOrderItem.objects.filter(item=row.code).update(itemName=row.name)
    levels.follow(master, change, before_all)
    return add + change


def links_to(model):
    """Page, table and field of everything that points to this master."""
    tables = [(f'/masters/{k}', m) for k, m in MASTERS.items()] + [('/po', PurchaseOrder), ('/po', PurchaseOrderItem), ('/vendor-price', VendorPrice), ('/po', Chat), ('/po', Document)]
    tables += [(page, m) for page, models_ in PAGE_TABLES.items() for m in models_]
    return [(page, m, f) for page, m in tables for f in m._meta.local_fields if isinstance(f, models.ForeignKey) and f.related_model is model]


def refuse_used(names, used, page, shown_by, rights):
    """Stops the delete when `used`, the rows that use these names, is not empty."""
    count = used.count()
    if not count:
        return
    what = f'"{names[0]}"' if len(names) == 1 else 'One of these rows'
    where = f'{count} line{"s" if count > 1 else ""} of {PAGES[page][2]}'
    if page in rights:
        some = sorted(set(used.order_by(shown_by).values_list(shown_by, flat=True)[:50]))
        where += f' ({", ".join(some[:3])}{" and more" if len(some) > 3 else ""})'
    raise Refused(f'{what} cannot be deleted. It is used in {where}. Change it there first.')


def delete_rows(master, rows, rights):
    """Deletes all rows or none. A row that another master uses stays."""
    model = MASTERS[master]
    if not isinstance(rows, list) or not rows or not all(isinstance(r, dict) for r in rows):
        raise Refused('Wrong data')
    asked = {str(r.get('id') or ''): r.get('savedOn') for r in rows}
    found = list(model.objects.filter(code__in=asked))
    if len(found) != len(asked):
        raise Refused('This row is not there any more. Open the list again.')
    for row in found:
        if asked[row.code] != stamp(row.saved_on):
            raise Refused(f'{row.saved_by} changed {row.name} meanwhile. Look at it again before you delete it.')
    names = [r.name for r in found]
    for page, other, field in links_to(model):
        used = [getattr(r, field.target_field.attname) for r in found]
        refuse_used(names, other.objects.filter(**{f'{field.attname}__in': used}), page, getattr(other, 'SHOWN_BY', 'name'), rights)
    if master == 'subCategory':
        for row in found:
            refuse_used([row.name], levels.in_sub_category(row.category_id, row.name), '/masters/item', 'name', rights)
    if master == 'article':
        gone = sorted(set(names) - set(model.objects.exclude(code__in=asked).values_list('name', flat=True)))
        if gone:  # the last lines of an article
            refuse_used(gone, PurchaseOrderItem.objects.filter(article__in=gone), '/po', 'order_id', rights)
            refuse_used(gone, Issue.objects.filter(article__in=gone), '/store/issue', 'code', rights)
    try:
        with transaction.atomic():
            model.objects.filter(code__in=asked).delete()
    except IntegrityError:  # MySQL has the same rule, in case a row was added in Workbench just now
        raise Refused('It cannot be deleted, because another master uses it.')
    return found


def all_masters(rights):
    """Only what the person may view. Of a master that only fills a list on such a page, just the names."""
    codes = Codes()
    # Rows in the order of their numbers: i2 stands before i10
    order = lambda r: [int(x) if x.isdigit() else x for x in re.split(r'(\d+)', r.code)]  # noqa: E731
    seen = {k for k in MASTERS if f'/masters/{k}' in rights}
    needed = {k for k, m in MASTERS.items() if any(page.startswith('/masters/') and page in rights for page, _, _ in links_to(m))}
    if '/masters/item' in rights:
        needed.add('subCategory')  # an item has its name, not a link

    def rows(master, model):
        if master not in seen | needed:
            return []
        found = sorted(model.objects.all(), key=order)
        if master not in seen:
            full = to_json(found, model, codes)
            return [{k: r[k] for k in ('id', 'name', *ABOVE.get(master, ())) if k in r} for r in full]
        full = to_json(found, model, codes)
        if master == 'vendor' and 'update' not in rights['/masters/vendor']:
            full = [{k: v for k, v in r.items() if k not in vendor_details.PRIVATE} for r in full]
        return full
    return {k: rows(k, m) for k, m in MASTERS.items()}


def need(rights, master, right):
    """Stops the call when the person may not do this."""
    if master not in MASTERS:
        raise Refused('There is no such master', 404)
    if right not in rights.get(f'/masters/{master}', []):
        raise Refused(f'You do not have the right to {right} in {PAGES[f'/masters/{master}'][2]}. Ask the admin.')


def one_record(master, rows):
    """Stops a whole list, such as an Excel sheet. Masters are typed one by one (ram, 2027-01-01).

    One save of a screen has one row. Only an item and an article have more: the same name in several colours, cups and sizes."""
    if len(rows) < 2:
        return
    if master in ('item', 'article'):
        given = {str(r.get('name') or '').strip().lower() for r in rows}
        codes = [str(r.get('id') or '') for r in rows]
        # With a new name for an article, its other lines still come with the old one
        if len(given) == 1 or all(codes) and len({n.lower() for n in MASTERS[master].objects.filter(code__in=codes).values_list('name', flat=True)}) == 1:
            return
    raise Refused('A list from Excel cannot be uploaded to the masters. Save one at a time.')


class MastersView(Base):
    def get(self, request):
        rights = my_rights(request.user)
        return unless_same(request, MASTERS.values(), ('masters', rights), lambda: {'masters': all_masters(rights), 'level': LEVEL})


class CopyView(Base):
    """Once, while the database has no masters: takes over what one browser had, with the same codes."""
    permission_classes = [IsAdmin]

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
        return Response({'masters': all_masters(my_rights(request.user))})


class MasterView(Base):
    def post(self, request, master):
        rows, rights = request.data.get('rows'), my_rights(request.user)
        if not isinstance(rows, list) or not all(isinstance(r, dict) for r in rows):
            rows = [{}]  # save_rows says what is wrong, after the check of the right
        for right in sorted({'update' if r.get('id') else 'add' for r in rows}) or ['view']:
            need(rights, master, right)
        one_record(master, rows)
        # The documents come with one vendor: a file, or '' to take it away
        given = {f: request.data[f] for f in vendor_files.DOCUMENTS if request.data.get(f) is not None} if master == 'vendor' and len(rows) == 1 else {}
        files = {f: vendor_files.check(f, data) if data else None for f, data in given.items()}
        with ONE:
            old, new = [], {}
            try:
                with transaction.atomic():
                    saved = save_rows(master, request.data.get('rows'), request.user)
                    if files:
                        row = saved[0] if saved else MASTERS[master].objects.get(code=rows[0]['id'])
                        for field, file in files.items():
                            old.append(getattr(row, field))
                            new[field] = vendor_files.keep(row.code, field, *file) if file else ''
                            setattr(row, field, new[field])
                        row.saved_by, row.saved_on = request.user.get_username(), timezone.now()
                        row.save(update_fields=[*files, 'saved_by', 'saved_on'])
                        saved = [row]
            except BaseException:
                for name in new.values():
                    vendor_files.remove(name)
                raise
            for name in old:
                vendor_files.remove(name)
        if master == 'vendor' and len(rows) == 1 and not rows[0].get('id') and 'share' in request.data:
            # The people of a new vendor get their first passwords at once. The row stays saved when the mail does not go.
            try:
                mail = send_password(saved[0].code, request.data['share'])
            except Refused as error:
                mail = {'problem': error.message}
            return Response({'rows': vendor_rows(saved[0].code), 'mail': mail})
        return Response({'rows': to_json(saved, MASTERS[master])})


def vendor_rows(code):
    return to_json(MASTERS['vendor'].objects.filter(code=code), MASTERS['vendor'])


class VendorPasswordView(Base):
    """A new password for a vendor, for the first time or when it was forgotten. The old one ends. `share` says who gets it."""

    def post(self, request):
        need(my_rights(request.user), 'vendor', 'update')
        code = str(request.data.get('id') or '')
        mail = send_password(code, request.data.get('share'))
        return Response({'rows': vendor_rows(code), 'mail': mail})


class VendorFileView(Base):
    """Gives one document of a vendor, only to somebody who may update the vendors."""

    def get(self, request):
        need(my_rights(request.user), 'vendor', 'update')
        vendor = MASTERS['vendor'].objects.filter(code=request.GET.get('id', '')).first()
        field = request.GET.get('file')
        return Response(vendor_files.read(getattr(vendor, field) if vendor and field in vendor_files.DOCUMENTS else ''), headers={'Cache-Control': 'no-store'})


class DeleteView(Base):
    def post(self, request, master):
        rights = my_rights(request.user)
        need(rights, master, 'delete')
        with ONE:
            with transaction.atomic():
                gone = delete_rows(master, request.data.get('rows'), rights)
            for row in gone:
                for field in vendor_files.DOCUMENTS:
                    vendor_files.remove(getattr(row, field, ''))
        return Response({})
