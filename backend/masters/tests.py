import base64
import json
import re
import tempfile
from datetime import datetime
from pathlib import Path
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.contrib.auth.hashers import check_password
from django.core.cache import cache
from django.core.management import call_command
from django.db import connection
from django.test import Client, TestCase, override_settings
from django.utils import timezone

from accounts.models import UserRight
from accounts.rights import COLUMNS, PAGES

from .management.commands.one_database import bring_over, build
from .management.commands.remove_samples import SAMPLES, find
from .models import MASTERS, SIZES, Item, Vendor
from .vendor_details import PRIVATE
from .vendor_files import DOCUMENTS
from .views import save_rows, to_json

GOOD = 'green river 42'
PERSON = {'c1Name': 'Asha', 'c1Phone': '9811111111', 'c1Role': 'Manager'}
NAMES = {k: [{'id': f'{k}1', 'name': f'{k} one'}, {'id': f'{k}2', 'name': f'{k} two'}] for k in (
    'itemType', 'category', 'colour', 'unit', 'warehouse', 'table', 'cup', 'brand', 'fgCategory')}
BROWSER = NAMES | {
    'subCategory': [{'id': 'subCategory1', 'name': 'S1', 'category': 'category1'}],
    'bin': [{'id': 'bi1', 'name': 'F-01', 'warehouse': 'warehouse1'}],
    'item': [{'id': 'i1', 'name': 'Cotton', 'category': 'category1', 'unit': 'unit1', 'colour': 'colour2'},
             {'id': 'i10', 'name': 'Hook', 'category': 'category2', 'unit': 'unit2', 'colour': ''}],
    'vendor': [{'id': 'V006', 'name': 'Fabrics', 'type': 'Raw material', 'phone': '', 'password': 'demo'}],
    'article': [{'id': 'a1', 'name': 'KRISTEN', 'fgCategory': 'fgCategory1', 'colour': 'colour1', 'cup': 'cup1', 'hsnCode': '6212', 'packingType': 'Box'}],
    'msl': [{'id': 'ms1', 'msl': '40'}],  # a master without a table is left out
}


