import json
import tempfile
import time
from pathlib import Path
from unittest.mock import MagicMock, patch

from django.conf import settings
from django.contrib.auth import get_user_model
from django.test import Client, TestCase, override_settings

from . import outside

HOST = 'calm-fox-1.ngrok-free.dev'
LINK = 'https://' + HOST
TOKEN = '2abcDEF_' + 'x' * 30


@override_settings(LAPTOP=True, ALLOWED_HOSTS=['localhost', '127.0.0.1'])
class OutsideTest(TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        change = override_settings(OUTSIDE_FOLDER=Path(folder.name) / 'link')
        change.enable()
        self.addCleanup(change.disable)
        self.ngrok = MagicMock()
        self.ngrok.forward.return_value.url.return_value = LINK
        self.addCleanup(patch.stopall)
        patch.object(outside, 'library', return_value=self.ngrok).start()
        patch.object(outside, 'GAP', 0.01).start()
        self.opens = patch.object(outside, 'opens', return_value=True).start()
        self.tunnel = self.new_server()
        make = get_user_model().objects
        self.admin = make.create(username='boss', is_superuser=True)
        self.admin.set_password('long-word-77')
        self.admin.save()
        self.other = make.create(username='other')
        self.here = Client(HTTP_HOST='127.0.0.1')
        self.here.force_login(self.admin)

    def new_server(self):
        tunnel = outside.Tunnel()
        patch.object(outside, 'tunnel', tunnel).start()
        self.addCleanup(tunnel.stop)
        return tunnel

    def put(self, **body):
        return self.here.put('/api/outside', body, 'application/json')

    def wait(self, state):
        for _ in range(100):
            now = self.here.get('/api/outside').json()
            if now['state'] == state:
                return now
            time.sleep(0.02)
        self.fail(now)

    def test_on_login_off(self):
        phone = Client(HTTP_HOST=HOST, enforce_csrf_checks=True)
        self.assertEqual(phone.get('/api/me', secure=True).status_code, 400)
        self.assertEqual(self.put(on=True).json()['message'], 'Save the ngrok token first.')
        said = self.put(token=f'ngrok config add-authtoken {TOKEN}')
        self.assertEqual(said.status_code, 200)
        self.assertNotIn(TOKEN, said.content.decode())
        self.assertEqual(self.wait('on')['link'], LINK)
        self.assertEqual(self.ngrok.forward.call_args.kwargs, {'authtoken': TOKEN, 'compression': True})

        self.assertEqual(phone.get('/api/me')['Location'], LINK + '/')
        self.assertEqual(phone.get('/api/me', secure=True).json()['user'], None)
        self.assertEqual(phone.get('/api/users', secure=True).status_code, 403)
        said = phone.post('/api/login', {'user': 'boss', 'password': 'long-word-77'}, 'application/json', secure=True,
                          HTTP_ORIGIN=LINK, HTTP_X_CSRFTOKEN=phone.cookies['csrftoken'].value)
        self.assertEqual((said.status_code, said.json()['user']), (200, 'boss'))
        self.assertTrue(said.cookies['sessionid']['secure'])
        self.assertFalse(self.here.get('/api/me').cookies['csrftoken']['secure'])

        self.assertEqual(self.put(on=False).json()['state'], 'off')
        self.ngrok.disconnect.assert_called_once_with(LINK)
        self.assertEqual(phone.get('/api/me', secure=True).status_code, 400)
        self.assertEqual(settings.ALLOWED_HOSTS, ['localhost', '127.0.0.1'])

    def test_the_same_link_after_a_restart_only_when_it_was_on(self):
        self.assertIsNone(self.new_server().resume())
        self.put(token=TOKEN)
        self.wait('on')
        settings.ALLOWED_HOSTS.remove(HOST)  # what a new server starts with
        self.assertEqual(self.new_server().resume(), HOST)
        self.assertEqual(self.wait('on')['link'], LINK)
        self.assertEqual(self.ngrok.forward.call_args.kwargs['domain'], HOST)
        self.put(on=False)
        self.assertIsNone(self.new_server().resume())
        self.assertEqual(self.wait('off')['domain'], HOST)

    def test_tries_again_when_the_internet_comes_later(self):
        works = self.ngrok.forward.return_value
        self.ngrok.forward.side_effect = [ValueError('failed to connect session', 'no tcp'), ValueError('ERR_NGROK_334 online'), works]
        self.put(token=TOKEN)
        self.assertEqual(self.wait('on')['error'], '')

    def test_says_what_is_wrong(self):
        for said, words, calls in (('ERR_NGROK_105 bad', 'does not accept this token', 1), ('ERR_NGROK_334 online', 'another laptop', 6),
                                   ('no tcp', 'Check the internet', 6), ('ERR_NGROK_320 not yours', 'ERR_NGROK_320', 1)):
            self.ngrok.forward.reset_mock()
            self.ngrok.forward.side_effect = ValueError('failed', said)
            self.put(token=TOKEN)
            self.assertIn(words, self.wait('off')['error'])
            self.assertEqual(self.ngrok.forward.call_count, calls)

    def test_says_when_the_link_does_not_open_here(self):
        self.opens.return_value = False
        self.put(token=TOKEN)
        self.assertEqual(self.wait('on')['note'], outside.NOT_HERE)

    def test_wrong_words(self):
        self.assertEqual((self.put(token='my token').status_code, self.put(token=TOKEN, domain='a b').status_code), (400, 400))
        self.assertEqual(outside.saved(), {})
        self.assertEqual(outside.clean_domain(f' {LINK}/ '), HOST)

    def test_only_the_main_admin(self):
        self.here.force_login(self.other)
        self.assertEqual(self.here.get('/api/outside').status_code, 403)
        self.assertEqual(self.put(token=TOKEN).status_code, 403)
        self.assertEqual(self.tunnel.state, 'off')


class LibraryTest(TestCase):
    def test_a_changed_program_is_not_used(self):
        with tempfile.TemporaryDirectory() as folder, override_settings(OUTSIDE_FOLDER=Path(folder)), patch('urllib.request.urlopen') as web:
            web.return_value.__enter__.return_value.read.return_value = json.dumps({}).encode()
            with self.assertRaisesMessage(OSError, 'complete'):
                outside.library()
            self.assertEqual(list(Path(folder).iterdir()), [])
