import random
from collections import Counter
from datetime import timedelta
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.db import IntegrityError, transaction
from django.db.models import Sum
from django.utils import timezone

from accounts.models import UserRight
from masters.models import Bin, Item
from masters.views import save_rows, stamp
from purchase.models import PurchaseOrderItem
from purchase.tests import Orders

from .models import PLACES, Check, GateEntry, History, Issue, IssueItem, Movement, ProductionReturn, Receipt, Stock, SupplierReturn
from .views import LISTS

TODAY = timezone.localdate().isoformat()


class StoreCase(Orders):
    """A PO for 1,000 KG of Power net and 500 PCS of Hook, approved."""

    def setUp(self):
        super().setUp()
        self.po = self.approved()

    def tearDown(self):
        """However a test went: the stock is what the ledger says, and nothing is below 0."""
        for s in Stock.objects.all():
            for place, name in PLACES.items():
                rows = list(Movement.objects.filter(stock=s, place=name).order_by('pk'))
                total = sum((m.came - m.went for m in rows), Decimal(0))
                self.assertEqual(getattr(s, place), total, f'{s.code} {name}')
                self.assertGreaterEqual(total, 0)
                self.assertEqual(rows[-1].balance if rows else 0, total)
        super().tearDown()

    def approved(self, net='1000', hook='500'):
        o = self.make(date=TODAY, lines=[{'item': self.net, 'qty': net, 'rate': '10', 'gst': '5'}, {'item': self.hook, 'qty': hook, 'rate': '2', 'gst': '12'}])
        return self.step(o, 'approve')[1]

    def list(self, page):
        code, answer = self.send(f'store/{page}')
        self.assertEqual(code, 200, answer)
        return answer

    def do(self, step, **data):
        code, answer = self.send(f'store/{step}', data)
        self.assertEqual(code, 200, answer)
        return answer['id']

    def no(self, words, step, **data):
        before = [*Movement.objects.values_list('pk'), *History.objects.values_list('pk')]
        self.refused(words, self.send(f'store/{step}', data))
        self.assertEqual(before, [*Movement.objects.values_list('pk'), *History.objects.values_list('pk')])

    def row(self, page, key, code, name='id'):
        return next(x for x in self.list(page)[key] if x[name] == code)

    def gate(self, net='900', hook='', challan='C-1', **more):
        return self.do('gate/save', **{'order': self.po['id'], 'date': TODAY, 'challanNo': challan, 'lines': [{'line': 1, 'qty': net}, {'line': 2, 'qty': hook}], **more})

    def receive(self, *rolls, line=1, **more):
        total = str(sum(map(Decimal, rolls)))
        entry = self.gate(**({'net': total} if line == 1 else {'net': '', 'hook': total}), challan=f'C-{GateEntry.objects.count() + 1}')
        return self.do('mr/save', entry=entry, date=TODAY, confirm=True, rolls=[{'line': line, 'qty': q} for q in rolls], **more)

    def checks(self, status, code=None):
        return [c for c in self.list('qc')['checks'] if c['status'] == status and code in (None, c['code'])]

    def check(self, *typed, approve=True):
        rows = sorted(self.checks('Pending'), key=lambda c: c['id'])[:len(typed)]
        qc = self.do('qc/check', submit=True, rows=[{'id': c['id'], 'savedOn': c['savedOn'], 'accepted': a, 'rejected': r, 'hold': h, 'reason': 'holes', 'actualGsm': '180', 'actualWidth': '60'} for c, (a, r, h) in zip(rows, typed)])
        if approve:
            self.step_qc('approve', 'Submitted')
        return qc

    def step_qc(self, step, status, **more):
        return self.do(f'qc/{step}', rows=[{'id': c['id'], 'savedOn': c['savedOn']} for c in self.checks(status)], **more)

    def total(self, **only):
        rows = Stock.objects.filter(**only)
        return tuple(str(sum((getattr(s, p) for s in rows), Decimal(0)).normalize().quantize(Decimal(1))) for p in PLACES)

    def cancel(self, page, key, code, name='id', words=None):
        data = {'id': code, 'savedOn': self.row(page, key, code, name)['savedOn'], 'reason': 'wrong'}
        return self.no(words, f'{page}/cancel', **data) if words else self.do(f'{page}/cancel', **data)

    def stock(self):
        return Stock.objects.order_by('code').first().code


