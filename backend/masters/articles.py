"""The articles table has one line for each size, so that prices and barcode stand beside the size in Workbench.

    article code   1001              one article in one type
    item code      1001-02-004       the article in one cup and colour (the master code). Without a cup: 1001-00-004
    barcode        10010200432       one size of it. A panty size gives its number: S is 32

02 and 004 are the codes of the cup and the colour in their own masters. All of it is made here and follows a change of
its parts. Only a barcode that a person typed stays as it is. This file also keeps the details that the lines of one
article or one item share the same on all of them.
"""
import re

from django.db import transaction

from .models import SIZES, Article, Colour, Cup

BETWEEN = '-'  # in the item code. The barcode is without it, as ram chose
FIRST = 1001
NO_CUP = '00'
#: How many digits a new cup or colour code has. The codes stand in barcodes, so they are short.
DIGITS = {Cup: 2, Colour: 3}
OF_ARTICLE = ('name', 'type', 'brand', 'fgCategory', 'hsnCode')
OF_SIZE = ('size', 'barcode', 'mrp', 'wsp', 'boxMrp')  # all other fields belong to the item


def article_of(row):
    return row.name.lower(), row.type


def item_of(row):
    return *article_of(row), row.colour_id.lower(), (row.cup_id or '').lower()


def made_barcode(item_code, size):
    if size in SIZES['Panty']:
        size = str(30 + 2 * SIZES['Panty'].index(size))
    return item_code.replace(BETWEEN, '') + size


def give_codes(rows, everything, sizes_before=()):
    """Item code and barcode of the rows. `sizes_before` has the earlier size of lines whose size was changed."""
    sizes_before = dict(sizes_before)
    cups, colours = ({n.lower(): c for n, c in m.objects.values_list('name', 'code')} for m in (Cup, Colour))
    numbers = {article_of(r): r.articleCode for r in everything if r.articleCode}
    last = max([FIRST - 1, *(int(c) for c in numbers.values() if c.isdigit())])
    for row in rows:
        if article_of(row) not in numbers:
            last += 1
            numbers[article_of(row)] = str(last)
        made = row.itemCode and made_barcode(row.itemCode, sizes_before.get(row.code, row.size))
        row.articleCode = numbers[article_of(row)]
        row.itemCode = BETWEEN.join([row.articleCode, cups[row.cup_id.lower()] if row.cup_id else NO_CUP, colours[row.colour_id.lower()]])
        if not row.barcode or row.barcode == made:
            row.barcode = made_barcode(row.itemCode, row.size)


def settle(add, change, old, before, fields, refuse, label):
    """Makes the lines of every article and item agree. Gives the other lines that change with them.

    `before` has the details of each changed line as they were: code -> {attname: value}.
    """
    shared = [f for f in fields if f.name not in OF_SIZE]
    lines = {}
    for r in old.values():
        lines.setdefault(r.articleCode, []).append(r)
        lines.setdefault(r.itemCode, []).append(r)
    more, given, changed = {}, {}, {r.code for r in change}
    for row in change:
        for f in shared:
            value = getattr(row, f.attname)
            if value == before[row.code][f.attname]:
                continue
            where = row.articleCode if f.name in OF_ARTICLE else row.itemCode
            if given.setdefault((where, f.attname), value) != value:
                raise refuse(f'{row.name}: {label(f)} is not the same on all lines of {where}. Nothing was saved.')
    for (where, attname), value in given.items():
        for line in lines[where]:
            if getattr(line, attname) != value:
                setattr(line, attname, value)
                if line.code not in changed:
                    more[line.code] = line
    articles, items = {}, {}
    for r in old.values():
        for known, key, code in ((articles, article_of(r), 'articleCode'), (items, item_of(r), 'itemCode')):
            if getattr(known.setdefault(key, r), code) != getattr(r, code):
                raise refuse(f'{r.name} is already there in this colour, cup and type, as {getattr(known[key], code)}. Nothing was saved.')
    for row in add:
        article, item = articles.setdefault(article_of(row), row), items.setdefault(item_of(row), row)
        for f in shared:
            like = article if f.name in OF_ARTICLE else item
            mine, theirs = getattr(row, f.attname), getattr(like, f.attname)
            if mine in (None, '') or str(mine).lower() == str(theirs).lower():
                setattr(row, f.attname, theirs)  # the same letters too: Nova and NOVA are one article
            elif mine != theirs:
                where = (like.articleCode if like is article else like.itemCode) or 'the other lines'
                raise refuse(f'{row.name}: {label(f)} is not the same as on {where}. Change it there first. Nothing was saved.')
    return list(more.values())


def made_by_version_11(barcode):
    """A running number that version 11 made: 29, ten digits and the check digit of an EAN-13."""
    return bool(re.fullmatch(r'29\d{11}', barcode or '')) and \
        sum(int(d) * (3 if i % 2 else 1) for i, d in enumerate(barcode)) % 10 == 0


def to_fill():
    return Article.objects.filter(articleCode='').exists() or any(
        not c.isdigit() for m in DIGITS for c in m.objects.values_list('code', flat=True))


@transaction.atomic
def fill():
    """The codes of today for everything that was saved before version 12."""
    for model, digits in DIGITS.items():
        codes = list(model.objects.values_list('code', flat=True))
        used = {int(c) for c in codes if c.isdigit()}
        # cup-0002 becomes 02. The few codes in other forms get the next numbers.
        own = {c: int(m[1]) for c in codes if (m := re.fullmatch(model.__name__.lower() + r'-(\d{1,9})', c))}
        for code in sorted((c for c in codes if not c.isdigit()), key=lambda c: (c not in own, c)):
            number = own.get(code)
            if number is None or number in used:
                number = max(used, default=0) + 1
            used.add(number)
            model.objects.filter(code=code).update(code=f'{number:0{digits}}')
    rows = list(Article.objects.order_by('code'))
    for row in rows:
        if not row.articleCode:
            row.itemCode = ''
            if made_by_version_11(row.barcode):
                row.barcode = None
    give_codes(rows, rows)
    Article.objects.bulk_update(rows, ['articleCode', 'itemCode', 'barcode'], batch_size=200)