@override_settings(SECURE_SSL_REDIRECT=False)
class MasterTests(TestCase):
    @classmethod
    def setUpClass(cls):
        call_command('make_tables')  # as on the laptop. In the middle of a test, MySQL would keep the rows of that test
        super().setUpClass()

    def setUp(self):
        cache.clear()
        self.client.force_login(get_user_model().objects.create_superuser('meena', password=GOOD))

    def send(self, path, body=None):
        r = self.client.post('/api/masters' + path, body, content_type='application/json') if body is not None else self.client.get('/api/masters' + path)
        return r.status_code, r.json()

    def copy(self):
        code, data = self.send('/copy', {'masters': BROWSER})
        self.assertEqual(code, 200, data)
        return data['masters']

    def save(self, master, *rows):
        return self.send('/' + master, {'rows': rows})

    def test_needs_login(self):
        self.client.logout()
        for path, body in [('', None), ('/copy', {'masters': BROWSER}), ('/item', {'rows': []}), ('/item/delete', {'rows': [{'id': 'i1'}]})]:
            self.assertEqual(self.send(path, body)[0], 403)

    def test_copy_from_the_browser_once(self):
        got = self.copy()
        self.assertEqual(set(got), set(MASTERS))
        for master in MASTERS:
            for want in BROWSER[master]:
                row = next(r for r in got[master] if r['id'] == want['id'])
                self.assertEqual({k: row[k] for k in want if k != 'password'}, {k: v for k, v in want.items() if k != 'password'})
                self.assertEqual(row['savedBy'], 'meena')
        self.assertEqual(got, self.send('')[1]['masters'])
        self.assertEqual(self.send('/copy', {'masters': BROWSER})[0], 409)

    def test_a_bad_copy_saves_nothing(self):
        for change in ({'item': [{'id': 'i1', 'name': 'X', 'category': 'nope', 'unit': 'unit1'}]}, {'bin': 'x'}, {'unit': NAMES['unit'][:1] * 2}):
            self.assertEqual(self.send('/copy', {'masters': BROWSER | change})[0], 400)
            self.assertFalse(any(m.objects.exists() for m in MASTERS.values()))

    def test_add_and_change(self):
        self.copy()
        new = {'name': ' Lace ', 'category': 'category1', 'unit': 'unit1', 'colour': ''}
        code, data = self.save('item', new)
        row = data['rows'][0]
        self.assertEqual((code, row['id'], row['name'], row['colour'], row['savedBy']), (200, 'item-0001', 'Lace', '', 'meena'))
        code, data = self.save('item', row | {'colour': 'colour1', 'name': 'Lace 2'})
        self.assertEqual((code, Item.objects.get(pk='item-0001').colour_id), (200, 'colour one'))
        code, data = self.save('item', row | {'name': 'Old screen'})  # opened before the last change
        self.assertEqual(code, 400)
        self.assertIn('changed this row meanwhile', data['message'])

    def test_every_field_of_the_item_master(self):
        self.copy()
        old = next(r for r in self.send('')[1]['masters']['item'] if r['id'] == 'i1')
        self.assertEqual((old['gst'], old['hsnCode']), ('', ''))
        full = {'name': 'Lace', 'technicalName': 'T', 'refCode': 'R', 'hsnCode': '5804', 'category': 'category1',
                'subCategory1': 'S1', 'colour': 'colour1', 'unit': 'unit1', 'itemType': 'itemType1',
                'gsm': '180', 'width': '58-60', 'gst': '5', 'warehouse': 'warehouse1',
                'lifoFifo': 'FIFO', 'qcReq': 'Yes', 'remarks': 'Note'}
        self.assertEqual(set(full) | {'purchaseUnit', 'issueUnit', 'id', 'savedBy', 'savedOn'}, set(old))
        row = self.save('item', full)[1]['rows'][0]
        self.assertEqual({k: row[k] for k in full}, full)
        blank = self.save('item', row | {'gst': '', 'warehouse': '', 'width': ''})[1]['rows'][0]
        self.assertEqual((blank['gst'], blank['warehouse'], blank['width'], blank['gsm']), ('', '', '', '180'))
        for change in ({'gst': '101'}, {'qcReq': 'Maybe'}, {'warehouse': 'zz'}, {'gst': '-1'}):
            self.assertEqual(self.save('item', blank | change)[0], 400, change)
        with connection.cursor() as c:
            c.execute("select item_name, hsn_code, gsm, lifo_fifo, remarks from items where item_code = 'item-0001'")
            self.assertEqual([str(x).rstrip('0') for x in c.fetchone()], ['Lace', '58' + '04', '18', 'FIFO', 'Note'])

    def test_removed_item_fields_keep_what_was_saved(self):
        self.copy()
        was = {'kind': 'Fabric', 'subCategory2': 'S2', 'attributeType': 'A', 'issuePrice': 12, 'minStock': 10, 'reorderQty': 100, 'active': 'Deactive'}
        Item.objects.filter(pk='i1').update(**was)
        row = next(r for r in self.send('')[1]['masters']['item'] if r['id'] == 'i1')
        self.assertFalse(set(was) & set(row))
        self.assertEqual(self.save('item', row | {'gsm': '90', 'kind': 'Material'})[0], 200)
        self.assertEqual(Item.objects.filter(pk='i1').values('gsm', *was).get(), {'gsm': '90'} | was)

    def test_wrong_rows(self):
        self.copy()
        item = {'name': 'New', 'category': 'category1', 'unit': 'unit1'}
        for change in ({'name': ''}, {'name': 'COTTON', 'colour': 'colour2'}, {'category': 'zz'}, {'unit': None}, {'name': 'x' * 201}, {'id': 'gone'}):
            self.assertEqual(self.save('item', item | change)[0], 400, change)
        for price in ('-1', 'abc', 'NaN', '1e30', '0.00001'):
            self.assertEqual(self.save('item', item | {'gst': price})[0], 400, price)
        self.assertEqual(self.save('bin', {'name': 'f-01', 'warehouse': 'warehouse1'})[0], 400)
        self.assertEqual(self.save('bin', {'name': 'F-01', 'warehouse': 'warehouse2'})[0], 200)
        for gone in ('nothing', 'season', 'terms'):
            self.assertEqual(self.save(gone, {'name': 'A'})[0], 404)
        self.assertEqual(self.save('item', 'text')[0], 400)

    def test_one_item_in_many_colours(self):
        self.copy()
        same = {'name': 'T2 12D', 'category': 'category1', 'unit': 'unit1'}
        code, data = self.save('item', *({**same, 'colour': c} for c in ('colour1', 'colour2', '')))
        self.assertEqual((code, [(r['id'], r['colour']) for r in data['rows']]), (200, [('item-0001', 'colour1'), ('item-0002', 'colour2'), ('item-0003', '')]))
        for again in ('colour1', ''):
            self.assertIn('Already in this master', self.save('item', {**same, 'name': 't2 12d', 'colour': again})[1]['message'])
        pink, = self.save('colour', {'name': 'Pink'})[1]['rows']
        self.assertEqual(self.save('item', {**same, 'colour': pink['id']}, {**same, 'colour': 'colour2'})[1]['message'], 'T2 12D, colour two: Already in this master. Nothing was saved.')
        self.assertEqual(Item.objects.filter(name='New').count(), 0)

    def test_the_three_levels_fit_together(self):
        self.copy()
        self.assertIn('Item Type is blank', self.save('category', {'name': 'Net'})[1]['message'])
        net, = self.save('category', {'name': 'Net', 'itemType': 'itemType1'})[1]['rows']
        plain, = self.save('subCategory', {'name': 'Plain', 'category': net['id']})[1]['rows']
        self.assertEqual(self.save('subCategory', {'name': 'plain', 'category': net['id']})[0], 400)
        self.assertEqual(self.save('subCategory', {'name': 'Plain', 'category': 'category1'})[0], 200)  # the same name under another category
        item, = self.save('item', {'name': 'T2', 'category': net['id'], 'subCategory1': 'PLAIN', 'unit': 'unit1'})[1]['rows']
        self.assertEqual((item['itemType'], item['subCategory1']), ('itemType1', 'Plain'))
        self.assertIn('is under the Item Type "itemType one"', self.save('item', item | {'itemType': 'itemType2'})[1]['message'])
        self.assertIn('Sub Category "S1" is not under the Category "Net"', self.save('item', item | {'subCategory1': 'S1'})[1]['message'])
        for master, row, page in (('subCategory', plain, 'T2'), ('category', net, 'Sub Category'), ('itemType', self.rows('itemType')['itemType1'], 'Category')):
            code, data = self.send(f'/{master}/delete', {'rows': [row]})
            self.assertEqual(code, 400)
            self.assertIn(page, data['message'])
        # The item follows its levels: another item type, another name, another category
        self.assertEqual(self.save('category', net | {'itemType': 'itemType2', 'name': 'Net 2'})[0], 200)
        self.assertEqual(self.save('subCategory', plain | {'name': 'Simple'})[0], 200)
        now = self.rows('item')[item['id']]
        self.assertEqual((now['itemType'], now['category'], now['subCategory1']), ('itemType2', net['id'], 'Simple'))
        self.save('category', self.rows('category')['category2'] | {'itemType': 'itemType1'})
        self.assertEqual(self.save('subCategory', self.rows('subCategory')[plain['id']] | {'category': 'category2'})[0], 200)
        now = self.rows('item')[item['id']]
        self.assertEqual((now['itemType'], now['category'], now['subCategory1']), ('itemType1', 'category2', 'Simple'))
        self.as_user(item='view')
        got = self.send('')[1]['masters']
        self.assertEqual((got['subCategory'][-1], got['category'][1]), ({'id': 'subCategory1', 'name': 'S1', 'category': 'category1'}, {'id': 'category2', 'name': 'category two', 'itemType': 'itemType1'}))

    def article(self, **more):
        return {'name': 'NOVA', 'brand': 'brand1', 'fgCategory': 'fgCategory2', 'type': 'Production', 'colour': 'colour1', 'cup': 'cup1', 'size': '30'} | more

    def test_one_item_code_for_each_colour_and_cup(self):
        self.copy()
        lines = [self.article(colour=c, cup=u, size=z, mrp=m, wsp='200.5', boxMrp='2400', packingQty='6')
                 for c in ('colour1', 'colour2') for u in ('cup1', 'cup2') for z, m in (('30', '299'), ('32', '319'))]
        code, data = self.save('article', *lines)
        rows = data['rows']
        self.assertEqual((code, [r['itemCode'] for r in rows]), (200, [f'1002-cup{u}-colour{c}' for c in '12' for u in '12' for _ in '12']))
        self.assertEqual([(r['size'], r['mrp'], r['wsp'], r['boxMrp'], r['packingQty']) for r in rows[:2]], [('30', '299', '200.5', '2400', '6'), ('32', '319', '200.5', '2400', '6')])
        self.assertEqual([r['barcode'] for r in rows], [r['itemCode'].replace('-', '') + r['size'] for r in rows])
        code, again = self.save('article', self.article(name='nova', size='34'), self.article(name='nova'))
        self.assertEqual((code, again['message']), (400, 'nova, colour one, cup one, 30: Already in this master. Nothing was saved.'))
        for change in ({'colour': ''}, {'fgCategory': 'category1'}, {'brand': 'zz'}, {'size': '29'}, {'type': 'M'}, {'mrp': '-1'}, {'mrp': '1.234'}, {'packingQty': '1.5'}):
            self.assertEqual(self.save('article', self.article(size='36') | change)[0], 400, change)
        self.save('colour', {'id': 'colour1', 'name': 'Rose'})
        self.save('brand', {'id': 'brand1', 'name': 'Kalyani'})
        with connection.cursor() as c:
            c.execute("select brand, category, item_code, article_name, cup, colour, size, saved_by from articles where barcode = '1002cup1colour130'")
            self.assertEqual(c.fetchone(), ('Kalyani', 'fgCategory two', '1002-cup1-colour1', 'NOVA', 'cup one', 'Rose', '30', 'meena'))

    def test_the_sizes_of_an_item_stay_the_same(self):
        self.copy()
        a, b = self.save('article', self.article(mrp='1'), self.article(size='32', mrp='2', barcode='890123'))[1]['rows']
        self.assertEqual(b['barcode'], '890123')
        rows = self.save('article', a | {'name': 'NOVA 2', 'packingType': 'Box', 'mrp': '9'})[1]['rows']  # goes to the other size too
        self.assertEqual([(r['itemCode'], r['name'], r['packingType'], r['mrp'], r['size']) for r in rows], [(a['itemCode'], 'NOVA 2', 'Box', '9', '30'), (a['itemCode'], 'NOVA 2', 'Box', '2', '32')])
        a, b = rows
        code, data = self.save('article', self.article(name='nova 2', brand='', size='xxl'))  # a new size of the same item
        c = data['rows'][0]
        self.assertEqual((code, c['itemCode'], c['name'], c['size'], c['brand'], c['packingType']), (200, a['itemCode'], 'NOVA 2', '2XL', 'brand1', 'Box'))
        self.assertIn('Brand is not the same as on', self.save('article', self.article(name='NOVA 2', brand='brand2', size='38'))[1]['message'])
        self.assertIn('is not the same on all lines', self.save('article', a | {'remarks': 'x'}, b | {'remarks': 'y'})[1]['message'])
        self.assertIn('or a barcode', self.save('article', a | {'barcode': '890123'})[1]['message'])
        other = self.save('article', self.article(cup='cup2', size='40'))[1]['rows'][0]
        self.assertIn('already there in this colour', self.save('article', other | {'name': 'NOVA 2', 'cup': 'cup1'})[1]['message'])
        self.assertEqual(self.save('article', a | {'barcode': ''})[1]['rows'][0]['size'], '30')
        self.assertEqual(self.save('article', self.article(type='Finished Good'))[1]['rows'][0]['itemCode'], '1004-cup1-colour1')

    def test_barcode_follows_its_parts_but_a_typed_one_stays(self):
        self.copy()
        colours = [self.save('colour', {'name': n})[1]['rows'][0] for n in ('Black', 'Red')]
        cups = [self.save('cup', {'name': n})[1]['rows'][0] for n in ('B', 'C')]
        self.assertEqual([r['id'] for r in colours + cups], ['001', '002', '01', '02'])
        a, b, c = self.save('article', self.article(cup='02', colour='001', size='32'), self.article(cup='02', colour='001', size='34', barcode='8901'),
                            self.article(cup='', colour='001', size='xl'))[1]['rows']
        self.assertEqual([r['barcode'] for r in (a, b, c)], ['10020200132', '8901', '10020000138'])
        rows = self.save('article', a | {'size': '36', 'colour': '002'})[1]['rows']
        self.assertEqual([(r['itemCode'], r['barcode']) for r in rows], [('1002-02-002', '10020200236'), ('1002-02-002', '8901')])
        rows = self.save('article', c | {'name': 'NOVA 2'})[1]['rows']  # the name is of the whole article
        self.assertEqual({(r['name'], r['itemCode']) for r in rows}, {('NOVA 2', '1002-02-002'), ('NOVA 2', '1002-00-001')})
        self.save('colour', colours[1] | {'name': 'Rani'})
        self.assertEqual({r['barcode'] for r in self.send('')[1]['masters']['article'] if r['name'] == 'NOVA 2'}, {'10020200236', '8901', '10020000138'})

    @patch('masters.management.commands.fill_codes.order_columns')  # MySQL would end the transaction of the test
    def test_codes_for_what_version_11_saved(self, _):
        self.copy()
        for master, code, name in (('colour', 'colour-0003', 'Black'), ('cup', 'cup-0002', 'B')):
            self.save(master, {'name': name})
            MASTERS[master].objects.filter(name=name).update(code=code)
        self.save('article', self.article(colour='colour-0003', cup='cup-0002', size='32'))
        self.save('article', self.article(colour='colour-0003', cup='cup-0002', size='S', name='SONA', barcode='x'))
        table = MASTERS['article'].objects.exclude(pk='a1').order_by('code')
        for row, bar in zip(table, ('2900000000018', '2900000000019')):  # the second has no right check digit: typed
            table.filter(pk=row.pk).update(articleCode='', itemCode='A0001', barcode=bar)
        backups = tempfile.TemporaryDirectory()
        self.addCleanup(backups.cleanup)
        for _ in range(2):  # a second start changes nothing
            call_command('fill_codes', backups.name)
            self.assertEqual(list(table.values_list('itemCode', 'barcode')), [('1002-02-003', '10020200332'), ('1003-02-003', '2900000000019')])
        self.assertEqual(sorted(MASTERS['colour'].objects.values_list('code', flat=True)), ['003', '004', '005'])
        self.assertEqual(MASTERS['article'].objects.get(pk='a1').barcode, '100103004')

    def test_no_list_from_excel(self):
        self.copy()
        before = self.send('')[1]['masters']
        for master, *rows in (
                ('colour', {'name': 'Pink'}, {'name': 'Blue'}),
                ('colour', {'id': 'colour1', 'name': 'Sky'}, {'id': 'colour2', 'name': 'Blue'}),
                ('item', *({'name': n, 'category': 'category1', 'unit': 'unit1'} for n in ('Net', 'Lace'))),
                ('item', *({**r, 'gsm': '90'} for r in before['item'])),
                ('article', self.article(), self.article(name='SONA'))):
            code, data = self.save(master, *rows)
            self.assertEqual((code, 'cannot be uploaded' in data['message']), (400, True), data)
        self.assertEqual(self.send('')[1]['masters'], before)
        # One article with a new name, and the same prices on its other lines
        a, b = self.save('article', self.article(), self.article(colour='colour2'))[1]['rows']
        code, data = self.save('article', a | {'name': 'NOVA 2', 'mrp': '9'}, b | {'mrp': '9'})
        self.assertEqual((code, {(r['name'], r['mrp']) for r in data['rows']}), (200, {('NOVA 2', '9')}), data)

    def test_vendor_password_is_never_shown_or_kept_as_text(self):
        self.copy()
        new = {'name': 'Stitch', 'type': 'Stitching', 'phone': '+91 98765 43210', 'email': 'Stitch@gmail.com', 'password': 'secret one'} | PERSON
        code, data = self.save('vendor', new)
        row = data['rows'][0]
        self.assertEqual((row['id'], row['phone'], row['email']), ('V007', '9876543210', 'stitch@gmail.com'))
        self.assertNotIn('password', row)
        self.assertFalse(check_password('secret one', Vendor.objects.get(pk='V007').password))  # only a sent one counts
        for word, more in [('Gmail is blank', {'email': ''}), ('Phone is blank', {'phone': ''}), ('10 digits', {'phone': '12345'}),
                           ('full mail', {'email': 'ram'}), ('Stitch has the same', {'phone': '09876543210'})]:
            code, data = self.save('vendor', new | {'name': 'Other', 'phone': '9876543211'} | more)
            self.assertEqual(code, 400)
            self.assertIn(word, data['message'])

    def test_coordinators_bank_and_owner_of_a_vendor(self):
        new = {'name': 'Stitch', 'type': 'Stitching', 'phone': '9876543210', 'email': 's@gmail.com'}
        full = new | PERSON | {'c1Dob': '1990-05-12', 'gstNo': '27aapfu0939f1zv', 'accountName': 'Stitch', 'accountNo': '0012 3456 7890',
                               'ifsc': 'abcd0123456', 'ownerName': 'Ravi', 'ownerPhone': '+91 98222 22222'}
        for word, more in [('Coordinator 1 Name is blank', {'c1Name': ''}), ('Coordinator 1 Mobile is blank', {'c1Phone': ''}), ('Coordinator 1 Mobile must be', {'c1Phone': '12'}),
                           ('Coordinator 2 Name is blank', {'c2Role': 'Clerk'}), ('Coordinator 3 Mobile is blank', {'c3Name': 'X'}), ('Date of Birth is not a date', {'c1Dob': '12-05-1990'}),
                           ('Check the year', {'ownerDob': '2090-01-01'}), ('not a right GST', {'gstNo': '27AAPFU0939F1ZW'}), ('do not fit', {'panNo': 'ABCDE1234F'}),
                           ('IFSC Code is blank', {'ifsc': ''}), ('IFSC Code must', {'ifsc': 'ABCD123'}), ('Owner Name is blank', {'ownerName': ''}), ('Owner Gmail "x"', {'ownerEmail': 'x'}),
                           ('Type of Firm must be', {'firmType': 'Shop'})]:
            code, data = self.save('vendor', full | more)
            self.assertEqual(code, 400, word)
            self.assertIn(word, data['message'])
        code, data = self.save('vendor', full)
        self.assertEqual(code, 200, data)
        row = data['rows'][0]
        self.assertEqual([row[k] for k in ('c1Dob', 'gstNo', 'panNo', 'accountNo', 'ifsc', 'ownerPhone', 'ownerDob')],
                         ['1990-05-12', '27AAPFU0939F1ZV', 'AAPFU0939F', '001234567890', 'ABCD0123456', '9822222222', ''])
        # Somebody who may only look never gets the private details
        staff = get_user_model().objects.create_user('staff', password=GOOD)
        right = UserRight.objects.create(user='staff', page='/masters/vendor', can_view=True, saved_by='meena', saved_on=timezone.now())
        self.client.force_login(staff)
        seen = self.send('')[1]['masters']['vendor'][0]
        self.assertEqual((seen['c1Name'], set(PRIVATE) & set(seen)), ('Asha', set()))
        right.can_update = True
        right.save()
        self.assertEqual(self.send('')[1]['masters']['vendor'][0], row)

    def test_gst_certificate(self):
        def b64(data):
            return base64.b64encode(data).decode()

        def post(row, file):
            return self.send('/vendor', {'rows': [row], 'gstFile': file})
        new = {'name': 'Stitch', 'type': 'Stitching', 'phone': '9876543210', 'email': 's@gmail.com'} | PERSON
        with tempfile.TemporaryDirectory() as folder, override_settings(VENDOR_FILES=Path(folder)):
            files = lambda: sorted(f.suffix for f in Path(folder).iterdir())  # noqa: E731
            for bad, word in [('x', 'PDF, JPG or PNG'), (b64(b'<html>'), 'PDF, JPG or PNG'), (b64(b'%PDF-' + b'0' * 5 * 1024 * 1024), '5 MB')]:
                code, data = post(new, bad)
                self.assertEqual((code, word in data['message']), (400, True))
            self.assertEqual((post(new | {'phone': '1'}, b64(b'%PDF-1'))[0], files(), Vendor.objects.count()), (400, [], 0))
            code, data = post(new, b64(b'%PDF-1'))
            row = data['rows'][0]
            self.assertEqual((code, files(), row['gstFile'].startswith('V001 GST certificate')), (200, ['.pdf'], True))
            self.assertEqual(self.send('/vendor/file?file=gstFile&id=V001')[1], {'type': 'application/pdf', 'data': b64(b'%PDF-1')})
            code, data = post(row, b64(b'\x89PNG\r\n\x1a\n1'))  # another file, nothing else changed
            self.assertEqual((code, files()), (200, ['.png']))
            row = self.save('vendor', data['rows'][0] | {'city': 'Surat', 'gstFile': '../../x'})[1]['rows'][0]
            self.assertTrue(row['gstFile'].endswith('.png'))  # the name never comes from a screen
            staff = get_user_model().objects.create_user('staff', password=GOOD)
            UserRight.objects.create(user='staff', page='/masters/vendor', can_view=True, saved_by='meena', saved_on=timezone.now())
            boss, self.client = self.client, Client()
            self.client.force_login(staff)
            self.assertEqual(self.send('/vendor/file?file=gstFile&id=V001')[0], 400)
            self.client = boss
            row = post(row, '')[1]['rows'][0]
            self.assertEqual((row['gstFile'], files(), self.send('/vendor/file?file=gstFile&id=V001')[0]), ('', [], 400))
            row = post(row, b64(b'%PDF-1'))[1]['rows'][0]
            self.assertEqual((self.send('/vendor/delete', {'rows': [row]})[0], files()), (200, []))

    def test_all_documents_of_a_vendor(self):
        pdf, png = (base64.b64encode(x).decode() for x in (b'%PDF-1', b'\x89PNG\r\n\x1a\n1'))
        new = {'name': 'Stitch', 'type': 'Stitching', 'phone': '9876543210', 'email': 's@gmail.com'} | PERSON
        with tempfile.TemporaryDirectory() as folder, override_settings(VENDOR_FILES=Path(folder)):
            names = lambda: sorted(f.name.rsplit(' ', 1)[0] for f in Path(folder).iterdir())  # noqa: E731
            code, data = self.send('/vendor', {'rows': [new], **dict.fromkeys(DOCUMENTS, pdf), 'photoFile': 'x'})
            self.assertEqual((code, data['message'], names()), (400, 'Photo must be a PDF, JPG or PNG file.', []))
            row = self.send('/vendor', {'rows': [new], **dict.fromkeys(DOCUMENTS, pdf), 'photoFile': png})[1]['rows'][0]
            self.assertEqual(names(), sorted(f'V001 {name}' for name in DOCUMENTS.values()))
            self.assertEqual(self.send('/vendor/file?id=V001&file=photoFile')[1], {'type': 'image/png', 'data': png})
            for field in ('password', 'name', ''):
                self.assertEqual(self.send(f'/vendor/file?id=V001&file={field}')[0], 400)
            # One goes, one is changed, the others stay
            after = self.send('/vendor', {'rows': [row], 'panFile': '', 'bankFile': png})[1]['rows'][0]
            self.assertEqual({f for f in DOCUMENTS if after[f] != row[f]}, {'panFile', 'bankFile'})
            self.assertEqual((after['panFile'], after['bankFile'][-4:], len(names())), ('', '.png', 4))
            self.assertEqual((self.send('/vendor/delete', {'rows': [after]})[0], names()), (200, []))

    def test_tables_read_well_and_a_new_name_goes_everywhere(self):
        self.copy()
        self.assertEqual(self.save('category', {'id': 'category1', 'name': 'Lace', 'itemType': 'itemType1'})[0], 200)
        with connection.cursor() as c:
            c.execute("select item_name, category, colour, unit, saved_by from items where item_code = 'i1'")
            self.assertEqual(c.fetchone(), ('Cotton', 'Lace', 'colour two', 'unit one', 'meena'))
        self.assertEqual(self.send('')[1]['masters']['item'][0]['category'], 'category1')

    def rows(self, master):
        return {r['id']: r for r in self.send('')[1]['masters'][master]}

    def test_delete(self):
        self.copy()
        item = self.rows('item')
        code, data = self.send('/item/delete', {'rows': [item['i1'] | {'savedOn': 'earlier'}]})
        self.assertEqual((code, data['message']), (400, 'meena changed Cotton meanwhile. Look at it again before you delete it.'))
        self.assertEqual(self.send('/item/delete', {'rows': [item['i1'], {'id': 'gone'}]})[0], 400)  # all or nothing
        for wrong in ([], 'x', ['i1'], None):
            self.assertEqual(self.send('/item/delete', {'rows': wrong})[0], 400)
        self.assertEqual(self.send('/season/delete', {'rows': [{'id': 'i1'}]})[0], 404)
        self.assertEqual(set(self.rows('item')), {'i1', 'i10'})
        self.assertEqual(self.send('/item/delete', {'rows': [item['i1']]}), (200, {}))
        self.assertEqual(set(self.rows('item')), {'i10'})

    def test_a_row_in_use_is_not_deleted(self):
        self.copy()
        colour, warehouse = self.rows('colour'), self.rows('warehouse')
        self.assertEqual(self.send('/colour/delete', {'rows': [colour['colour1']]}), (
            400, {'message': '"colour one" cannot be deleted. It is used in 1 line of Article (KRISTEN). Change it there first.'}))
        self.assertIn('One of these rows cannot be deleted. It is used in 1 line of Item', self.send('/colour/delete', {'rows': [colour['colour2'], self.save('colour', {'name': 'New'})[1]['rows'][0]]})[1]['message'])
        self.assertEqual(self.send('/warehouse/delete', {'rows': [warehouse['warehouse1']]})[0], 400)
        self.assertEqual(self.send('/warehouse/delete', {'rows': [warehouse['warehouse2']]})[0], 200)
        self.assertEqual(self.send('/article/delete', {'rows': [self.rows('article')['a1']]})[0], 200)
        self.assertEqual(self.send('/colour/delete', {'rows': [colour['colour1']]})[0], 200)

    def as_user(self, **rights):
        user = get_user_model().objects.create_user('ravi', password=GOOD)
        for master, has in rights.items():
            UserRight.objects.create(user='ravi', page=f'/masters/{master}', saved_by='x', saved_on=timezone.now(), **{COLUMNS[r]: True for r in has.split()})
        self.client.force_login(user)

    def test_a_user_without_rights_gets_nothing(self):
        self.copy()
        row = self.rows('unit')['unit1']
        self.as_user()
        self.assertFalse(any(self.send('')[1]['masters'].values()))
        for path, body in (('/unit', {'rows': [{'name': 'kg'}]}), ('/unit', {'rows': [row]}), ('/unit', {'rows': []}), ('/unit/delete', {'rows': [row]})):
            code, data = self.send(path, body)
            self.assertEqual((code, data['message'][:24]), (400, 'You do not have the righ'), path)
        self.assertEqual(self.send('/copy', {'masters': BROWSER})[0], 403)

    def test_each_right_opens_only_its_own_part(self):
        self.copy()
        self.as_user(bin='view', unit='add', cup='update', table='delete', brand='admin')
        got = self.send('')[1]['masters']
        self.assertEqual({k for k, rows in got.items() if rows}, {'bin', 'unit', 'cup', 'table', 'brand', 'warehouse'})
        self.assertEqual(got['warehouse'], NAMES['warehouse'])  # only names, for the list on the Bin page
        for master in ('bin', 'unit', 'cup', 'table', 'brand', 'item'):
            can = {'unit': 'add', 'cup': 'update', 'table': 'delete', 'brand': 'add update delete'}.get(master, '').split()
            row = (got[master] or [{'id': 'i1', 'savedOn': ''}])[-1]
            calls = {'add': ('', {'name': 'New'}), 'update': ('', row | {'name': 'Changed'}), 'delete': ('/delete', None)}
            for right, (path, body) in calls.items():
                now = self.send('')[1]['masters'][master]
                code, data = self.send(f'/{master}{path}', {'rows': [body or (now or [row])[-1]]})
                self.assertEqual(code, 200 if right in can else 400, (master, right, data))
        self.assertEqual(self.send('/unit', {'rows': [{'name': 'A'}, got['unit'][0]]})[0], 400)  # one update between new rows
        self.assertNotIn('A', [r['name'] for r in self.send('')[1]['masters']['unit']])

    def test_a_refusal_does_not_show_what_the_user_may_not_view(self):
        self.copy()
        row = self.rows('colour')['colour1']
        self.as_user(colour='delete')
        self.assertEqual(self.send('/colour/delete', {'rows': [row]})[1]['message'], '"colour one" cannot be deleted. It is used in 1 line of Article. Change it there first.')

    def test_make_tables_adds_what_is_missing_and_keeps_the_rows(self):
        self.copy()
        call_command('make_tables')
        self.assertEqual(Item.objects.count(), 2)


