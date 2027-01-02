from decimal import Decimal

from django.test import SimpleTestCase

from accounts.base import Refused

from .units import KINDS, convert, guess, number, split

# The same lines are in frontend/src/domain/units.test.ts
LINES = [('100', 'KG', 'MTR', '200', '60', '328.084'), ('100', 'KG', 'YD', '200', '60', '358.797'), ('100', 'KG', 'MTR', '210', '58', '323.235'), ('100', 'KG', 'YD', '210', '58', '353.495'),
         ('50', 'MTR', 'KG', '210', '58', '15.469'), ('300', 'MTR', 'YD', '', '', '328.084'), ('300', 'YD', 'MTR', '', '', '274.320'), ('300', 'YD', 'KG', '200', '60', '83.613'),
         ('25.5', 'KG', 'MTR', '92.5', '44.25', '245.274'), ('0.001', 'KG', 'YD', '90', '36', '0.013')]


class UnitTests(SimpleTestCase):
    def test_every_way(self):
        for qty, was, now, gsm, width, answer in LINES:
            self.assertEqual(str(convert(Decimal(qty), was, now, gsm and Decimal(gsm), width and Decimal(width))), answer, (qty, was, now))

    def test_there_and_back(self):
        """Six ways, many fabrics. The way back is off by no more than the rounding of the way there."""
        for gsm in (20, 92.5, 180, 210, 450):
            for width in (30, 44.25, 58, 60, 72):
                given = Decimal(str(gsm)), Decimal(str(width))
                for was in KINDS:
                    for now in KINDS:
                        if was == now:
                            continue
                        qty = Decimal('123.456')
                        step = max(convert(Decimal(1000), now, was, *given) / 1_000_000, Decimal('0.001'))
                        self.assertLessEqual(abs(convert(convert(qty, was, now, *given), now, was, *given) - qty), step, (gsm, width, was, now))

    def test_it_does_not_guess(self):
        for given in ((None, None), (Decimal(200), None), (Decimal(0), Decimal(60))):
            with self.assertRaises(Refused):
                convert(Decimal(1), 'KG', 'MTR', *given)
        self.assertEqual([number(t, 'width') for t in ('60', ' 58.5 ', '58/60', '', '0', '1500', '60 IN')], [Decimal(60), Decimal('58.5'), None, None, None, None, None])
        self.assertEqual([guess(t) for t in ('KGS', 'Mtr.', 'YARDS', 'inch', 'PCS')], ['KG', 'MTR', 'YD', 'IN', ''])

    def test_parts_are_the_whole(self):
        for total in ('100', '0.001', '323.235'):
            parts = split(Decimal(total), [Decimal('33.333'), Decimal(0), Decimal('66.667')])
            self.assertEqual((sum(parts), min(parts) >= 0, parts[1]), (Decimal(total), True, 0))
