"""Fabric in KG, MTR and YD, from the PO to the return."""
from decimal import Decimal

from masters import units
from masters.models import Item, ItemType, Unit
from masters.views import save_rows, to_json

from .models import Check, IssueItem, Movement, Stock
from .tests import TODAY, StoreCase

CUT = {'to': 'Cutting', 'date': TODAY}
OUT = {'to': 'Vendor', 'vendor': 'Tailor', 'date': TODAY}


class UnitFlowTests(StoreCase):
    def setUp(self):
        super().setUp()
        self.fabric(gsm='200', width='60')

    def fabric(self, **change):
        item = to_json([Item.objects.get(pk=self.net)], Item)[0]
        return save_rows('item', [item | change], self.boss)[0]

    def buy(self, unit, qty='1000', rate='10'):
        o = self.make(date=TODAY, lines=[{'item': self.net, 'qty': qty, 'rate': rate, 'gst': '5', 'unit': unit}])
        self.po = self.step(o, 'approve')[1]
        return self.po

    def came(self, *qty):
        n = len(self.list('gate')['entries']) + 1
        entry = self.do('gate/save', order=self.po['id'], date=TODAY, challanNo=f'U-{n}', lines=[{'line': 1, 'qty': str(sum(map(Decimal, qty)))}])
        return self.do('mr/save', entry=entry, date=TODAY, confirm=True, rolls=[{'line': 1, 'qty': q} for q in qty])

    def measure(self, *rolls, approve=True):
        """(accepted, rejected, hold, GSM, width) of each roll."""
        rows = sorted(self.checks('Pending'), key=lambda c: c['id'])
        self.do('qc/check', submit=True, rows=[{'id': c['id'], 'savedOn': c['savedOn'], 'accepted': a, 'rejected': r, 'hold': h, 'reason': 'holes', 'actualGsm': g, 'actualWidth': w} for c, (a, r, h, g, w) in zip(rows, rolls)])
        if approve:
            self.step_qc('approve', 'Submitted')

    def rolls(self):
        return [[str(n.normalize() if n else 0) for n in (s.qc, s.available, s.hold, s.rejected)] for s in Stock.objects.order_by('code')]

    def line(self):
        return next(o for o in self.send('orders')[1]['orders'] if o['id'] == self.po['id'])['lines'][0]

    def test_kg_roll_in_metres(self):
        """100 KG, GSM 210 and 58 inches: 50 MTR go out, the rest goes out in yards, and nothing stays."""
        self.receive('100')
        self.measure(('100', '', '', '210', '58'))
        roll = self.list('stock')['rolls'][0]
        self.assertEqual([roll[k] for k in ('available', 'unit', 'kind', 'gsm', 'width', 'measuredBy', 'originalQty', 'originalUnit')], ['100', 'KG', 'KG', '210', '58', 'QC', '100', 'KG'])
        mi = self.do('issue/save', **CUT, lines=[{'stock': roll['id'], 'qty': '50', 'unit': 'MTR'}])
        self.assertEqual(self.rolls(), [['0', '84.531', '0', '0']])
        line = self.row('issue', 'issues', mi)['lines'][0]
        self.assertEqual([line[k] for k in ('qty', 'unit', 'stockQty', 'left', 'stockLeft')], ['50', 'MTR', '15.469', '50', '15.469'])
        self.no('only 298.813 YD is available', 'issue/save', **CUT, lines=[{'stock': roll['id'], 'qty': '298.9', 'unit': 'YD'}])
        self.do('issue/save', **OUT, lines=[{'stock': roll['id'], 'qty': '298.813', 'unit': 'YD'}])
        self.assertEqual(self.rolls(), [['0', '0', '0', '0']])
        moved = self.send(f'store/roll?id={roll["id"]}')[1]['rows'][-1]
        self.assertEqual([moved[k] for k in ('went', 'entered', 'enteredUnit', 'gsm', 'width', 'balance')], ['84.531', '298.813', 'YD', '210', '58', '0'])
        # All 50 MTR come back, though 15.469 KG is 50.002 MTR
        self.do('scan/scan', code=roll['id'])
        sent = line['id']
        give = {'issue': mi, 'date': TODAY, 'reason': 'left over'}
        self.no('only 50 MTR of it is with production', 'return/save', **give, lines=[{'id': sent, 'qty': '50.001', 'unit': 'MTR'}])
        pr = self.do('return/save', **give, lines=[{'id': sent, 'qty': '50', 'unit': 'MTR'}])
        self.assertEqual(self.rolls(), [['0', '15.469', '0', '0']])
        self.cancel('return', 'returns', pr, 'code')
        self.do('return/save', **give, lines=[{'id': sent, 'qty': '10', 'unit': 'YD'}])
        self.assertEqual(self.rolls(), [['0', '2.829', '0', '0']])
        left = self.row('return', 'issues', mi)['lines'][0]
        self.do('return/save', **give, lines=[{'id': sent, 'qty': left['stockLeft'], 'unit': 'KG'}])
        self.assertEqual(self.rolls(), [['0', '15.469', '0', '0']])

    def test_every_unit_ends_at_nothing(self):
        self.buy('MTR')
        self.came('300')
        self.measure(('300', '', '', '210', '58'))  # 92.812 KG is 300.001 MTR, but the roll has 300
        self.no('only 300 MTR is available', 'issue/save', **OUT, lines=[{'stock': self.stock(), 'qty': '300.001', 'unit': 'MTR'}])
        self.do('issue/save', **OUT, lines=[{'stock': self.stock(), 'qty': '300', 'unit': 'MTR'}])
        self.assertEqual(self.rolls(), [['0', '0', '0', '0']])
        self.buy('MTR')
        self.came('100')
        self.measure(('90', '10', '', '210', '58'))  # 27.843 KG is 89.998 MTR, and so are 90
        part = Stock.objects.order_by('-code').first().code
        self.no('is available', 'issue/save', **OUT, lines=[{'stock': part, 'qty': '90.01', 'unit': 'MTR'}])
        self.do('issue/save', **OUT, lines=[{'stock': part, 'qty': '90', 'unit': 'MTR'}])
        self.assertEqual(self.rolls()[1][:2], ['0', '0'])
        self.po = self.approved()
        for gsm, width in (('92.5', '44.25'), ('210', '58'), ('333', '71.5')):
            for unit in units.KINDS:
                self.receive('33.333')
                self.measure(('33.333', '', '', gsm, width))
                s = Stock.objects.order_by('-code').first()
                for part in (Decimal('0.01'), Decimal('7.77')):
                    self.do('issue/save', **OUT, lines=[{'stock': s.code, 'qty': str(part), 'unit': unit}])
                s.refresh_from_db()
                rest = units.convert(s.available, 'KG', unit, s.gsm, s.width)
                mi = self.do('issue/save', **OUT, lines=[{'stock': s.code, 'qty': str(rest), 'unit': unit}])
                s.refresh_from_db()
                self.assertEqual(s.available, 0, (gsm, width, unit))
                self.cancel('issue', 'issues', mi)

    def test_bought_in_metres_kept_in_kg(self):
        """The PO counts in MTR all the time. The stock follows the QC of each roll."""
        self.buy('MTR', rate='97.5')
        self.assertEqual(self.po['lines'][0]['unit'], 'MTR')
        self.came('300', '300')
        self.assertEqual(self.rolls(), [['91.44', '0', '0', '0']] * 2)
        self.assertEqual([self.line()[k] for k in ('received', 'inQc')], ['600', '600'])
        self.measure(('300', '', '', '210', '58'), ('200', '60', '40', '195.5', '59.5'))
        self.assertEqual(self.rolls()[0], ['0', '92.812', '0', '0'])
        self.assertEqual(sum(map(Decimal, self.rolls()[1])), units.convert(Decimal(300), 'MTR', 'KG', Decimal('195.5'), Decimal('59.5')))
        self.assertEqual([self.line()[k] for k in ('received', 'accepted', 'rejected', 'hold', 'inQc')], ['600', '500', '60', '40', '0'])
        self.assertEqual(next(o for o in self.list('gate')['orders'] if o['id'] == self.po['id'])['lines'][0]['pending'], '400')
        # The hold is checked again, in the unit of the PO and without a new measurement
        again, = self.checks('Pending')
        self.assertEqual([again[k] for k in ('qty', 'unit', 'toMeasure', 'gsm', 'width')], ['40', 'MTR', False, '195.5', '59.5'])
        self.measure(('40', '', '', '', ''))
        self.assertEqual([self.rolls()[1][k] for k in (0, 2)], ['0', '0'])
        # A debit note is in the unit and at the rate of the PO
        waiting, = self.list('rejected')['waiting']
        self.assertEqual([waiting[k] for k in ('qty', 'unit', 'rate')], ['60', 'MTR', '97.5'])
        self.no('only 60 MTR is rejected', 'rejected/save', way='Debit note', date=TODAY, rows=[{'stock': waiting['stock'], 'qty': '60.001'}])
        part = self.do('rejected/save', way='New price', date=TODAY, rows=[{'stock': waiting['stock'], 'qty': '11.1', 'rate': '50'}])
        self.assertEqual(self.list('rejected')['waiting'][0]['qty'], '48.9')
        self.cancel('rejected', 'returns', part, 'code')
        code = self.do('rejected/save', way='Debit note', date=TODAY, rows=[{'stock': waiting['stock'], 'qty': '60'}])
        note = self.row('rejected', 'returns', code, 'code')
        self.assertEqual([note[k] for k in ('qty', 'unit', 'amount')], ['60', 'MTR', '5850'])
        self.do('rejected/approve', id=code, savedOn=note['savedOn'])
        self.assertEqual(self.rolls()[1][3], '0')
        self.assertEqual([self.line()[k] for k in ('received', 'rejected')], ['600', '60'])

    def test_bought_in_yards_kept_in_metres(self):
        unit = save_rows('unit', [{'name': 'MTRS'}], self.boss)[0]
        self.assertEqual(unit.measures, 'MTR')
        item, = save_rows('item', [{'name': 'Lining', 'category': to_json([Item.objects.get(pk=self.net)], Item)[0]['category'], 'unit': unit.code, 'purchaseUnit': 'YD', 'issueUnit': 'KG', 'gsm': '110', 'width': '58'}], self.boss)
        self.net = item.code
        self.buy('YD')
        self.came('100')
        self.assertEqual(self.rolls(), [['91.44', '0', '0', '0']])
        self.measure(('100', '', '', '120', '57'))
        self.assertEqual(self.rolls(), [['0', '91.44', '0', '0']])  # a yard is always the same length
        code = Stock.objects.get().code
        self.do('issue/save', **OUT, lines=[{'stock': code, 'qty': '5', 'unit': 'KG'}])
        self.assertEqual(self.rolls(), [['0', '62.661', '0', '0']])

    def test_undo_takes_the_measurement_back(self):
        self.buy('YD')
        mr = self.came('500')
        was = self.rolls()
        self.measure(('400', '100', '', '180', '61'))
        self.assertNotEqual(self.rolls(), was)
        self.step_qc('undo', 'Approved', reason='wrong width')
        s = Stock.objects.get()
        self.assertEqual((self.rolls(), s.gsm, s.width, s.measuredBy), (was, 200, 60, 'Item Master'))
        self.measure(('500', '', '', '200', '61'))
        self.assertEqual(Stock.objects.get().available, units.convert(Decimal(500), 'YD', 'KG', Decimal(200), Decimal(61)))
        mi = self.do('issue/save', **OUT, lines=[{'stock': s.code, 'qty': '20', 'unit': 'YD'}])
        self.cancel('mr', 'receipts', mr, words='approved')
        self.cancel('issue', 'issues', mi)
        self.step_qc('undo', 'Approved', reason='wrong')
        self.cancel('mr', 'receipts', mr)
        self.assertEqual((self.rolls(), self.line()['received']), ([['0', '0', '0', '0']], '0'))

    def test_qc_needs_gsm_and_width(self):
        self.receive('100')
        c, = self.checks('Pending')
        typed = {'id': c['id'], 'savedOn': c['savedOn'], 'accepted': '100', 'reason': '', 'actualGsm': '200', 'actualWidth': '60'}
        for change, words in (({'actualGsm': ''}, 'type the actual GSM'), ({'actualWidth': ''}, 'type the actual Width (IN)'), ({'actualGsm': '0'}, 'GSM must be from 1'), ({'actualWidth': '1500'}, 'Width (IN) must be from 1 to 200'),
                              ({'actualGsm': '-5'}, 'GSM'), ({'actualWidth': 'wide'}, 'idth')):
            self.no(words, 'qc/check', submit=True, rows=[typed | change])
        self.do('qc/check', rows=[typed | {'actualWidth': ''}])  # saved for later
        self.assertEqual([self.checks('Pending')[0][k] for k in ('toMeasure', 'actualGsm', 'actualWidth')], [True, '200', ''])

    def test_other_material_has_one_unit(self):
        self.receive('100', line=2)
        c, = self.checks('Pending')
        self.assertEqual((c['toMeasure'], c['kind']), (False, ''))
        self.do('qc/check', submit=True, rows=[{'id': c['id'], 'savedOn': c['savedOn'], 'accepted': '100', 'reason': ''}])
        self.step_qc('approve', 'Submitted')
        self.no('cannot be used', 'issue/save', **OUT, lines=[{'stock': self.stock(), 'qty': '5', 'unit': 'MTR'}])
        self.do('issue/save', **OUT, lines=[{'stock': self.stock(), 'qty': '5', 'unit': 'PCS'}])
        self.refused('cannot be used', self.send('orders', self.order(lines=[{'item': self.hook, 'qty': '5', 'rate': '1', 'gst': '5', 'unit': 'KG'}])))

    def test_item_rules(self):
        for change, words in (({'width': '58/60'}, 'Width (IN) of a fabric'), ({'gsm': '0'}, 'GSM of a fabric'), ({'width': '', 'issueUnit': 'MTR'}, 'GSM and Width (IN)')):
            with self.assertRaisesMessage(Exception, words):
                self.fabric(**change)
        row = self.fabric(purchaseUnit='MTR', issueUnit='YD')
        self.assertEqual((row.purchaseUnit, row.issueUnit, row.unit.name), ('MTR', 'YD', 'KG'))
        listed = next(i for i in self.send('orders')[1]['lists']['items'] if i['id'] == self.net)
        self.assertEqual((listed['kind'], listed['purchaseUnit'], listed['unit']), ('KG', 'MTR', 'KG'))
        kind = ItemType.objects.get(name='Fabric')
        save_rows('itemType', [to_json([kind], ItemType)[0] | {'converts': 'No'}], self.boss)
        listed = next(i for i in self.send('orders')[1]['lists']['items'] if i['id'] == self.net)
        self.assertEqual(listed['kind'], '')

    def test_without_measures_nothing_is_guessed(self):
        self.fabric(gsm='', width='')
        self.refused('GSM', self.send('orders', self.order(lines=[{'item': self.net, 'qty': '5', 'rate': '1', 'gst': '5', 'unit': 'MTR'}])))
        self.receive('100')
        self.measure(('100', '', '', '200', '60'))
        self.do('issue/save', **OUT, lines=[{'stock': self.stock(), 'qty': '328.084', 'unit': 'MTR'}])
        self.assertEqual(self.rolls(), [['0', '0', '0', '0']])

    def test_rows_from_before(self):
        """Version 52 had none of the new columns. They are blank, and everything goes on."""
        self.receive('100', '50')
        self.measure(('100', '', '', '200', '60'), ('50', '', '', '200', '60'))
        mi = self.do('issue/save', **CUT, lines=[{'stock': self.stock(), 'qty': '40'}])
        Stock.objects.update(originalQty=None, originalUnit='', gsm=None, width=None, measuredBy='')
        Movement.objects.update(entered=None, enteredUnit='', gsm=None, width=None)
        Check.objects.update(unit='', stockQty=None, gsm=None, width=None)
        IssueItem.objects.update(entered=None, enteredUnit='')
        Unit.objects.update(measures='')
        ItemType.objects.update(converts='')
        units.fill()
        self.assertEqual((set(Unit.objects.values_list('name', 'measures')), set(ItemType.objects.values_list('converts', flat=True))), ({('KG', 'KG'), ('PCS', 'Other')}, {'Yes'}))
        roll = self.list('stock')['rolls'][0]
        self.assertEqual([roll[k] for k in ('available', 'originalQty', 'originalUnit', 'gsm', 'width', 'measuredBy')], ['60', '100', 'KG', '200', '60', 'Item Master'])
        self.assertEqual(self.line()['received'], '150')
        line = self.row('issue', 'issues', mi)['lines'][0]
        self.assertEqual([line[k] for k in ('qty', 'unit', 'left')], ['40', 'KG', '40'])
        self.list('ledger/' + TODAY[:7])
        self.do('scan/scan', code=roll['id'])
        self.do('return/save', issue=mi, date=TODAY, reason='left over', lines=[{'id': line['id'], 'qty': '10', 'unit': 'MTR'}])
        self.assertEqual(self.rolls()[0], ['0', '63.048', '0', '0'])
        other = Stock.objects.order_by('code').last()
        self.do('issue/save', **OUT, lines=[{'stock': other.code, 'qty': '50'}])
        self.fabric(gsm='300')  # a roll that moved keeps its own GSM
        self.assertEqual(self.list('stock')['rolls'][0]['gsm'], '200')