class OldTests(TestCase):
    def test_old_rows_of_every_version(self):
        for old in ({'code': 'i1', 'name': 'Cotton', 'type': 'Fabric', 'category_code': 'c1', 'colour_code': None},
                    {'code': 'i1', 'item_name': 'Cotton', 'fabric_or_material': 'Fabric', 'category_code': 'c1', 'colour_code': None, 'gsm': '180'}):
            item = build(Item, old | {'unit_code': 'u1', 'saved_by': 'ram', 'saved_on': datetime(2026, 12, 29, 18, 0)},
                         {MASTERS['category']: {'c1': 'Lace'}, MASTERS['colour']: {}, MASTERS['unit']: {'u1': 'mtr'}, MASTERS['warehouse']: {}})
            self.assertEqual((item.code, item.name, item.kind, item.category_id, item.colour_id, item.unit_id, item.active, item.saved_on.isoformat()),
                             ('i1', 'Cotton', 'Fabric', 'Lace', None, 'mtr', 'Active', '2026-12-29T18:00:00+05:30'))


    def test_two_databases_become_one(self):
        colour, category, item = MASTERS['colour'], MASTERS['category'], MASTERS['item']
        early, late = (timezone.make_aware(datetime(2026, 12, 29, h)) for h in (18, 21))
        saved = {'saved_by': 'ram', 'saved_on': early}
        colour.objects.create(code='c1', name='Rose', saved_by='ram', saved_on=late)
        names = {}
        added = bring_over(colour, [{'code': 'c1', 'name': 'Pink', **saved}, {'code': 'c2', 'name': 'Red', **saved}, {'code': 'c3', 'name': 'ROSE', **saved}], names)
        self.assertEqual(added, (1, []))  # c1 has a newer name here, c3 is here already
        bring_over(category, [{'code': 'k1', 'name': 'Lace', **saved}], names)
        bring_over(MASTERS['unit'], [{'code': 'u1', 'name': 'mtr', **saved}], names)
        names[MASTERS['warehouse']] = {}
        given = {'code': 'i1', 'item_name': 'Net', 'fabric_or_material': 'Fabric', 'category_code': 'k1', 'colour_code': 'c1', 'unit_code': 'u1', **saved}
        self.assertEqual(bring_over(item, [given], names), (1, []))
        self.assertEqual(item.objects.get().colour_id, 'Rose')
        self.assertEqual(bring_over(item, [given], names), (0, []))
        other = given | {'item_name': 'Other net', 'saved_on': late}
        self.assertEqual(bring_over(item, [other], names), (0, ['Other net']))