class FlowTests(StoreCase):
    def test_roll_ids(self):
        """First letter of the item type, day of the MR, number. ram's example: F2302260001."""
        day = timezone.localdate()
        start = f'{day:%d%m%y}'
        elastic, foam = (save_rows('itemType', [{'name': n}], self.boss)[0].code for n in ('Elastic', 'Foam'))
        cats = [save_rows('category', [{'name': n, 'itemType': t}], self.boss)[0].name for n, t in (('Tape', elastic), ('Cup foam', foam))]
        self.receive('10', '11')
        Item.objects.filter(code=self.hook).update(category=cats[0])
        self.receive('5', line=2)
        Item.objects.filter(code=self.hook).update(category=cats[1])
        self.receive('6', line=2)  # Foam has the letter of Fabric too, so its number goes on
        self.assertEqual(sorted(Stock.objects.values_list('code', flat=True)), [f'E{start}0001', f'F{start}0001', f'F{start}0002', f'F{start}0003'])
        self.assertEqual({r['itemType'] for r in self.list('stock')['rolls']}, {'Fabric', 'Foam'})
        self.receive(*['1'] * 97)
        self.assertEqual([r['id'] for r in self.list('mr')['receipts'][0]['rolls']][-2:], [f'F{start}0099', f'F{start}0100'])
        last = self.send('orders')[1]['orders'][0]['lines']
        self.assertEqual([x['itemType'] for x in last], ['Fabric', 'Foam'])

    def test_the_example_of_ram(self):
        """1,000 ordered, 900 came, 850 good, 30 rejected, 20 on hold."""
        open_po, = self.list('gate')['orders']
        self.assertEqual([(x['name'], x['pending']) for x in open_po['lines']], [('Power net', '1000'), ('Hook', '500')])
        entry = self.gate('900')
        wait = self.row('mr', 'entries', entry)
        self.assertEqual((wait['vendor'], wait['order'], [(x['name'], x['qty']) for x in wait['lines']]), ('Fabrics Ltd', self.po['id'], [('Power net', '900')]))
        mr = self.do('mr/save', entry=entry, date=TODAY, confirm=True, rolls=[{'line': 1, 'qty': '900', 'vendorRoll': 'A7'}])
        self.assertEqual((self.total(), self.row('gate', 'entries', entry)['status'], self.row('mr', 'receipts', mr)['status']), (('900', '0', '0', '0'), 'Received', 'QC pending'))
        self.assertEqual(self.list('gate')['orders'][0]['lines'][0]['pending'], '100')
        self.check(('850', '30', '20'))
        self.assertEqual((self.total(), self.row('mr', 'receipts', mr)['status']), (('0', '850', '20', '30'), 'Partly checked'))
        line = self.send('orders')[1]['orders'][0]['lines'][0]
        self.assertEqual([line[k] for k in ('received', 'accepted', 'rejected', 'hold', 'inQc')], ['900', '850', '30', '20', '0'])

        roll, issue = self.stock(), {'to': 'Cutting', 'date': TODAY, 'article': 'kristen'}
        self.no('only 850 KG is available', 'issue/save', **issue, lines=[{'stock': roll, 'qty': '851'}])
        mi = self.do('issue/save', **issue, lines=[{'stock': roll, 'qty': '200'}])
        self.assertEqual((self.total(), self.row('issue', 'issues', mi)['status'], self.row('issue', 'issues', mi)['article']), (('0', '650', '20', '30'), 'Issued', 'KRISTEN'))
        sent = self.row('issue', 'issues', mi)['lines'][0]['id']
        give = {'issue': mi, 'date': TODAY, 'reason': 'left over'}
        self.no('not scanned', 'return/save', **give, lines=[{'id': sent, 'qty': '50'}])
        self.assertEqual(self.do('scan/scan', code=roll.lower()), roll)
        self.no('scanned already by boss', 'scan/scan', code=roll)
        self.no('No roll has', 'scan/scan', code='X1')
        self.assertEqual(self.row('issue', 'issues', mi)['status'], 'Completed')
        self.no('only 200 KG of it', 'return/save', **give, lines=[{'id': sent, 'qty': '201'}])
        self.do('return/save', **give, lines=[{'id': sent, 'qty': '50'}])
        self.assertEqual(self.total(), ('0', '700', '20', '30'))

        sr = self.do('rejected/save', way='Debit note', date=TODAY, rows=[{'stock': roll, 'qty': '30'}])
        self.assertEqual((self.list('rejected')['waiting'], self.total()), ([], ('0', '700', '20', '30')))
        r = self.row('rejected', 'returns', sr, 'code')
        self.assertEqual((r['amount'], r['status']), ('300', 'Needs approval'))
        self.do('rejected/approve', id=sr, savedOn=r['savedOn'])
        self.check(('20', '0', '0'))
        self.assertEqual((self.total(), self.row('mr', 'receipts', mr)['status'], self.row('gate', 'entries', entry)['status']), (('0', '720', '0', '0'), 'Completed', 'Completed'))
        line = self.send('orders')[1]['orders'][0]['lines'][0]
        self.assertEqual([line[k] for k in ('received', 'accepted', 'rejected', 'hold')], ['900', '870', '30', '0'])
        rows = self.send(f'store/ledger/{TODAY[:7]}')[1]['rows']
        self.assertEqual([(x['place'], x['came'], x['went'], x['balance'], x['what']) for x in reversed(rows)], [
            ('QC pending', '900', '0', '900', 'MR'), ('Available', '850', '0', '850', 'QC approval'), ('Rejected', '30', '0', '30', 'QC approval'), ('On hold', '20', '0', '20', 'QC approval'),
            ('QC pending', '0', '900', '0', 'QC approval'), ('Available', '0', '200', '650', 'Issue to cutting'), ('Available', '50', '0', '700', 'Production return'),
            ('Rejected', '0', '30', '0', 'Debit note'), ('Available', '20', '0', '720', 'QC approval'), ('On hold', '0', '20', '0', 'QC approval')])
        self.assertEqual([h['what'] for h in self.send(f'store/history?id={mi}')[1]['history']], ['Issued', 'Scanned at cutting'])

    def test_rolls_drafts_and_partial_qc(self):
        entry = self.gate('300')
        draft = self.do('mr/save', entry=entry, date=TODAY, rolls=[{'line': 1, 'qty': '100'}, {'line': 1, 'qty': ''}])
        self.assertEqual((Stock.objects.count(), len(self.row('mr', 'receipts', draft)['draft']), self.list('mr')['entries']), (0, 2, []))
        self.no('has the MR', 'gate/save', id=entry, savedOn=self.row('gate', 'entries', entry)['savedOn'], date=TODAY, challanNo='C', lines=[{'line': 1, 'qty': '1'}])
        self.no('has an MR already', 'mr/save', entry=entry, date=TODAY, rolls=[])
        bin_, = save_rows('bin', [{'name': 'B1', 'warehouse': save_rows('warehouse', [{'name': 'Main'}], self.boss)[0].code}], self.boss)
        self.do('mr/save', id=draft, savedOn=self.row('mr', 'receipts', draft)['savedOn'], date=TODAY, confirm=True, rolls=[{'line': 1, 'qty': q, 'bin': bin_.code} for q in ('100', '120.5', '79.5')])
        rolls = self.row('mr', 'receipts', draft)['rolls']
        self.assertEqual([(r['id'], r['qty'], r['binName'], r['warehouse']) for r in rolls], [(f'F{timezone.localdate():%d%m%y}000{n}', q, 'B1', 'Main') for n, q in ((1, '100'), (2, '120.5'), (3, '79.5'))])
        self.check(('100', '0', '0'))
        self.assertEqual((self.row('mr', 'receipts', draft)['status'], self.row('gate', 'entries', entry)['status']), ('Partly checked', 'Received'))
        self.check(('120.5', '0', '0'), ('0', '79.5', '0'))
        self.assertEqual((self.row('mr', 'receipts', draft)['status'], self.total()), ('Completed', ('0', '220', '0', '80')))
        self.refused('used in', self.send('masters/bin/delete', {'rows': [{'id': bin_.code, 'savedOn': stamp(Bin.objects.get().saved_on)}]}))

    def test_no_qc_needed(self):
        Item.objects.filter(code=self.hook).update(qcReq='No')
        mr = self.receive('500', line=2)
        self.assertEqual((self.total(), self.list('qc')['checks'], self.row('mr', 'receipts', mr)['status']), (('0', '500', '0', '0'), [], 'Completed'))
        self.assertEqual(self.send('orders')[1]['orders'][0]['lines'][1]['accepted'], '500')
        mi = self.do('issue/save', to='Vendor', vendor='Tailor', date=TODAY, lines=[{'stock': self.stock(), 'qty': '200'}])
        self.assertEqual(self.row('issue', 'issues', mi)['status'], 'Completed')
        self.cancel('mr', 'receipts', mr, words='given out already')
        # Comes back to be checked
        sent = self.row('return', 'issues', mi)['lines'][0]['id']
        pr = self.do('return/save', issue=mi, date=TODAY, reason='wrong size', check=True, lines=[{'id': sent, 'qty': '200'}])
        self.assertEqual((self.total(), self.row('return', 'returns', pr, 'code')['status']), (('200', '300', '0', '0'), 'QC pending'))
        self.cancel('issue', 'issues', mi, words='First cancel the Production return')
        self.check(('150', '50', '0'))
        self.assertEqual((self.total(), self.row('return', 'returns', pr, 'code')['status']), (('0', '450', '0', '50'), 'Completed'))
        self.assertEqual(self.send('orders')[1]['orders'][0]['lines'][1]['rejected'], '0')  # not a fault of the PO

    def test_new_price(self):
        self.receive('100')
        self.check(('60', '40', '0'))
        rows = [{'stock': self.stock(), 'qty': '40', 'rate': '10'}]
        self.no('less than the PO rate 10', 'rejected/save', way='New price', date=TODAY, rows=rows)
        sr = self.do('rejected/save', way='New price', date=TODAY, rows=[{**rows[0], 'qty': '25', 'rate': '7.5'}])
        self.no('only 15 KG', 'rejected/save', way='Debit note', date=TODAY, rows=[{**rows[0], 'qty': '16'}])
        self.do('rejected/approve', id=sr, savedOn=self.row('rejected', 'returns', sr, 'code')['savedOn'])
        self.assertEqual((self.total(), self.row('rejected', 'returns', sr, 'code')['amount']), (('0', '85', '0', '15'), '187.5'))
        self.cancel('rejected', 'returns', sr, 'code')
        self.assertEqual((self.total(), self.list('rejected')['waiting'][0]['qty']), (('0', '60', '0', '40'), '40'))


