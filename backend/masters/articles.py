"""The articles table has one line for each size, so that prices and barcode stand beside the size in Workbench.

All sizes of one article in one colour, cup and type have the same item code (the master code) and the same details.
Only the fields in OF_SIZE differ between them. This file keeps that true at every save.
"""
import re

OF_SIZE = ('size', 'barcode', 'mrp', 'wsp', 'boxMrp')
ITEM = ('name', 'colour_id', 'cup_id', 'type')
#: 20 to 29 at the start of an EAN-13 is free for a company's own use, so it is never the number of another brand.
BARCODE = '29'


def item_of(row):
    return tuple(str(getattr(row, a) or '').lower() for a in ITEM)


def check_digit(twelve):
    return str(-sum(int(d) * (3 if i % 2 else 1) for i, d in enumerate(twelve)) % 10)


def number(rows, everything):
    """Gives an item code and a barcode to the rows that have none."""
    codes = {item_of(r): r.itemCode for r in everything if r.itemCode}
    last = max((int(m[1]) for c in codes.values() if (m := re.fullmatch(r'A(\d{1,9})', c))), default=0)
    bars = [int(m[1]) for r in everything if (m := re.fullmatch(BARCODE + r'(\d{10})\d', r.barcode or ''))]
    bar = max(bars, default=0)
    for row in rows:
        if not row.itemCode:
            if item_of(row) not in codes:
                last += 1
                codes[item_of(row)] = f'A{last:04}'
            row.itemCode = codes[item_of(row)]
        if not row.barcode:
            bar += 1
            twelve = f'{BARCODE}{bar:010}'
            row.barcode = twelve + check_digit(twelve)


def settle(add, change, old, before, fields, refuse, label):
    """Makes the sizes of every item agree. Gives the other lines that change with them.

    `before` has the details of each changed line as they were: code -> {attname: value}.
    """
    shared = [f for f in fields if f.name not in OF_SIZE]
    items = {}
    for r in old.values():
        items.setdefault(r.itemCode, []).append(r)
    more, given, changed = {}, {}, {r.code for r in change}
    for row in change:
        for f in shared:
            value = getattr(row, f.attname)
            if value == before[row.code][f.attname]:
                continue
            if given.setdefault((row.itemCode, f.attname), value) != value:
                raise refuse(f'{row.name}: {label(f)} is not the same on all sizes of {row.itemCode}. Nothing was saved.')
    for (code, attname), value in given.items():
        for line in items[code]:
            if getattr(line, attname) != value:
                setattr(line, attname, value)
                if line.code not in changed:
                    more[line.code] = line
    first = {item_of(r): r for r in old.values()}
    for row in add:
        like = first.setdefault(item_of(row), row)
        for f in shared:
            mine, theirs = getattr(row, f.attname), getattr(like, f.attname)
            if mine == theirs or f.attname in ITEM:
                setattr(row, f.attname, theirs)  # the same letters too: Nova and NOVA are one article
            elif mine in (None, ''):
                setattr(row, f.attname, theirs)
            else:
                where = like.itemCode or 'the other sizes'
                raise refuse(f'{row.name}: {label(f)} is not the same as on {where}. Change it there first. Nothing was saved.')
    one = {}
    for r in old.values():
        if one.setdefault(item_of(r), r.itemCode) != r.itemCode:
            raise refuse(f'{r.name} is already there in this colour, cup and type, as {one[item_of(r)]}. Nothing was saved.')
    return list(more.values())