class SampleTests(TestCase):
    def setUp(self):
        samples = json.loads(SAMPLES.read_text())
        user = get_user_model().objects.create_user('ram', 'sample pass 77')
        for master in MASTERS:
            save_rows(master, samples.get(master, []), user, copied=True)
        self.user = user

    def test_untouched_samples_all_go(self):
        away, stay = find()
        self.assertEqual((sum(map(len, away.values())), stay), (41, {}))

    def test_own_and_changed_rows_stay_with_what_they_use(self):
        save_rows('colour', [{'name': 'Teal'}], self.user)
        save_rows('item', [{'name': 'My net', 'category': 'ca2', 'unit': 'un1', 'colour': '001'}], self.user)
        i5 = to_json([Item.objects.get(pk='i5')], Item)[0]
        save_rows('item', [i5 | {'gsm': '90'}], self.user)
        v1 = to_json([Vendor.objects.get(pk='V001')], Vendor)[0]
        save_rows('vendor', [v1 | {'phone': '9876543210', 'email': 'v1@gmail.com'} | PERSON], self.user)
        away, stay = find()
        self.assertEqual(stay, {'item': ['Hook 2 x 3'], 'vendor': ['Sample Fabrics'], 'unit': ['mtr', 'pcs'], 'category': ['Lace', 'Hook and eye']})
        for master, codes in away.items():
            MASTERS[master].objects.filter(code__in=codes).delete()
        self.assertEqual(sorted(Item.objects.values_list('code', flat=True)), ['i5', 'item-0001'])
        self.assertEqual(find()[0], {m: [] for m in MASTERS})