class RuleTests(StoreCase):
    def test_partial_receipts_and_too_much(self):
        self.receive('900')
        self.assertEqual(self.list('gate')['orders'][0]['lines'][0]['pending'], '100')
        self.staff_right('/store/gate', can_add=True)
        self.staff_right('/store/mr', can_add=True)
        self.client.force_login(self.staff)
        entry = self.gate('101', challan='C-9')
        self.no('more than the PO still waits for (100)', 'mr/save', entry=entry, date=TODAY, confirm=True, rolls=[{'line': 1, 'qty': '101'}])
        self.client.force_login(self.boss)
        mr = self.do('mr/save', entry=entry, date=TODAY, confirm=True, rolls=[{'line': 1, 'qty': '101'}])
        self.assertIn('More than the PO', [h['what'] for h in self.send(f'store/history?id={mr}')[1]['history']])
        self.assertEqual(self.list('gate')['orders'][0]['lines'][0]['pending'], '0')
        self.receive('500', line=2)
        self.assertEqual(self.list('gate')['orders'], [])

    def test_nothing_is_saved_twice(self):
        entry = self.gate(form='key-1')
        self.no('came in already with ' + entry, 'gate/save', order=self.po['id'], date=TODAY, challanNo='c-1', lines=[{'line': 1, 'qty': '1'}])
        self.no('saved already', 'gate/save', form='key-1', order=self.po['id'], date=TODAY, challanNo='C-2', lines=[{'line': 1, 'qty': '1'}])
        self.do('mr/save', entry=entry, date=TODAY, confirm=True, rolls=[{'line': 1, 'qty': '900'}])
        self.check(('900', '0', '0'), approve=False)
        rows = [{'id': c['id'], 'savedOn': c['savedOn']} for c in self.checks('Submitted')]
        self.do('qc/approve', rows=rows)
        self.refused('meanwhile', self.send('store/qc/approve', {'rows': rows}))
        m = Movement.objects.first()
        m.pk = None
        with self.assertRaises(IntegrityError), transaction.atomic():
            m.save(force_insert=True)

    def test_cancel_goes_backwards(self):
        mr = self.receive('900')
        entry = self.row('mr', 'receipts', mr)['entry']
        self.refused('came in with the Gate entry', self.step(self.po, 'takeBack'))
        self.cancel('gate', 'entries', entry, words='First cancel the MR')
        self.check(('850', '30', '20'))
        self.cancel('mr', 'receipts', mr, words='is approved')
        mi = self.do('issue/save', to='Cutting', date=TODAY, lines=[{'stock': self.stock(), 'qty': '10'}])
        undo = lambda: {'reason': 'typed wrong', 'rows': [{'id': c['id'], 'savedOn': c['savedOn']} for c in self.checks('Approved')]}  # noqa: E731
        self.no('given out already', 'qc/undo', **undo())
        self.no('Write the reason', 'issue/cancel', id=mi, savedOn=self.row('issue', 'issues', mi)['savedOn'])
        self.cancel('issue', 'issues', mi)
        sr = self.do('rejected/save', way='Debit note', date=TODAY, rows=[{'stock': self.stock(), 'qty': '30'}])
        self.no('Supplier return', 'qc/undo', **undo())
        self.cancel('rejected', 'returns', sr, 'code')
        self.do('qc/undo', **undo())
        self.assertEqual((self.total(), len(self.checks('Pending')), self.row('mr', 'receipts', mr)['status']), (('900', '0', '0', '0'), 1, 'QC pending'))
        self.check(('900', '0', '0'))
        self.do('qc/undo', **undo())
        self.cancel('mr', 'receipts', mr)
        self.assertEqual((self.total(), self.checks('Pending'), self.list('stock')['rolls']), (('0', '0', '0', '0'), [], []))
        self.assertEqual(self.list('gate')['orders'][0]['lines'][0]['pending'], '1000')
        self.cancel('gate', 'entries', entry)
        self.assertEqual(self.gate(challan='C-1')[-4:], '0002')  # the challan can be typed again, with a new number
        self.cancel('gate', 'entries', self.list('gate')['entries'][0]['id'])
        self.assertEqual(self.step(self.po, 'takeBack')[0], 200)

    def test_hold_is_checked_before_it_is_undone(self):
        self.receive('100')
        self.check(('0', '0', '100'))
        first = self.checks('Approved')
        self.check(('40', '0', '60'))
        self.no('First undo', 'qc/undo', reason='x', rows=[{'id': c['id'], 'savedOn': c['savedOn']} for c in first])
        second = [c for c in self.checks('Approved') if c['round'] == 2]
        self.do('qc/undo', reason='x', rows=[{'id': c['id'], 'savedOn': c['savedOn']} for c in second])
        self.assertEqual((self.total(), [(c['round'], c['qty'], c['from']) for c in self.checks('Pending')]), (('0', '0', '100', '0'), [(2, '100', 'hold')]))
        self.do('qc/undo', reason='x', rows=[{'id': c['id'], 'savedOn': c['savedOn']} for c in first])
        self.assertEqual((self.total(), [(c['round'], c['from']) for c in self.checks('Pending')]), (('100', '0', '0', '0'), [(1, 'qc')]))

    def test_qc_rules(self):
        self.receive('100', '50')
        rows = lambda *typed: [{'id': c['id'], 'savedOn': c['savedOn'], 'reason': '', 'actualGsm': '180', 'actualWidth': '60', **t} for c, t in zip(sorted(self.checks('Pending'), key=lambda c: c['id']), typed)]  # noqa: E731
        self.no('together are 99', 'qc/check', submit=True, rows=rows({'accepted': '99'}))
        self.no('together are 101', 'qc/check', rows=rows({'accepted': '101'}))
        self.no('write the reason', 'qc/check', submit=True, rows=rows({'accepted': '99', 'rejected': '1'}))
        self.do('qc/check', rows=rows({'accepted': '40'}))  # kept, and finished later
        self.no('Pending already', 'qc/approve', rows=rows({}))
        self.do('qc/check', submit=True, rows=rows({'accepted': '100'}))
        self.step_qc('back', 'Submitted', reason='look again')
        self.assertEqual((len(self.checks('Pending')), self.total()), (2, ('150', '0', '0', '0')))

    def test_wrong_input(self):
        good = {'order': self.po['id'], 'date': TODAY, 'challanNo': 'C', 'lines': [{'line': 1, 'qty': '1'}]}
        later = (timezone.localdate() + timedelta(1)).isoformat()
        waiting = self.make(date=TODAY)['id']
        for words, more in [('Choose the PO', {'order': waiting}), ('in the future', {'date': later}), ('Challan No is blank', {'challanNo': ' '}), ('at least one item', {'lines': [{'line': 1, 'qty': ''}]}), ('Wrong data', {'lines': [{'line': 7, 'qty': '1'}]}),
                            ('must be a number', {'lines': [{'line': 1, 'qty': '-1'}]}), ('Wrong data', {'lines': 'x'}), ('3 digits', {'lines': [{'line': 1, 'qty': '1.2345'}]})]:
            self.no(words, 'gate/save', **{**good, **more})
        entry = self.gate()
        for words, more in [('quantity that you received', {'rolls': []}), ('Wrong data', {'rolls': [{'line': 2, 'qty': '1'}]}), ('before the gate date', {'date': '2026-01-01'}), ('bin is not', {'rolls': [{'line': 1, 'qty': '1', 'bin': 'zz'}]})]:
            self.no(words, 'mr/save', **{'entry': entry, 'date': TODAY, 'confirm': True, 'rolls': [{'line': 1, 'qty': '1'}], **more})
        self.assertEqual(self.list('mr')['receipts'], [])
        self.no('Choose the vendor', 'issue/save', to='Vendor', date=TODAY, lines=[])
        self.no('at least one', 'issue/save', to='Cutting', date=TODAY, lines=[])
        self.no('not in the stock', 'issue/save', to='Cutting', date=TODAY, lines=[{'stock': 'R1', 'qty': '1'}])
        self.assertEqual(self.send('store/gate/fly', {})[0], 404)
        self.assertEqual(self.send('store/ledger/2026-13')[0], 400)

    def staff_right(self, page, **rights):
        UserRight.objects.update_or_create(user='meena', page=page, defaults={'can_view': True, 'saved_by': 'boss', 'saved_on': timezone.now(), **rights})

    def test_rights(self):
        self.receive('900')
        self.check(('900', '0', '0'), approve=False)
        self.client.force_login(self.staff)
        for page in LISTS:
            self.refused('right to view', self.send(f'store/{page}'))
        self.refused('right to view', self.send(f'store/ledger/{TODAY[:7]}'))
        self.refused('right to view', self.send('store/history?id=MR/1'))
        self.staff_right('/store/qc', can_update=True)
        self.refused('right to approve', self.send('store/qc/approve', {'rows': []}))
        self.staff_right('/store/issue')
        self.assertIsNone(self.list('issue')['lists'])
        self.refused('right to add', self.send('store/issue/save', {}))
        self.staff_right('/store/issue', can_add=True)
        self.refused('right to cancel', self.send('store/issue/cancel', {}))
        self.assertNotIn('rate', str(self.list('issue')))  # prices stay on the PO and QC rejected
        self.client.logout()
        for path, body in (('store/stock', None), ('store/gate/save', {}), ('store/history', None)):
            self.assertEqual(self.send(path, body)[0], 403)

    def test_masters_in_use(self):
        Item.objects.filter(code=self.net).update(qcReq='No')
        self.receive('100')
        self.do('issue/save', to='Cutting', date=TODAY, article='KRISTEN', lines=[{'stock': self.stock(), 'qty': '1'}])
        PurchaseOrderItem.objects.update(article='')
        row = self.send('masters')[1]['masters']['article'][0]
        self.refused('used in 1 line of Material issue', self.send('masters/article/delete', {'rows': [row]}))
        self.assertEqual(self.send('masters/article', {'rows': [{**row, 'name': 'KRISTEN 2'}]})[0], 200)
        vendor = next(v for v in self.send('masters')[1]['masters']['vendor'] if v['id'] == self.raw)
        self.assertEqual(self.send('masters/vendor', {'rows': [{**vendor, 'name': 'Fabrics New'}]})[0], 200)
        self.assertEqual((self.list('issue')['issues'][0]['article'], self.list('stock')['rolls'][0]['vendor']), ('KRISTEN 2', 'Fabrics New'))

    def test_bin(self):
        Item.objects.filter(code=self.net).update(qcReq='No')
        self.receive('100')
        a = save_rows('warehouse', [{'name': 'Main'}], self.boss)[0]
        bin_, = save_rows('bin', [{'name': 'B1', 'warehouse': a.code}], self.boss)
        roll = self.list('stock')['rolls'][0]
        self.do('stock/bin', id=roll['id'], savedOn=roll['savedOn'], bin=bin_.code)
        now = self.list('stock')['rolls'][0]
        self.assertEqual((now['binName'], now['warehouse'], now['available']), ('B1', 'Main', '100'))
        self.no('meanwhile', 'stock/bin', id=roll['id'], savedOn=roll['savedOn'], bin='')


