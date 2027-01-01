import json

from django.test import Client

from accounts.models import UserRight

from .models import PurchaseOrderItem, VendorPrice
from .test_vendor import VendorOrders


class PriceTests(VendorOrders):
    def mine(self, prices=None, client=None):
        client = client or self.vendor
        r = client.get('/api/vendor/prices') if prices is None else client.post(
            '/api/vendor/prices', {'prices': [{'item': i, 'price': p} for i, p in prices.items()]}, content_type='application/json')
        return r.status_code, r.json()

    def item(self, code):
        return next(i for i in self.mine()[1]['items'] if i['id'] == code)

    def answer(self, step, *rows, **more):
        return self.send(f'vendor-prices/{step}', {'rows': [{k: r[k] for k in ('id', 'sentOn', 'status')} for r in rows], **more})

    def office(self):
        return self.send('vendor-prices')[1]['prices']

    def po_prices(self):
        return self.send('orders')[1]['lists']['prices']

    def test_price_waits_then_goes_into_the_po(self):
        self.make()
        self.assertEqual([i['bought'] for i in self.mine()[1]['items']], [True, True])
        code, got = self.mine({self.net: '240.5', self.hook: '0.33'})
        self.assertEqual((code, got['waiting'], self.item(self.net)['status'], self.po_prices()), (200, 2, 'Waiting', {}))
        self.assertEqual(self.send('orders')[1]['pricesWaiting'], 2)
        rows = self.office()
        self.assertEqual([(r['name'], r['newPrice'], r['sentBy']) for r in rows], [('Hook', '0.33', 'Fabrics Ltd'), ('Power net', '240.5', 'Fabrics Ltd')])
        self.assertEqual(self.answer('accept', *rows)[0], 200)
        self.assertEqual(self.po_prices(), {self.raw: {self.net: '240.5', self.hook: '0.33'}})
        # A change waits again, and until then the old price counts
        self.mine({self.net: '250'})
        self.assertEqual((self.po_prices()[self.raw][self.net], self.item(self.net)['newPrice']), ('240.5', '250'))
        row = self.office()[1]
        self.assertEqual(self.answer('refuse', row, note='Too high')[0], 200)
        now = self.item(self.net)
        self.assertEqual([now[k] for k in ('price', 'newPrice', 'status', 'note')], ['240.5', '250', 'Refused', 'Too high'])
        self.assertEqual(self.mine({self.net: '240.5'})[1]['waiting'], 0)  # back to the accepted one
        self.assertEqual([self.item(self.net)[k] for k in ('newPrice', 'status', 'note')], ['', 'Accepted', ''])
        self.assertEqual(str(PurchaseOrderItem.objects.get(line=1).rate), '245.7500')  # the PO of before

    def test_wrong_prices_save_nothing(self):
        for price, words in (('0', 'more than 0'), ('', 'more than 0'), ('-1', '0 or more'), ('abc', 'number'), ('1.23456', '4 digits')):
            self.refused(words, self.mine({self.hook: '1', self.net: price}))
        self.refused('not in the list', self.mine({'nothing': '1'}))
        self.refused('Type a price', self.mine({}))
        self.assertFalse(VendorPrice.objects.exists())

    def test_an_old_screen_cannot_answer(self):
        self.mine({self.net: '10'})
        old = self.office()[0]
        self.mine({self.net: '99'})
        self.refused('changed a price meanwhile', self.answer('accept', old))
        new = self.office()[0]
        self.assertEqual(self.answer('accept', new)[0], 200)
        self.refused('changed a price meanwhile', self.answer('accept', new))
        self.refused('answered already', self.answer('refuse', self.office()[0]))

    def test_who_sees_what(self):
        self.mine({self.net: '240.5'})
        other = self.enter(self.tailor)
        self.assertEqual(self.mine(client=other), (200, {'items': []}))
        self.assertEqual(self.mine({self.net: '1'}, other)[0], 400)
        text = json.dumps(self.mine()[1]).lower()
        for word in ('gst', 'refcode', 'issueprice', 'remarks', 'boss'):
            self.assertNotIn(word, text)
        self.assertEqual((self.mine(client=Client())[0], self.mine(client=self.client)[0], self.vendor.get('/api/vendor-prices').status_code), (403, 403, 403))
        row = self.office()[0]
        self.client.force_login(self.staff)
        self.refused('right to view', self.send('vendor-prices'))
        right = UserRight.objects.create(user='meena', page='/vendor-price', can_view=True, saved_by='boss', saved_on='2026-12-30T00:00:00Z')
        self.assertEqual(self.send('vendor-prices')[0], 200)
        self.refused('right to update', self.answer('accept', row))
        right.can_update = True
        right.save()
        self.refused('right to delete', self.answer('delete', row))
        self.assertEqual(self.answer('accept', row)[0], 200)

    def test_names_follow_and_used_rows_stay(self):
        self.mine({self.net: '240.5'})
        [item] = [r for r in self.send('masters')[1]['masters']['item'] if r['id'] == self.net]
        gone = {'rows': [{'id': item['id'], 'savedOn': item['savedOn']}]}
        self.refused('1 line of Vendor prices (Fabrics Ltd)', self.send('masters/item/delete', gone))
        [vendor] = [r for r in self.send('masters')[1]['masters']['vendor'] if r['id'] == self.raw]
        self.assertEqual(self.send('masters/vendor', {'rows': [vendor | {'name': 'Fabrics New'}]})[0], 200)
        self.assertEqual(self.office()[0]['vendor'], 'Fabrics New')
        self.assertEqual(self.answer('delete', self.office()[0]), (200, {'prices': []}))
        self.assertEqual(self.send('masters/item/delete', gone)[0], 200)

    def test_csrf_is_needed(self):
        strict = Client(enforce_csrf_checks=True)
        strict.cookies['sessionid'] = self.vendor.cookies['sessionid'].value
        self.assertEqual(strict.post('/api/vendor/prices', {}, content_type='application/json').status_code, 403)
