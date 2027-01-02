import base64
import json
import tempfile
from datetime import date
from decimal import Decimal
from pathlib import Path
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core import mail
from django.core.cache import cache
from django.core.management import call_command
from django.test import TestCase, override_settings

from accounts.models import UserRight
from masters.models import Article, Item, Vendor
from masters.views import save_rows, stamp, to_json
from .models import PurchaseOrder, PurchaseOrderItem
from .views import next_number

User = get_user_model()


@override_settings(SECURE_SSL_REDIRECT=False)
class Orders(TestCase):
    """What the tests of the office and of the vendor need."""

    @classmethod
    def setUpClass(cls):
        call_command('make_tables')  # on MySQL this adds the links that carry a new name everywhere
        super().setUpClass()

    def setUp(self):
        cache.clear()
        self.boss, self.staff = User.objects.create_superuser('boss', password='x'), User.objects.create_user('meena', password='x')
        self.client.force_login(self.boss)

        def make(master, *rows):
            return [r.code for r in save_rows(master, list(rows), self.boss)]
        [cat], [unit, pcs], [colour], [art] = make('category', {'name': 'Net', 'itemType': make('itemType', {'name': 'Fabric'})[0]}), make('unit', {'name': 'KG'}, {'name': 'PCS'}), make('colour', {'name': 'Red'}), make('fgCategory', {'name': 'Bra'})
        self.net, self.hook = make('item', {'name': 'Power net', 'category': cat, 'unit': unit, 'gsm': '180', 'gst': '5'},
                                   {'name': 'Hook', 'category': cat, 'unit': pcs, 'gst': '12'})
        person = {'c1Name': 'Asha', 'c1Phone': '9811111111', 'c1Role': 'Manager'}
        self.raw, self.tailor = make('vendor', {'name': 'Fabrics Ltd', 'type': 'Raw material', 'phone': '9876543210', 'email': 'f@gmail.com'} | person, {'name': 'Tailor', 'type': 'Stitching', 'phone': '9876543211', 'email': 't@gmail.com'} | person)
        self.article, = make('article', {'name': 'KRISTEN', 'fgCategory': art, 'colour': colour, 'size': '32', 'type': 'Production'})

    def send(self, path, body=None):
        r = self.client.get('/api/' + path) if body is None else self.client.post('/api/' + path, body, content_type='application/json')
        return r.status_code, r.json()

    def order(self, **more):
        return {'date': '2026-12-30', 'vendor': self.raw, 'freight': '150', 'lines': [
            {'item': self.net, 'article': 'kristen', 'qty': '120.5', 'rate': '245.75', 'gst': '5', 'remarks': 'soft'},
            {'item': self.hook, 'qty': '333', 'rate': '0.335', 'gst': '12'}], **more}

    def make(self, **more):
        code, o = self.send('orders', self.order(**more))
        self.assertEqual(code, 200, o)
        return o

    def step(self, o, step):
        return self.send(f'orders/{step}', {'id': o['id'], 'savedOn': o['savedOn']})

    def refused(self, words, answer):
        self.assertEqual(answer[0], 400, answer)
        self.assertIn(words, answer[1]['message'])