class SafeTests(StoreCase):
    """What the full test of the software found (version 43)."""

    def test_nothing_goes_out_before_it_came(self):
        self.receive('100')
        self.check(('90', '10', ''))
        yesterday = (timezone.localdate() - timedelta(days=1)).isoformat()
        self.no('came in with MR/', 'issue/save', to='Cutting', date=yesterday, lines=[{'stock': self.stock(), 'qty': '5'}])
        self.no('came in with MR/', 'rejected/save', way='Debit note', date=yesterday, rows=[{'stock': self.stock(), 'qty': '5'}])
        self.assertEqual(self.total(), ('0', '90', '0', '10'))

    def test_a_number_written_in_another_way_is_no_row(self):
        self.receive('100')
        [c] = self.checks('Pending')
        for other in (f'0{c["id"]}', f' {c["id"]}', str(c['id']).translate({ord('0') + n: 0x660 + n for n in range(10)})):
            self.no('not there any more', 'qc/check', rows=[{'id': other, 'savedOn': c['savedOn'], 'accepted': '100'}])

    def test_history_follows_the_right_of_its_page(self):
        entry = self.gate()
        UserRight.objects.create(user='meena', page='/store/stock', can_view=True, saved_by='boss', saved_on=timezone.now())
        self.client.force_login(self.staff)
        for code in (entry, self.po['id']):
            self.refused('do not have the right', self.send(f'store/history?id={code}'))
            # MySQL takes small and capital letters, and letters with an accent, for the same
            for other in (code.lower(), code.replace('E', 'É').replace('A', 'Á')):
                status, answer = self.send(f'store/history?id={other}')
                self.assertEqual(answer.get('history', []), [], (status, other))

    def test_lists_leave_out_what_was_finished_long_ago(self):
        long_ago = timezone.localdate() - timedelta(days=500)
        self.receive('100')
        self.check(('90', '10', ''))
        issue = self.do('issue/save', to='Vendor', vendor='Tailor', date=TODAY, lines=[{'stock': self.stock(), 'qty': '5'}])
        self.receive('7')
        finished, waits = GateEntry.objects.order_by('code')
        GateEntry.objects.update(date=long_ago)
        Receipt.objects.update(date=long_ago)
        Check.objects.update(saved_on=timezone.now() - timedelta(days=500))
        Issue.objects.update(date=long_ago)
        for page, key, old, still in (('gate', 'entries', finished.code, [waits.code]), ('mr', 'receipts', Receipt.objects.get(entry=finished).code, [Receipt.objects.get(entry=waits).code]), ('issue', 'issues', issue, [])):
            self.assertEqual([x['id'] for x in self.list(page)[key]], still)
            self.assertTrue(self.list(page)['older'])
            self.assertIn(old, [x['id'] for x in self.list(f'{page}?all=1')[key]])
            self.assertFalse(self.list(f'{page}?all=1')['older'])
        self.assertEqual([c['status'] for c in self.list('qc')['checks']], ['Pending'])
        self.assertEqual(len(self.list('qc?all=1')['checks']), 2)

    def test_any_order_of_work_keeps_the_numbers_right(self):
        """300 steps by chance, also wrong ones. Nothing may get lost: what came is in the store, with production, or went back."""
        chance, done = random.Random(43), Counter()
        some = lambda most: str(chance.choice([Decimal(most), Decimal(most), (Decimal(most) / 3).quantize(Decimal('0.001')), Decimal(most) + 1, 0, '-1']))  # noqa: E731

        def work():
            kind = chance.choice(['gate', 'mr', 'mr', 'qc', 'qc', 'approve', 'approve', 'reject', 'reject', 'settle', 'settle', 'issue', 'issue', 'issue', 'scan', 'return', 'return', 'cancel', 'cancel', 'undo'])
            lists = {p: self.list(p) for p in {'approve': ['qc'], 'undo': ['qc'], 'reject': ['rejected'], 'settle': ['rejected'], 'issue': ['stock']}.get(kind, [] if kind in ('scan', 'cancel') else [kind])}
            one = lambda rows: chance.choice(rows) if rows else None  # noqa: E731
            if kind == 'gate':
                return 'gate/save', {'order': self.po['id'], 'date': TODAY, 'challanNo': f'C{chance.randrange(200)}', 'lines': [{'line': 1, 'qty': some(150)}, {'line': 2, 'qty': some(60)}]}
            if kind == 'mr' and (e := one(lists['mr']['entries'])):
                return 'mr/save', {'entry': e['id'], 'date': TODAY, 'confirm': True, 'rolls': [{'line': x['line'], 'qty': some(x['qty'])} for x in e['lines'] for _ in range(2)]}
            if kind in ('qc', 'approve', 'undo') and (c := one([c for c in lists['qc']['checks'] if c['status'] == {'qc': 'Pending', 'approve': 'Submitted', 'undo': 'Approved'}[kind]])):
                row = {'id': c['id'], 'savedOn': c['savedOn']}
                if kind != 'qc':
                    return f'qc/{kind}', {'rows': [row], 'reason': 'chance'}
                q = Decimal(c['qty'])
                bad, hold = (chance.choice([0, 0, (q / 4).quantize(Decimal('0.001'))]) for _ in range(2))
                return 'qc/check', {'submit': True, 'rows': [row | {'accepted': str(q - bad - hold), 'rejected': str(bad), 'hold': str(hold), 'reason': 'chance'}]}
            if kind == 'reject' and (r := one(lists['rejected']['waiting'])):
                return 'rejected/save', {'way': chance.choice(['Debit note', 'New price']), 'date': TODAY, 'rows': [{'stock': r['stock'], 'qty': some(r['qty']), 'rate': '1'}]}
            if kind == 'settle' and (r := one([r for r in lists['rejected']['returns'] if r['status'] == 'Needs approval'])):
                return 'rejected/approve', {'id': r['code'], 'savedOn': r['savedOn']}
            if kind == 'issue' and (r := one([r for r in lists['stock']['rolls'] if r['available'] != '0'])):
                return 'issue/save', {'to': chance.choice(['Cutting', 'Vendor']), 'vendor': self.tailor and 'Tailor', 'date': TODAY, 'lines': [{'stock': r['id'], 'qty': some(r['available'])}]}
            if kind == 'scan' and (x := one(self.list('scan')['lines'])):
                return 'scan/scan', {'code': x['stock']}
            if kind == 'return' and (i := one(lists['return']['issues'])):
                return 'return/save', {'issue': i['id'], 'date': TODAY, 'reason': 'chance', 'check': chance.random() < .5, 'lines': [{'id': x['id'], 'qty': some(x['qty'])} for x in i['lines']]}
            if kind == 'cancel':
                page, key, name = chance.choice([('gate', 'entries', 'id'), ('mr', 'receipts', 'id'), ('rejected', 'returns', 'code'), ('issue', 'issues', 'id'), ('return', 'returns', 'code')])
                if x := one(self.list(page)[key]):
                    return f'{page}/cancel', {'id': x[name], 'savedOn': x['savedOn'], 'reason': 'chance'}
            return None

        for n in range(300):
            todo = work()
            if todo is None:
                continue
            code, answer = self.send(f'store/{todo[0]}', todo[1])
            self.assertIn(code, (200, 400), (todo, answer))
            done[todo[0], code] += 1
            if n % 25:
                continue
            total = lambda rows, field: rows.aggregate(n=Sum(field))['n'] or Decimal(0)  # noqa: E731
            for s in Stock.objects.exclude(receipt__status='Cancelled'):
                out = total(IssueItem.objects.filter(stock=s).exclude(issue__status='Cancelled'), 'qty') - total(ProductionReturn.objects.filter(stock=s).exclude(status='Cancelled'), 'qty')
                back = total(SupplierReturn.objects.filter(stock=s, status='Approved', way='Debit note'), 'qty')
                self.assertEqual(s.received, s.qc + s.available + s.hold + s.rejected + out + back, s.code)
            for line in next(o for o in self.send('orders')[1]['orders'] if o['id'] == self.po['id'])['lines']:
                self.assertEqual(Decimal(line['received']), sum(Decimal(line[k]) for k in ('accepted', 'rejected', 'hold', 'inQc')), line)
        worked = {step for step, code in done if code == 200}
        self.assertGreaterEqual(len(worked), 11, done)  # so that the test does not pass because nothing happened
