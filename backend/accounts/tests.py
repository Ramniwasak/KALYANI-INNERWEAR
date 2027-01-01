import os
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.core.management import CommandError, call_command
from django.test import Client, TestCase, override_settings

from .models import UserRight
from .rights import PAGES

User = get_user_model()
GOOD = 'green river 42'


@override_settings(SECURE_SSL_REDIRECT=False)
class LoginTests(TestCase):
    def setUp(self):
        cache.clear()
        self.admin = User.objects.create_superuser('boss', password=GOOD)
        self.staff = User.objects.create_user('meena', password=GOOD)

    def send(self, method, path, body=None, client=None):
        r = getattr(client or self.client, method)('/api/' + path, body, content_type='application/json')
        return r.status_code, r.json()

    def login(self, name, password=GOOD, client=None):
        return self.send('post', 'login', {'user': name, 'password': password}, client)

    def test_nothing_opens_without_login(self):
        self.assertEqual(self.send('get', 'me'), (200, {'user': None, 'admin': False, 'rights': {}}))
        self.assertEqual(self.send('get', 'users')[0], 403)
        self.assertEqual(self.send('post', 'users', {'name': 'x', 'password': GOOD})[0], 403)
        self.assertEqual(self.send('patch', f'users/{self.staff.pk}', {'active': False})[0], 403)
        self.assertEqual(self.send('post', 'logout', {})[0], 403)

    def test_login_and_logout(self):
        self.assertEqual(self.login(' Meena '), (200, {'user': 'meena', 'admin': False, 'rights': {}}))
        self.assertEqual(self.send('get', 'me')[1]['user'], 'meena')
        self.assertEqual(self.send('post', 'logout', {})[0], 200)
        self.assertIsNone(self.send('get', 'me')[1]['user'])

    def test_wrong_login_gives_one_answer_for_all(self):
        self.staff.is_active = False
        self.staff.save()
        answers = [self.login('boss', 'wrong'), self.login('nobody'), self.login('meena')]
        self.assertEqual(answers, [(400, {'message': 'User name or password is wrong.'})] * 3)

    def test_guessing_is_stopped(self):
        for _ in range(8):
            self.assertEqual(self.login('meena', 'wrong')[0], 400)
        self.assertEqual(self.login('meena')[0], 429)
        self.assertEqual(self.login('boss')[0], 200)

    def test_another_way_to_write_a_name_gives_no_new_tries(self):
        """MySQL finds the same user for both names."""
        for _ in range(8):
            self.assertEqual(self.login('boss', 'wrong')[0], 400)
        if User.objects.filter(username='böss').exists():
            self.assertEqual(self.login('böss', 'wrong')[0], 429)

    def test_login_needs_csrf(self):
        strict = Client(enforce_csrf_checks=True)
        self.assertEqual(strict.post('/api/login', {'user': 'boss', 'password': GOOD}, content_type='application/json').status_code, 403)
        strict.get('/api/me')
        token = strict.cookies['csrftoken'].value
        r = strict.post('/api/login', {'user': 'boss', 'password': GOOD}, content_type='application/json', headers={'X-CSRFToken': token})
        self.assertEqual(r.status_code, 200)

    def test_only_admin_manages_users(self):
        self.login('meena')
        self.assertEqual(self.send('get', 'users')[0], 403)
        self.assertEqual(self.send('post', 'users', {'name': 'x', 'password': GOOD})[0], 403)
        self.assertEqual(self.send('patch', f'users/{self.admin.pk}', {'password': GOOD})[0], 403)

    def test_admin_adds_a_user(self):
        self.login('boss')
        code, made = self.send('post', 'users', {'name': 'Ravi', 'password': GOOD, 'admin': True})
        self.assertEqual((code, made['name'], made['admin']), (201, 'ravi', False))
        self.assertEqual(self.login('ravi', client=Client())[0], 200)
        for name, password in [('RAVI', GOOD), ('two words', GOOD), ('', GOOD), ('new', 'short'), ('new', '1234567890')]:
            self.assertEqual(self.send('post', 'users', {'name': name, 'password': password})[0], 400)
        self.assertEqual(User.objects.count(), 3)

    def test_turning_off_ends_the_open_login(self):
        other = Client()
        self.login('meena', client=other)
        self.login('boss')
        self.assertEqual(self.send('patch', f'users/{self.staff.pk}', {'active': False})[0], 200)
        self.assertIsNone(self.send('get', 'me', client=other)[1]['user'])
        self.assertEqual(self.send('patch', f'users/{self.admin.pk}', {'active': False})[0], 400)

    def test_new_password_ends_old_logins_but_not_my_own(self):
        other = Client()
        self.login('meena', client=other)
        self.login('boss')
        for user in (self.staff, self.admin):
            self.assertEqual(self.send('patch', f'users/{user.pk}', {'password': 'blue river 43'})[0], 200)
        self.assertIsNone(self.send('get', 'me', client=other)[1]['user'])
        self.assertEqual(self.send('get', 'me')[1]['user'], 'boss')
        self.assertEqual(self.login('meena', client=other)[0], 400)
        self.assertEqual(self.login('meena', 'blue river 43', other)[0], 200)

    def give(self, user, **rights):
        return self.send('put', f'users/{user.pk}/rights', {'rights': {f'/masters/{k}': v.split() for k, v in rights.items()}})

    def test_main_admin_gives_rights(self):
        self.login('boss')
        code, data = self.give(self.staff, vendor='add', colour='view', cup='admin')
        want = {'/masters/vendor': ['view', 'add'], '/masters/colour': ['view'], '/masters/cup': ['view', 'add', 'update', 'delete', 'admin']}
        self.assertEqual((code, data['rights']), (200, want))
        line = UserRight.objects.get(page='/masters/vendor')
        self.assertEqual((line.user, line.tab, line.sub_tab, line.sheet, line.can_add, line.can_delete, line.saved_by), ('meena', 'Masters', 'General', 'Vendor', True, False, 'boss'))
        self.give(self.staff, colour='')  # only this page changes
        del want['/masters/colour']
        self.assertEqual(self.send('get', 'users')[1]['users'][1]['rights'], want)
        self.assertEqual(self.login('meena', client=Client())[1]['rights'], want)
        self.assertEqual(len(self.send('get', 'me')[1]['rights']), len(PAGES))
        for user, rights in ((self.admin, {'cup': ''}), (self.staff, {'nothing': 'view'}), (self.staff, {'cup': 'fly'})):
            self.assertEqual(self.give(user, **rights)[0], 400)
        self.assertEqual(self.send('put', f'users/{self.staff.pk}/rights', {'rights': 'x'})[0], 400)

    def test_admin_of_one_sheet(self):
        ravi, other = (User.objects.create_user(n, password=GOOD) for n in ('ravi', 'sita'))
        self.login('boss')
        self.give(self.staff, vendor='admin', colour='view')
        self.give(ravi, unit='view', vendor='view')
        self.give(other, vendor='admin')
        self.login('meena')
        code, data = self.send('get', 'users')
        self.assertEqual((code, data['pages'], [u['name'] for u in data['users']]), (200, ['/masters/vendor'], ['ravi', 'sita']))
        self.assertEqual(data['users'][0]['rights'], {'/masters/vendor': ['view']})  # nothing about unit
        self.assertEqual(self.give(ravi, vendor='view delete')[1]['rights'], {'/masters/vendor': ['view', 'delete']})
        for user, rights in ((ravi, {'colour': 'view'}), (ravi, {'vendor': '', 'unit': ''}), (ravi, {'vendor': 'admin'}), (other, {'vendor': 'view'}), (self.staff, {'vendor': 'view'}), (self.admin, {'vendor': 'view'})):
            self.assertEqual(self.give(user, **rights)[0], 400, rights)
        self.assertEqual(UserRight.objects.filter(user='ravi').count(), 2)
        self.assertEqual(self.send('post', 'users', {'name': 'x', 'password': GOOD})[0], 403)
        self.assertEqual(self.send('patch', f'users/{ravi.pk}', {'password': GOOD})[0], 403)
        self.login('ravi')
        self.assertEqual(self.send('get', 'users')[0], 403)
        self.assertEqual(self.give(other, vendor='')[0], 403)

    def test_setup_admin(self):
        User.objects.all().delete()
        with patch.dict(os.environ, {'ADMIN_USER': 'Ram', 'ADMIN_PASSWORD': '123'}), self.assertRaises(CommandError):
            call_command('setup_admin')
        with patch.dict(os.environ, {'ADMIN_USER': 'Ram', 'ADMIN_PASSWORD': GOOD}):
            call_command('setup_admin', verbosity=0)
            call_command('setup_admin', verbosity=0)
        self.assertEqual(User.objects.get().username, 'ram')
        self.assertTrue(User.objects.get().is_superuser)