class OrderTests(Orders):
    def test_save_and_read(self):
        o = self.make()
        # The same numbers are in frontend/src/domain/po.test.ts
        self.assertEqual([o[k] for k in ('id', 'status', 'totalQty', 'subTotal', 'gstAmt', 'netTotal', 'vendorName', 'madeBy')],
                         ['DEC26/0001', 'Needs approval', '453.5', '29724.44', '1494.03', '31368.47', 'Fabrics Ltd', 'boss'])
        line = PurchaseOrderItem.objects.get(line=1)
        self.assertEqual((line.item_id, line.itemName, line.gsm, line.unit, line.article, line.amount), (self.net, 'Power net', '180', 'KG', 'KRISTEN', Decimal('29612.88')))
        self.assertEqual(self.send('orders')[1]['orders'], [o])
        self.assertEqual(self.make()['id'], 'DEC26/0002')
        self.assertEqual(self.make(date='2027-01-02')['id'], 'JAN27/0001')
        self.assertEqual(next_number(date(2026, 12, 1)), 'DEC26/0003')

    def test_one_item_in_two_colours(self):
        row, = to_json(Item.objects.filter(pk=self.net), Item)
        blue, = save_rows('colour', [{'name': 'Blue'}], self.boss)
        blue, = save_rows('item', [{**row, 'id': '', 'savedOn': '', 'colour': blue.code}], self.boss)
        o = self.make(lines=[{'item': i, 'qty': '1', 'rate': '1'} for i in (blue.code, self.net)])
        self.assertEqual([(x['item'], x['itemName'], x['colour']) for x in o['lines']], [(blue.code, 'Power net', 'Blue'), (self.net, 'Power net', '')])
        self.assertIn(('Power net', 'Blue'), [(i['name'], i['colour']) for i in self.send('orders')[1]['lists']['items']])
        save_rows('item', [{**to_json([blue], Item)[0], 'name': 'Net B'}], self.boss)  # only the line of this colour follows
        self.assertEqual([x['itemName'] for x in self.send('orders')[1]['orders'][0]['lines']], ['Net B', 'Power net'])

    def test_delivery_date_of_each_item(self):
        net, hook = self.order()['lines']
        days = lambda o: [x['delivery'] for x in o['lines']]  # noqa: E731
        o = self.make(delivery='2027-01-15', lines=[net, {**hook, 'delivery': '2027-01-20'}])
        self.assertEqual(days(o), ['2027-01-15', '2027-01-20'])
        self.assertEqual([str(x.delivery) for x in PurchaseOrderItem.objects.order_by('line')], days(o))
        self.assertEqual(days(self.make(lines=[net, {**hook, 'delivery': '2027-01-20'}])), ['', '2027-01-20'])
        self.refused('Line 2: Delivery Date is before', self.send('orders', self.order(lines=[net, {**hook, 'delivery': '2026-12-01'}])))
        self.refused('Line 1: Delivery Date is not a date', self.send('orders', self.order(lines=[{**net, 'delivery': 'x'}])))
        # A PO from before, with one date for all
        PurchaseOrderItem.objects.filter(order=o['id']).update(delivery=None)
        o = [x for x in self.send('orders')[1]['orders'] if x['id'] == o['id']][0]
        self.assertEqual((o['delivery'], days(o)), ('2027-01-15', ['2027-01-15'] * 2))

    def test_change(self):
        o = self.make()
        code, new = self.send('orders', {**self.order(lines=[{'item': self.hook, 'qty': '1.005', 'rate': '100'}], freight=''), 'id': o['id'], 'savedOn': o['savedOn']})
        self.assertEqual((code, new['id'], new['netTotal'], len(new['lines'])), (200, o['id'], '100.5', 1))
        self.assertEqual(PurchaseOrderItem.objects.count(), 1)
        self.refused('changed DEC26/0001 meanwhile', self.send('orders', {**self.order(), 'id': o['id'], 'savedOn': o['savedOn']}))
        self.refused('not there any more', self.send('orders', {**self.order(), 'id': 'DEC26/0009'}))

    def test_wrong_input_saves_nothing(self):
        line = {'item': self.net, 'qty': '1', 'rate': '1'}
        for words, more in [('Party Name', {'vendor': ''}), ('not a vendor for', {'vendor': self.tailor}), ('Order Date is blank', {'date': ''}), ('not a date', {'date': 'x'}), ('year 2062', {'date': '2062-01-01'}),
                            ('before the Order', {'delivery': '2026-12-01'}), ('Add at least one', {'lines': []}), ('Wrong data', {'lines': 'x'}), ('Freight must be', {'freight': '-1'})]:
            self.refused(words, self.send('orders', self.order(**more)))
        for words, more in [('Line 1: Choose the item', {'item': ''}), ('Line 1: Qty is blank', {'qty': ''}), ('Qty must be more', {'qty': '0'}), ('Rate is blank', {'rate': ''}), ('Qty must be a number', {'qty': 'NaN'}),
                            ('3 digits', {'qty': '1.2345'}), ('more than 100', {'gst': '101'}), ('not in the article', {'article': 'NOBODY'}), ('too big', {'qty': '999999999', 'rate': '999999999'})]:
            self.refused(words, self.send('orders', self.order(lines=[{**line, **more}])))
        self.assertEqual(PurchaseOrder.objects.count() + PurchaseOrderItem.objects.count(), 0)

    def test_steps(self):
        o = self.make()
        self.refused('cannot be done now', self.step(o, 'send'))
        self.assertEqual(self.step(o, 'fly')[0], 404)
        code, ok = self.step(o, 'approve')
        self.assertEqual((code, ok['status'], ok['approvedBy']), (200, 'Approved', 'boss'))
        self.refused('meanwhile', self.step(o, 'approve'))
        self.refused('cannot be changed', self.send('orders', {**self.order(), 'id': ok['id'], 'savedOn': ok['savedOn']}))
        sent = self.step(ok, 'send')[1]
        self.refused('cannot be done now', self.step(sent, 'destroy'))
        back = self.step(sent, 'takeBack')[1]
        self.assertEqual(back['status'], 'Needs approval')
        self.refused('cannot be deleted', self.step(back, 'delete'))
        self.assertEqual(self.step(back, 'destroy')[1]['status'], 'Destroyed')
        self.assertEqual(self.step(self.make(), 'delete'), (200, {}))
        self.assertEqual((PurchaseOrder.objects.count(), PurchaseOrderItem.objects.count()), (1, 2))

    def test_rights(self):
        o = self.make()
        self.client.force_login(self.staff)
        self.refused('right to view', self.send('orders'))
        right = UserRight.objects.create(user='meena', page='/po', can_view=True, saved_by='boss', saved_on='2026-12-30T00:00:00Z')
        self.assertIsNone(self.send('orders')[1]['lists'])
        self.refused('right to add', self.send('orders', self.order()))
        self.refused('right to update', self.send('orders', {**self.order(), 'id': o['id'], 'savedOn': o['savedOn']}))
        self.refused('right to delete', self.step(o, 'delete'))
        UserRight.objects.filter(pk=right.pk).update(can_add=True, can_update=True)
        lists = self.send('orders')[1]['lists']
        self.assertIn('subCategory', lists['items'][0])  # a filter of the Add items window
        self.assertEqual((lists['vendors'], lists['articles'], [i['name'] for i in lists['items']]), ([{'id': self.raw, 'name': 'Fabrics Ltd', 'phone': '9876543210', 'email': 'f@gmail.com'}], ['KRISTEN'], ['Hook', 'Power net']))
        self.assertEqual(self.make()['madeBy'], 'meena')
        for step in ('approve', 'destroy', 'takeBack'):
            self.refused('Ask the admin', self.step(o, step))
        UserRight.objects.filter(pk=right.pk).update(is_admin=True)
        self.assertEqual(self.step(o, 'approve')[1]['approvedBy'], 'meena')
        self.client.logout()
        for path, body in (('orders', None), ('orders', {}), ('orders/approve', {}), ('orders/mail', {}), ('orders/delete', {})):
            self.assertEqual(self.send(path, body)[0], 403)

    def test_mail_to_the_vendor(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        file = Path(folder.name) / 'mail.json'

        def post(o, pdf=b'%PDF-1.4 x'):
            return self.send('orders/mail', {'id': o['id'], 'savedOn': o['savedOn'], 'pdf': base64.b64encode(pdf).decode()})
        with override_settings(MAIL_FILE=file):
            o = self.make(delivery='2027-01-15')
            self.refused('Only an approved PO', post(o))
            o = self.step(o, 'approve')[1]
            self.refused('not set yet', post(o))
            file.write_text(json.dumps({'address': 'office@gmail.com', 'password': 'a' * 16}))
            self.refused('did not arrive', post(o, b'<html>'))
            self.refused('did not arrive', self.send('orders/mail', {'id': o['id'], 'savedOn': o['savedOn'], 'pdf': 'é'}))
            with patch('purchase.views.BIGGEST_PDF', 5):
                self.refused('too big', post(o))
            Vendor.objects.filter(code=self.raw).update(email='')
            self.refused('has no Gmail', post(o))
            Vendor.objects.filter(code=self.raw).update(email='f@gmail.com')
            self.assertEqual((mail.outbox, self.send('orders')[1]['orders'][0]['status']), ([], 'Approved'))
            self.assertEqual(post(o), (200, {'sent': 'f@gmail.com'}))
            sent, = mail.outbox
            self.assertEqual((sent.to, sent.subject), (['f@gmail.com'], 'Purchase Order DEC26/0001 from Kalyani'))
            self.assertIn('DEC26/0001 of 30 Dec 2026.\n\nDelivery date: 15 Jan 2027\n\nPlease', sent.body)
            PurchaseOrderItem.objects.filter(order=o['id'], line=2).update(delivery='2027-01-20')
            self.assertEqual([tuple(a) for a in sent.attachments], [('PO DEC26-0001.pdf', b'%PDF-1.4 x', 'application/pdf')])
            now = self.send('orders')[1]['orders'][0]
            self.assertEqual(now['status'], 'Sent')
            self.refused('meanwhile', post(o))
            self.assertEqual(post(now)[0], 200)  # once more is possible, and changes nothing
            self.assertEqual({**self.send('orders')[1]['orders'][0], 'lines': 0}, {**now, 'lines': 0})
            self.assertIn('The delivery date of each item is in the PO.', mail.outbox[-1].body)
            self.client.force_login(self.staff)
            self.refused('Ask the admin', post(now))
            self.assertEqual(len(mail.outbox), 2)

    def test_masters_in_use(self):
        self.make()

        def delete(master, model, code):
            row = model.objects.get(code=code)
            return self.send(f'masters/{master}/delete', {'rows': [{'id': code, 'savedOn': stamp(row.saved_on)}]})
        for master, model, code in (('item', Item, self.net), ('vendor', Vendor, self.raw), ('article', Article, self.article)):
            self.refused('used in 1 line of Purchase order (DEC26/0001)', delete(master, model, code))
        self.assertEqual(delete('vendor', Vendor, self.tailor)[0], 200)
        # A new name in the master is a new name on the PO
        for master, model, code, name in (('item', Item, self.net, 'Net new'), ('vendor', Vendor, self.raw, 'Fabrics New'), ('article', Article, self.article, 'KRISTEN 2')):
            row = [r for r in self.send('masters')[1]['masters'][master] if r['id'] == code][0]
            status, answer = self.send(f'masters/{master}', {'rows': [{**row, 'name': name}]})
            self.assertEqual(status, 200, answer)
        o = self.send('orders')[1]['orders'][0]
        self.assertEqual((o['vendor'], o['vendorName'], o['lines'][0]['itemName'], o['lines'][0]['article']), (self.raw, 'Fabrics New', 'Net new', 'KRISTEN 2'))

    def test_history_says_who_changed_what(self):
        o = self.make()
        lines = self.order()['lines']
        lines[1]['qty'] = '400'
        o = self.send('orders', self.order(id=o['id'], savedOn=o['savedOn'], lines=lines))[1]
        for step in ('approve', 'send', 'takeBack', 'destroy'):
            o = self.step(o, step)[1]
        history = self.send(f'store/history?id={o["id"]}')[1]['history']
        self.assertEqual([h['what'] for h in history], ['Made', 'Changed', 'Approved', 'Marked as sent', 'Taken back', 'Destroyed'])
        self.assertIn('Hook 333 PCS at 0.335, GST 12% to Hook 400 PCS at 0.335, GST 12%', history[1]['note'])
        self.assertNotIn('Power net', history[1]['note'])
        self.assertEqual({h['by'] for h in history}, {'boss'})

    def test_a_form_that_is_sent_twice_makes_one_po(self):
        o = self.make(form='one-form')
        self.refused(f'saved already as {o["id"]}', self.send('orders', self.order(form='one-form')))
        self.assertEqual(PurchaseOrder.objects.count(), 1)

    def test_the_unit_of_a_bought_item_stays(self):
        from masters.models import Item
        o = self.make()
        units = {u['name']: u['id'] for u in self.send('masters')[1]['masters']['unit']}
        item = next(i for i in self.send('masters')[1]['masters']['item'] if i['id'] == self.net)
        self.refused(f'the PO {o["id"]} has this item in KG', self.send('masters/item', {'rows': [item | {'unit': units['PCS']}]}))
        self.assertEqual(self.send('masters/item', {'rows': [item | {'gsm': '200'}]})[0], 200)
        self.assertEqual(Item.objects.get(code=self.net).unit_id, 'KG')
        self.step(o, 'destroy')
        item = next(i for i in self.send('masters')[1]['masters']['item'] if i['id'] == self.net)
        self.assertEqual(self.send('masters/item', {'rows': [item | {'unit': units['PCS']}]})[0], 200)
