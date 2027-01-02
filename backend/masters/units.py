"""KG, MTR, YD and IN: what a unit measures, and one into the other. The screens do the same in frontend/src/domain/units.ts,
and both are tested with the same numbers. A new report with fabric uses this too, never an own formula.

A length of fabric weighs GSM x width x length, so between weight and length GSM and width are needed. They belong to a
roll (the QC measures them, see store/quality.py) and only before that to the item.
"""
import re
from decimal import ROUND_HALF_UP, Decimal

from accounts.base import Refused

from .models import ItemType, Unit

KG, MTR, YD, IN, OTHER = 'KG', 'MTR', 'YD', 'IN', 'Other'
#: What a quantity of fabric can be typed in. An inch is for the width
KINDS = (KG, MTR, YD)
METRES = {MTR: Decimal(1), YD: Decimal('0.9144'), IN: Decimal('0.0254')}
#: Above these it is a typing mistake. Below 1 too
MOST = {'gsm': 2000, 'width': 200}
SPELLINGS = {KG: 'kg kgs kilo kilos kilogram kilograms', MTR: 'm mt mts mtr mtrs meter meters metre metres', YD: 'yd yds yrd yrds yard yards', IN: 'in inch inches'}
GUESS = {word: kind for kind, words in SPELLINGS.items() for word in words.split()}


def guess(name):
    return GUESS.get(name.strip().strip('.').lower(), '')


def convert(qty, was, now, gsm=None, width=None):
    """Rounded once, at the end, to 3 digits. `width` in inches."""
    if was == now:
        return qty
    top, below = Decimal(1), Decimal(1)
    if KG in (was, now):
        if not gsm or not width:
            raise Refused(f'GSM and Width (IN) are needed to turn {was} into {now}. Fill them in the Item Master')
        grams = gsm * width * METRES[IN]  # of one metre
        top, below = (Decimal(1000), grams) if was == KG else (grams, Decimal(1000))
    return (qty * top * METRES.get(was, 1) / (below * METRES.get(now, 1))).quantize(Decimal('0.001'), ROUND_HALF_UP)


def number(text, name):
    """GSM and Width are texts in the item master. An old one such as 58/60 is no number: None."""
    text = str(text or '').strip()
    if not re.fullmatch(r'\d{1,6}(\.\d{1,3})?', text) or not 1 <= Decimal(text) <= MOST[name]:
        return None
    return Decimal(text)


def split(total, parts):
    """Shares a quantity like `parts`. Together it is exactly `total`, however it is rounded."""
    whole, out, done, sum_ = sum(parts), [], Decimal(0), Decimal(0)
    for part in parts:
        sum_ += part
        to = (total * sum_ / whole).quantize(Decimal('0.001'), ROUND_HALF_UP) if whole else done
        out.append(to - done)
        done = to
    return out


class Units:
    """Read once for each call."""

    def __init__(self):
        self.kinds = {name.lower(): kind for name, kind in Unit.objects.values_list('name', 'measures')}
        self.types = {name.lower() for name in ItemType.objects.filter(converts='Yes').values_list('name', flat=True)}

    def kind(self, name):
        """KG, MTR, YD, IN or nothing. A PO keeps the name that a unit had, so a name that is gone is guessed."""
        kind = self.kinds.get(name.lower()) or guess(name)
        return '' if kind == OTHER else kind

    def of(self, item, kind_of_item=None):
        """What the stock of this item is counted in, when it can be shown and typed in KG, MTR and YD. Else nothing."""
        type_ = kind_of_item if kind_of_item is not None else item.category.itemType_id or '' if item.category_id else ''
        kind = self.kind(item.unit_id)
        return kind if kind in KINDS and type_.lower() in self.types else ''

    def name(self, item, wanted):
        """How a unit is written for this item: its own name, or KG, MTR or YD."""
        kind = self.kind(wanted or '')
        return item.unit_id if not kind or not self.kind(item.unit_id) or kind == self.kind(item.unit_id) else kind

    def asked(self, item, wanted):
        """The same for a unit that a person chose."""
        name, kind = self.name(item, wanted), self.kind(wanted or '')
        if kind and kind != self.kind(item.unit_id) and not (self.of(item) and kind in KINDS):
            raise Refused(f'{item.name} is counted in {item.unit_id}. {wanted} cannot be used for it')
        return name

    def change(self, qty, was, now, measures):
        """From one named unit into another. Names that say nothing are the same unit."""
        a, b = self.kind(was), self.kind(now)
        return convert(qty, a, b, *measures) if a and b else qty


def of_item(item):
    """GSM and width of the item master. Both or none."""
    found = number(item.gsm, 'gsm'), number(item.width, 'width')
    return found if all(found) else (None, None)


def settle(master, row, fresh, was, units):
    """Before a save of an item, a unit or an item type. True when it changed the row."""
    if master == 'unit' and not row.measures:
        row.measures = guess(row.name) or OTHER
        return True
    if master == 'itemType' and not row.converts:
        row.converts = 'Yes' if 'fabric' in row.name.lower() else 'No'
        return True
    if master != 'item':
        return False
    kind, before = units.of(row, row.itemType_id or ''), (row.purchaseUnit, row.issueUnit)
    if not kind:
        row.purchaseUnit = row.issueUnit = ''
        return before != ('', '')
    for field, label in (('gsm', 'GSM'), ('width', 'Width (IN)')):
        text = getattr(row, field)
        if text and (fresh or text != was[field]) and number(text, field) is None:
            raise Refused(f'{label} of a fabric must be one number from 1 to {MOST[field]}, such as {"200" if field == "gsm" else "60"}')
    if of_item(row) == (None, None) and any(u and (u == KG) != (kind == KG) for u in before):
        raise Refused('Fill GSM and Width (IN) too. They are needed between KG and length')
    return False


def fill():
    """For rows from before version 53. It only fills what is blank."""
    for model, field, value in ((Unit, 'measures', lambda n: guess(n) or OTHER), (ItemType, 'converts', lambda n: 'Yes' if 'fabric' in n.lower() else 'No')):
        for row in model.objects.filter(**{field: ''}):
            model.objects.filter(pk=row.pk).update(**{field: value(row.name)})