class SameListTests(TestCase):
    def test_the_screens_and_the_tables_have_the_same_masters(self):
        """A new master or field must be added on both sides."""
        from .views import fields_of
        source = Path(__file__).resolve().parents[2] / 'frontend/src'
        sheets = re.search(r'SHEETS = \[(.*?)\]', (source / 'navigation/modules.ts').read_text())[1]
        self.assertEqual(sorted(re.findall(r"'(\w+)'", sheets)), sorted(MASTERS))
        text = (source / 'domain/masters.ts').read_text() + (source / 'domain/vendor.ts').read_text()
        self.assertEqual(sorted(PAGES), sorted(['/po', '/vendor-price', *(f'/store/{p}' for p in ('gate', 'mr', 'qc', 'rejected', 'stock', 'ledger', 'issue', 'scan', 'return')), *(f'/masters/{m}' for m in MASTERS)]))
        tabs = dict(re.findall(r"masters\('([^']+)', '([^']+)'\)", (source / 'navigation/modules.ts').read_text()))
        for page, (tab, sub_tab, sheet) in PAGES.items():
            if not page.startswith('/masters/'):
                whole_tab = re.search(rf"\n  {{ name: '{tab}', subs: \[.*?\n  \]", (source / 'navigation/modules.ts').read_text(), re.S)[0]
                self.assertRegex(whole_tab, rf"(?s)sub\('{sub_tab}',(?:(?!sub\().)*page\('{page}', '{re.escape(sheet)}'")
                continue
            key = page.split('/')[-1]
            self.assertIn(key, tabs[sub_tab].split())
            self.assertRegex(text, rf"('{key}', '\w+', '|key: '{key}', no: '\w+', name: '){re.escape(sheet)}'")
        for sizes in SIZES.values():
            self.assertIn(' '.join(sizes), text)
        for master, model in MASTERS.items():
            for f in fields_of(model):
                self.assertRegex(text, rf"['\"]{f.name}['\"]", f'{master}.{f.name}')
