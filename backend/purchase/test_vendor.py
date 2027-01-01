import json

from django.test import Client

from accounts.vendors import kept_login, people
from masters.models import Vendor

from .models import PurchaseOrder
from .tests import Orders


class VendorOrders(Orders):
    """The office is self.client, as in the tests of the PO, and the vendor is self.vendor."""

    def setUp(self):
        super().setUp()
        self.vendor = self.enter(self.raw)

    def enter(self, code, key='vendor'):
        """A browser where this vendor is logged in. The login itself is tested in accounts/test_vendor.py."""
        client = Client()
        session = client.session
        vendor = Vendor.objects.get(code=code)
        session['vendor'] = kept_login(vendor, people(vendor)[key])
        session.save()
        client.cookies['sessionid'] = session.session_key
        return client


class VendorOrderTests(VendorOrders):
    def ask(self, step='', body=None, client=None):
        path = '/api/vendor/orders' + (f'/{step}' if step else '')
        client = client or self.vendor
        r = client.post(path, body, content_type='application/json') if step else client.get(path)
        return r.status_code, r.json()

    def sent(self, **more):
        o = self.step(self.make(**more), 'approve')[1]
        return self.step(o, 'send')[1]

    def do(self, step, o, **more):
        return self.ask(step, {'id': o['id'], 'savedOn': o['savedOn'], **more})

    def go(self, o, *steps):
        for step in steps:
            code, o = self.do(step, o)
            self.assertEqual(code, 200, o)
        return o

    def test_a_vendor_sees_only_own_approved_orders(self):
        self.assertEqual(self.ask(), (200, {'orders': []}))
        o = self.make()
        self.assertEqual(self.ask()[1]['orders'], [])
        o = self.step(o, 'approve')[1]
        shown = self.ask()[1]['orders']
        self.assertEqual([x['id'] for x in shown], [o['id']])
        self.assertEqual([shown[0]['netTotal'], shown[0]['lines'][0]['rate']], [o['netTotal'], '245.75'])  # as on the PO copy
        text = json.dumps(shown).lower()
        for word in ('kristen', 'boss'):
            self.assertNotIn(word, text)
        other = self.enter(self.tailor)
        self.assertEqual(self.ask(client=other)[1]['orders'], [])
        self.assertEqual(self.ask('accept', {'id': o['id'], 'savedOn': o['savedOn']}, other)[0], 400)
        self.assertEqual((self.ask(client=Client())[0], self.ask(client=self.client)[0]), (403, 403))
        self.assertEqual(self.vendor.get('/api/orders').status_code, 403)

    def test_status_and_dispatch_in_parts(self):
        o = self.go(self.sent(), 'accept')
        self.refused('done already', self.do('accept', o))
        self.refused('done already', self.do('dispatch', o))
        o = self.go(o, 'process')
        lines = lambda a, b: [{'line': x['line'], 'dispatched': x['dispatched'], 'qty': q} for x, q in zip(o['lines'], (a, b))]  # noqa: E731
        self.refused('only 120.5 KG', self.do('dispatch', o, lines=lines('121', '')))
        self.refused('Type the quantity', self.do('dispatch', o, lines=lines('', '0')))
        self.refused('0 or more', self.do('dispatch', o, lines=lines('-1', '')))
        part = lines('100.25', '')
        code, o = self.do('dispatch', o, lines=part)
        self.assertEqual((code, o['vendorStatus'], o['lines'][0]['dispatched']), (200, 'Process', '100.25'))
        self.refused('changed meanwhile', self.do('dispatch', o, lines=part))  # the same press again
        o = self.go(o, 'done')
        asha = self.enter(self.raw, 'c1')  # a coordinator works on the same orders
        o = self.ask('dispatch', {'id': o['id'], 'savedOn': o['savedOn'], 'lines': lines('20.25', '333')}, asha)[1]
        self.assertEqual((o['vendorStatusBy'], self.send('orders')[1]['orders'][0]['vendorStatusBy']), ('Asha', 'Asha'))
        self.assertEqual(o['vendorStatus'], 'Dispatch')
        [seen] = self.send('orders')[1]['orders']
        self.assertEqual((seen['vendorStatus'], [x['dispatched'] for x in seen['lines']], seen['savedBy']), ('Dispatch', ['120.5', '333'], 'boss'))

    def test_an_answer_before_the_mail_stays(self):
        o = self.step(self.make(), 'approve')[1]
        self.go(o, 'accept')
        sent = self.step(o, 'send')[1]
        self.assertEqual((sent['status'], sent['vendorStatus']), ('Sent', 'Accept'))

    def test_reject_and_take_back(self):
        o = self.sent()
        self.refused('Write why', self.do('reject', o))
        self.assertEqual(self.do('reject', o, note='No yarn')[1]['vendorStatus'], 'Reject')
        self.refused('done already', self.do('accept', o))
        [seen] = self.send('orders')[1]['orders']
        self.assertEqual((seen['vendorStatus'], seen['vendorNote']), ('Reject', 'No yarn'))
        back = self.step(seen, 'takeBack')[1]
        self.assertEqual((back['vendorStatus'], back['vendorNote'], self.ask()[1]['orders']), ('', '', []))
        self.refused('changed this order meanwhile', self.do('accept', o))
        again = self.step(self.step(back, 'approve')[1], 'send')[1]
        self.refused('changed this order meanwhile', self.do('accept', o))  # the vendor still looks at the first one
        self.go(again, 'accept')
        self.assertEqual(PurchaseOrder.objects.get().vendorStatus, 'Accept')

    def test_no_reject_after_the_material_came(self):
        o = self.sent()
        entry = {'order': o['id'], 'date': o['date'], 'challanNo': '1', 'lines': [{'line': 1, 'qty': '5'}]}
        self.assertEqual(self.send('store/gate/save', entry)[0], 200)
        self.refused('came to Kalyani already', self.do('reject', o, note='No yarn'))
        self.assertEqual(self.go(o, 'accept', 'process')['vendorStatus'], 'Process')

    def test_the_answers_are_in_the_history(self):
        o = self.go(self.sent(), 'accept', 'process')
        self.do('dispatch', o, lines=[{'line': 1, 'dispatched': '0', 'qty': '20'}])
        history = self.send(f'store/history?id={o["id"]}')[1]['history']
        self.assertEqual([h['what'] for h in history[-3:]], ['Vendor: Accept', 'Vendor: Process', 'Vendor: Dispatch'])
        self.assertEqual((history[-1]['note'], history[-1]['by']), ('Power net 20 KG', 'Fabrics Ltd (Fabrics Ltd)'))

    def test_csrf_is_needed(self):
        strict = Client(enforce_csrf_checks=True)
        strict.cookies['sessionid'] = self.vendor.cookies['sessionid'].value
        self.assertEqual(strict.post('/api/vendor/orders/accept', {}, content_type='application/json').status_code, 403)
