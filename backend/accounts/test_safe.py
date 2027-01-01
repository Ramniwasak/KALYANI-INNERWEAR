from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.test import Client, TestCase, override_settings

from masters.models import Colour

from . import base

User = get_user_model()
GOOD = 'green river 42'


@override_settings(SECURE_SSL_REDIRECT=False)
class SafeTests(TestCase):
    def setUp(self):
        cache.clear()
        self.boss = User.objects.create_superuser('boss', password=GOOD)

    def login(self, name, password=GOOD, client=None, **more):
        return (client or self.client).post('/api/login', {'user': name, 'password': password}, content_type='application/json', **more).status_code

    @override_settings(LAPTOP=True)
    def test_guessing_with_many_names_is_stopped_for_that_place_only(self):
        with patch('accounts.models.User.set_password'):  # only slow
            for n in range(40):
                self.assertEqual(self.login(f'name{n}', 'wrong', REMOTE_ADDR='203.0.113.9'), 400)
        self.assertEqual(self.login('boss', REMOTE_ADDR='203.0.113.9'), 429)
        self.assertEqual(self.login('boss', REMOTE_ADDR='203.0.113.10'), 200)

    @override_settings(LAPTOP=True)
    def test_right_passwords_never_stop_a_place(self):
        with patch('accounts.vendors.WRONG_FROM_ONE_PLACE', 3):
            self.assertEqual([self.login('boss') for _ in range(5)], [200] * 5)

    @override_settings(LAPTOP=True)
    def test_new_kind_of_address_counts_as_one_line(self):
        with patch('accounts.vendors.WRONG_FROM_ONE_PLACE', 2):
            self.assertEqual([self.login(f'x{n}', 'wrong', REMOTE_ADDR=f'2001:db8:1:2::{n}') for n in range(1, 4)], [400, 400, 429])
            self.assertEqual(self.login('boss', REMOTE_ADDR='2001:db8:1:3::1'), 200)

    def test_wrong_tries_do_not_end_other_logins(self):
        self.login('boss')
        cache.clear()  # the worst that a flood of tries could do
        self.assertEqual(self.client.get('/api/me').json()['user'], 'boss')

    def test_big_requests(self):
        big = {'user': 'boss', 'password': 'x' * 70_000}
        self.assertEqual(Client().post('/api/login', big, content_type='application/json').status_code, 413)
        self.login('boss')
        row = {'name': 'Pink', 'more': 'x' * 70_000}  # as big as a certificate
        self.assertEqual(self.client.post('/api/masters/colour', {'rows': [row]}, content_type='application/json').status_code, 200)

    def test_headers(self):
        r = self.client.get('/api/me')
        self.assertEqual(r['Cache-Control'], 'no-store')
        self.assertIn("frame-ancestors 'none'", r['Content-Security-Policy'])
        self.assertEqual(r['X-Content-Type-Options'], 'nosniff')

    @override_settings(APP_VERSION='31', ALLOWED_HOSTS=['*'])
    def test_version_is_told_only_on_the_laptop(self):
        self.assertEqual(self.client.get('/health', headers={'host': '127.0.0.1:8770'}).json(), {'ok': True, 'version': '31'})
        self.assertEqual(self.client.get('/health', headers={'host': 'kalyani.ngrok-free.app'}).json(), {'ok': True})

    def test_a_list_is_sent_again_only_when_something_changed(self):
        self.login('boss')
        for path, key in (('masters', 'masters'), ('orders', 'orders')):
            for kept in (None, (('items', 1),)):  # without and with the sums of MySQL
                base.KNOWN.clear()
                with patch('accounts.base.sums', return_value=kept) as sums:
                    first = self.client.get(f'/api/{path}').json()
                    self.assertIn(key, first)
                    ask = f'/api/{path}?have={first["tag"]}'
                    self.assertEqual(self.client.get(ask).json(), {'same': True, 'tag': first['tag']})
                    self.assertIn(key, self.client.get(f'/api/{path}?have=other').json())
                    if path == 'masters':
                        row = Colour.objects.create(code='001', name='Red', saved_by='boss', saved_on='2026-12-31T10:00:00Z')
                        sums.return_value = kept and (('items', 2),)
                        self.assertEqual(self.client.get(ask).json()['masters']['colour'][0]['name'], 'Red')
                        row.delete()

    def test_the_tag_of_one_person_does_not_hide_what_another_may_see(self):
        User.objects.create_user('meena', password=GOOD)
        staff = Client()
        self.login('meena', client=staff)
        self.login('boss')
        with patch('accounts.base.sums', return_value=(('items', 1),)):
            tag = staff.get('/api/masters').json()['tag']
            Colour.objects.create(code='001', name='Red', saved_by='boss', saved_on='2026-12-31T10:00:00Z')
            self.assertEqual(self.client.get(f'/api/masters?have={tag}').json()['masters']['colour'][0]['name'], 'Red')

    def test_long_answers_are_packed(self):
        self.login('boss')
        Colour.objects.bulk_create([Colour(code=f'{n:03}', name=f'Colour {n}', saved_by='boss', saved_on='2026-12-31T10:00:00Z') for n in range(20)])
        r = self.client.get('/api/masters', headers={'accept-encoding': 'gzip'})
        self.assertEqual(r['Content-Encoding'], 'gzip')
