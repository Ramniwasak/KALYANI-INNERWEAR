import re
import smtplib
import ssl
import tempfile
import time
from pathlib import Path
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.contrib.auth.hashers import make_password
from django.core import mail
from django.core.cache import cache
from django.test import Client, TestCase, override_settings

from masters.models import Vendor

from .base import Refused, mobile
from .mail import LoginCut, Plain, WrongAddress
from .models import UserRight
from .vendors import new_password, people

GOOD = 'green river 42'
VENDOR = {'name': 'Stitch', 'type': 'Stitching', 'phone': '98765 43210', 'email': 'stitch@gmail.com',
          'c1Name': 'Asha', 'c1Phone': '9811111111', 'c1Role': 'Manager'}


class VendorLoginTests(TestCase):
    def setUp(self):
        cache.clear()
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.file = Path(folder.name) / 'mail.json'
        change = override_settings(MAIL_FILE=self.file, SECURE_SSL_REDIRECT=False)
        change.enable()
        self.addCleanup(change.disable)
        self.boss = Client()
        self.boss.force_login(get_user_model().objects.create_superuser('boss', password=GOOD))

    def send(self, path, body=None, client=None, method='post'):
        r = getattr(client or self.client, method)('/api/' + path, body, content_type='application/json')
        return r.status_code, r.json()

    def make(self, **more):
        self.assertEqual(self.send('mail', {'address': 'Office@gmail.com', 'password': 'abcd efgh ijkl mnop'}, self.boss, 'put')[0], 200)
        code, data = self.send('masters/vendor', {'rows': [VENDOR | more], 'share': ['vendor']}, self.boss)
        self.assertEqual((code, [p['mailed'] for p in data['mail']['people']]), (200, [True]), data)
        return re.search(r'Password: (\S+)', mail.outbox[-1].body)[1]

    def first(self, password, user='9876543210'):
        return self.send('login', {'user': user, 'password': password})

    def otp(self):
        return re.search(r'OTP is (\d{6})', mail.outbox[-1].body)[1]

    def enter(self, password):
        ticket = self.first(password)[1]['otp']
        return self.send('login/otp', {'otp': ticket, 'code': self.otp()})

    def test_password_then_otp_then_only_the_own_page(self):
        password = self.make()
        self.assertEqual((mail.outbox[-1].to, 'Office' in mail.outbox[-1].from_email), (['stitch@gmail.com'], False))
        self.assertNotIn(password, Vendor.objects.get().password)
        code, data = self.first(password, '+91 98765-43210')
        self.assertEqual((code, data['sentTo'], set(data)), (200, 'st***@gmail.com', {'otp', 'sentTo'}))
        self.assertIsNone(self.send('me', method='get')[1]['user'])  # the password alone opens nothing
        code, me = self.send('login/otp', {'otp': data['otp'], 'code': f' {self.otp()} '})
        self.assertEqual((code, me['vendor']['id'], me['rights'], me['admin']), (200, 'V001', {}, False))
        self.assertEqual(self.send('me', method='get')[1], me)
        for path, method in [('masters', 'get'), ('orders', 'get'), ('users', 'get'), ('mail', 'get'), ('masters/vendor/password', 'post')]:
            self.assertEqual(self.send(path, {} if method == 'post' else None, method=method)[0], 403, path)
        self.assertEqual(self.send('login/otp', {'otp': data['otp'], 'code': self.otp()}, Client())[0], 400)  # once only
        self.assertEqual(self.send('logout', {})[0], 200)
        self.assertIsNone(self.send('me', method='get')[1]['user'])

    def test_wrong_otps_and_old_otps_do_not_open(self):
        password = self.make()
        ticket = self.first(password)[1]['otp']
        right = self.otp()
        wrong = '000000' if right != '000000' else '111111'
        for _ in range(5):
            self.assertEqual(self.send('login/otp', {'otp': ticket, 'code': wrong})[0], 400)
        self.assertEqual(self.send('login/otp', {'otp': ticket, 'code': right})[0], 400)
        ticket = self.first(password)[1]['otp']
        with patch('accounts.vendors.time.time', return_value=time.time() + 601):
            self.assertEqual(self.send('login/otp', {'otp': ticket, 'code': self.otp()})[0], 400)
        self.assertEqual(self.send('login/otp', {'otp': 'x', 'code': 'é'})[0], 400)

    def test_another_otp_ends_the_first_and_there_is_a_limit(self):
        password = self.make()
        ticket = self.first(password)[1]['otp']
        first = self.otp()
        self.assertEqual(self.send('login/again', {'otp': ticket})[0], 429)
        with patch('accounts.vendors.GAP', 0):
            code, data = self.send('login/again', {'otp': ticket})
        self.assertEqual(code, 200)
        self.assertEqual(self.send('login/otp', {'otp': ticket, 'code': first})[0], 400)
        self.assertEqual(self.send('login/otp', {'otp': data['otp'], 'code': self.otp()})[0], 200)
        answers = [self.first(password)[0] for _ in range(4)]
        self.assertEqual(answers, [200, 200, 200, 429])

    def test_password_guessing_is_stopped(self):
        password = self.make()
        self.assertEqual(self.first('wrong'), self.first('wrong', '9000000000'))
        for _ in range(7):
            self.first('wrong')
        self.assertEqual(self.first(password)[0], 429)

    def test_vendor_changes_the_password_and_a_new_one_ends_open_logins(self):
        password = self.make()
        self.enter(password)
        self.assertEqual(self.send('vendor/password', {'old': 'wrong', 'new': GOOD})[0], 400)
        self.assertEqual(self.send('vendor/password', {'old': password, 'new': '123'})[0], 400)
        self.assertEqual(self.send('vendor/password', {'old': password, 'new': GOOD})[0], 200)
        self.assertEqual(self.send('me', method='get')[1]['user'], '9876543210')
        self.assertEqual((self.first(password)[0], self.first(GOOD)[0]), (400, 200))
        code, data = self.send('masters/vendor/password', {'id': 'V001', 'share': ['vendor']}, self.boss)
        [one] = data['mail']['people']
        self.assertEqual((code, one['email'], one['mailed'], one['to']), (200, 'stitch@gmail.com', True, '919876543210'))
        self.assertEqual(one['text'], mail.outbox[-1].body.strip())
        self.assertIsNone(self.send('me', method='get')[1]['user'])
        self.assertEqual(self.first(GOOD)[0], 400)

    def test_each_person_has_an_own_login(self):
        first = self.make(c2Name='Bina', c2Phone='9822222222', ownerName='Ravi', ownerPhone='9833333333', ownerEmail='ravi@gmail.com', c1Email='asha@gmail.com')

        def share(*keys, **body):
            mail.outbox.clear()
            code, data = self.send('masters/vendor/password', {'id': 'V001', **({'share': list(keys)} if keys else {}), **body}, self.boss)
            return code, data.get('mail', {}).get('people') or data['message']
        code, got = share('owner', 'c2')
        self.assertEqual((code, [(p['who'], p['name'], p['to'], p['mailed'], p['problem']) for p in got]),
                         (200, [('Coordinator 2', 'Bina', '919822222222', False, ''), ('Owner', 'Ravi', '919833333333', True, '')]))
        self.assertEqual([m.to for m in mail.outbox], [['ravi@gmail.com']])
        bina, ravi = (re.search(r'Password: (\S+)', p['text'])[1] for p in got)
        self.assertIn('User name: 9822222222', got[0]['text'])
        self.assertEqual(self.first(first)[0], 200)  # the vendor keeps the own password
        self.assertEqual(self.first(ravi)[0], 400)
        self.assertEqual(self.first(bina, '9822222222')[1]['sentTo'], 'st***@gmail.com')  # no Gmail: the OTP goes to the vendor
        ticket = self.first(ravi, '9833333333')[1]
        self.assertEqual((ticket['sentTo'], mail.outbox[-1].to), ('ra***@gmail.com', ['ravi@gmail.com']))
        code, me = self.send('login/otp', {'otp': ticket['otp'], 'code': self.otp()})
        self.assertEqual((code, me['user'], me['vendor']['id'], me['vendor']['person'], me['vendor']['who']), (200, '9833333333', 'V001', 'Ravi', 'Owner'))
        self.assertEqual(self.send('masters', method='get')[0], 403)
        self.assertEqual(self.send('vendor/password', {'old': ravi, 'new': GOOD})[0], 200)
        self.assertEqual([self.first(GOOD, u)[0] for u in ('9833333333', '9876543210', '9822222222')], [200, 400, 400])
        row = self.send('masters', client=self.boss, method='get')[1]['masters']['vendor'][0]
        self.assertEqual(row['logins'], 'vendor,c2,owner')
        self.assertFalse(any('assword' in k and k != 'passwordSent' for k in row))
        # Another person in that place must not have the old login, and an open one ends
        code, data = self.send('masters/vendor', {'rows': [row | {'ownerName': 'New', 'ownerPhone': '9844444444'}]}, self.boss)
        self.assertEqual((code, data['rows'][0]['logins']), (200, 'vendor,c2'))
        self.assertIsNone(self.send('me', method='get')[1]['user'])
        self.assertEqual([self.first(GOOD, u)[0] for u in ('9833333333', '9844444444')], [400, 400])
        self.assertEqual(len(share()[1]), 4)  # without a choice, all
        for keys in [('c3',), ('boss',), ({},)]:
            self.assertEqual(share(*keys)[0], 400)
        self.assertEqual(share(share=[])[0], 400)

    def test_a_mail_that_does_not_go(self):
        self.make(ownerName='Ravi', ownerPhone='9833333333', ownerEmail='ravi@gmail.com', c1Email='asha@gmail.com')
        old = Vendor.objects.get().password

        def share(*keys):
            code, data = self.send('masters/vendor/password', {'id': 'V001', 'share': list(keys)}, self.boss)
            return code, data.get('mail', {}).get('people') or data['message']
        with patch('accounts.vendors.send', side_effect=WrongAddress('no such address')):
            self.assertEqual(share('vendor', 'c1'), (400, 'no such address'))
        self.assertEqual(Vendor.objects.get().password, old)
        with patch('accounts.vendors.send', side_effect=[WrongAddress('no such address'), None]):
            self.assertEqual([(p['mailed'], p['problem']) for p in share('vendor', 'owner')[1]], [(False, 'no such address'), (True, '')])
        with patch('accounts.vendors.send', side_effect=[None, Refused('no internet')]) as tried:
            self.assertEqual([p['mailed'] for p in share('vendor', 'c1', 'owner')[1]], [True, False, False])
            self.assertEqual(tried.call_count, 2)

    def test_one_mobile_number_two_places(self):
        self.make(ownerName='Ravi', ownerPhone='9876543210')  # the owner is the vendor
        other = VENDOR | {'name': 'Second', 'phone': '9855555555'}  # Asha is with this one too
        self.assertEqual(self.send('masters/vendor', {'rows': [other], 'share': ['c1']}, self.boss)[0], 200)
        [p] = self.send('masters/vendor/password', {'id': 'V001', 'share': ['c1']}, self.boss)[1]['mail']['people']
        two = Vendor.objects.get(code='V001')
        self.assertEqual([x.who for x in people(two).values()], ['Vendor, Owner', 'Coordinator 1'])
        password = re.search(r'Password: (\S+)', p['text'])[1]
        ticket = self.first(password, '9811111111')[1]['otp']
        me = self.send('login/otp', {'otp': ticket, 'code': self.otp()})[1]
        self.assertEqual((me['vendor']['id'], me['vendor']['person']), ('V001', 'Asha'))
        Vendor.objects.filter(code='V002').update(c1Password=make_password(GOOD))
        self.assertIn('another vendor', self.send('vendor/password', {'old': password, 'new': GOOD})[1]['message'])

    def test_vendor_is_saved_when_the_mail_does_not_go(self):
        code, data = self.send('masters/vendor', {'rows': [VENDOR], 'share': ['vendor', 'c1']}, self.boss)
        self.assertEqual((code, data['rows'][0]['passwordSent']), (200, ''))
        self.assertIn('not set yet', data['mail']['problem'])
        with patch('django.core.mail.backends.locmem.EmailBackend.open', side_effect=smtplib.SMTPAuthenticationError(535, b'no')):
            code, data = self.send('mail', {'address': 'a@gmail.com', 'password': 'abcd efgh ijkl mnop'}, self.boss, 'put')
        self.assertEqual((code, self.file.exists()), (400, False))
        self.assertIn('It is not your normal', self.send('mail', {'address': 'a@gmail.com', 'password': GOOD}, self.boss, 'put')[1]['message'])

    def test_only_one_login_try_so_that_the_answer_of_gmail_is_kept(self):
        smtp = Plain()
        with patch.object(smtp, 'ehlo_or_helo_if_needed'), patch.object(smtp, 'docmd', return_value=(535, b'no')) as asked:
            with self.assertRaises(smtplib.SMTPAuthenticationError):
                smtp.login('a@gmail.com', 'x')
            self.assertEqual(asked.call_count, 1)
            asked.side_effect = smtplib.SMTPServerDisconnected('closed')
            with self.assertRaises(LoginCut):
                smtp.login('a@gmail.com', 'x')

    def test_the_real_reason_is_shown_and_a_second_way_is_tried(self):
        failing = 'django.core.mail.backends.locmem.EmailBackend.open'
        body = {'address': 'a@gmail.com', 'password': 'abcd efgh ijkl mnop'}
        with patch(failing, side_effect=[TimeoutError(), None]):
            self.assertEqual(self.send('mail', body, self.boss, 'put')[0], 200)
        for error, net, words in [(TimeoutError(), True, 'may block it'), (TimeoutError(), False, 'no internet'),
                                  (ssl.SSLCertVerificationError('x'), True, 'antivirus'), (smtplib.SMTPServerDisconnected('x'), True, 'may block it'),
                                  (smtplib.SMTPResponseException(454, b'Too many\nlogins'), True, 'It says: 454 Too many logins')]:
            with patch(failing, side_effect=error), patch('accounts.mail.internet', return_value=net):
                code, data = self.send('mail', body, self.boss, 'put')
            self.assertEqual(code, 400)
            self.assertIn(words, data['message'])

    def test_rights(self):
        self.make()
        self.assertEqual(self.send('mail', client=self.boss, method='get')[1]['address'], 'office@gmail.com')
        staff = Client()
        staff.force_login(get_user_model().objects.create_user('meena', password=GOOD))
        self.assertEqual(self.send('mail', client=staff, method='get')[0], 403)
        self.assertEqual(self.send('masters/vendor/password', {'id': 'V001'}, staff)[0], 400)
        self.assertEqual(UserRight.objects.count(), 0)
        self.assertEqual(self.send('users', {'name': '9876543210', 'password': GOOD}, self.boss)[0], 400)

    def test_a_vendor_login_does_not_mix_with_a_user_login(self):
        password = self.make()
        self.send('login', {'user': 'boss', 'password': GOOD})
        self.enter(password)
        self.assertEqual(self.send('users', method='get')[0], 403)
        self.send('login', {'user': 'boss', 'password': GOOD})
        self.assertNotIn('vendor', self.client.session)

    def test_csrf_is_needed(self):
        strict = Client(enforce_csrf_checks=True)
        for path in ('login/otp', 'login/again', 'vendor/password', 'logout'):
            self.assertEqual(strict.post('/api/' + path, {}, content_type='application/json').status_code, 403)

    def test_numbers_and_passwords(self):
        self.assertEqual([mobile(x) for x in ('9876543210', '+91 98765 43210', '098765-43210', '12345', '1234567890', 'ram', None)],
                         ['9876543210'] * 3 + [''] * 4)
        for _ in range(50):
            p = new_password()
            self.assertTrue(len(p) == 12 and all(re.search(k, p) for k in ('[A-Z]', '[a-z]', '[0-9]', '[^A-Za-z0-9]')))