WEB = 'https://pages.example'


@override_settings(SECURE_SSL_REDIRECT=False, WEB_ORIGIN=WEB)
class WebPageTests(TestCase):
    def setUp(self):
        cache.clear()
        User.objects.create_superuser('boss', password=GOOD)

    def ask(self, method, path, body=None, key='', origin=WEB):
        headers = {'Origin': origin, **({'Authorization': 'Login ' + key} if key else {})}
        return getattr(Client(enforce_csrf_checks=True), method)('/api/' + path, body, content_type='application/json', headers=headers)

    def login(self):
        return self.ask('post', 'login', {'user': 'boss', 'password': GOOD})

    def test_login_with_a_key_and_no_cookie(self):
        r = self.login()
        self.assertEqual((r.status_code, r['Access-Control-Allow-Origin'], len(r.cookies)), (200, WEB, 0))
        key = r['X-Login']
        self.assertEqual(self.ask('get', 'me', key=key).json()['user'], 'boss')
        self.assertEqual(self.ask('post', 'users', {'name': 'ravi', 'password': GOOD}, key).status_code, 201)
        self.assertEqual(self.ask('post', 'logout', {}, key).status_code, 200)
        self.assertIsNone(self.ask('get', 'me', key=key).json()['user'])

    def test_nothing_opens_without_the_key(self):
        self.login()
        for key in ('', 'wrong'):
            self.assertIsNone(self.ask('get', 'me', key=key).json()['user'])
            self.assertEqual(self.ask('get', 'users', key=key).status_code, 403)
        r = self.ask('post', 'login', {'user': 'boss', 'password': 'wrong'})
        self.assertEqual((r.status_code, 'X-Login' in r), (400, False))

    def test_another_site_gets_nothing(self):
        key = self.login()['X-Login']
        for origin in ('https://evil.example', 'null', WEB + '.evil.example'):
            r = self.ask('get', 'me', key=key, origin=origin)
            self.assertIsNone(r.json()['user'])
            self.assertNotIn('Access-Control-Allow-Origin', r)
            self.assertEqual(self.ask('post', 'login', {'user': 'boss', 'password': GOOD}, origin=origin).status_code, 403)

    def test_the_browser_may_ask_first(self):
        r = self.ask('options', 'login')
        self.assertEqual((r.status_code, r['Access-Control-Allow-Origin']), (204, WEB))
        self.assertIn('authorization', r['Access-Control-Allow-Headers'])

    @override_settings(WEB_ORIGIN='')
    def test_off_when_no_page_is_set(self):
        self.assertNotIn('Access-Control-Allow-Origin', self.ask('options', 'login', origin=WEB))
        self.assertNotIn('Access-Control-Allow-Origin', self.ask('get', 'me', origin=''))
