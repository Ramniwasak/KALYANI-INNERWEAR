import hashlib
import stat
import tempfile
import time
from pathlib import Path
from unittest.mock import patch

from django.conf import settings
from django.contrib.auth import get_user_model
from django.test import Client, TestCase, override_settings

from . import outside

LINK = 'https://some-four-word-name.trycloudflare.com'
# Prints what the real program prints, then stays
FAKE = f'''#!/bin/sh
echo "INF Requesting new quick Tunnel on trycloudflare.com... https://api.trycloudflare.com"
echo "INF |  {LINK}  |"
echo "INF Registered tunnel connection connIndex=0"
exec sleep 60
'''


@override_settings(LAPTOP=True, ALLOWED_HOSTS=['localhost', '127.0.0.1'])
class OutsideTest(TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.addCleanup(outside.tunnel.stop)
        self.program(folder.name, FAKE)
        make = get_user_model().objects
        self.admin = make.create(username='boss', is_superuser=True)
        self.admin.set_password('long-word-77')
        self.admin.save()
        self.other = make.create(username='other')
        self.here = Client(HTTP_HOST='127.0.0.1')
        self.here.force_login(self.admin)

    def program(self, folder, text):
        path = Path(folder) / f'cloudflared-{outside.VERSION}.exe'
        path.write_text(text)
        path.chmod(path.stat().st_mode | stat.S_IEXEC)
        for change in (patch.object(outside, 'SHA256', hashlib.sha256(text.encode()).hexdigest()),
                       override_settings(OUTSIDE_FOLDER=Path(folder))):
            change.__enter__()
            self.addCleanup(change.__exit__, None, None, None)

    def turn(self, on):
        return self.here.put('/api/outside', {'on': on}, 'application/json')

    def wait(self, state):
        for _ in range(100):
            now = self.here.get('/api/outside').json()
            if now['state'] == state:
                return now
            time.sleep(0.05)
        self.fail(now)

    def test_on_login_off(self):
        host = LINK[8:]
        phone = Client(HTTP_HOST=host, enforce_csrf_checks=True)
        self.assertEqual(phone.get('/api/me', secure=True).status_code, 400)
        self.assertEqual(self.turn(True).status_code, 200)
        self.assertEqual(self.wait('on')['link'], LINK)

        self.assertEqual(phone.get('/api/me')['Location'], LINK + '/')
        self.assertEqual(phone.get('/api/me', secure=True).json()['user'], None)
        self.assertEqual(phone.get('/api/users', secure=True).status_code, 403)
        said = phone.post('/api/login', {'user': 'boss', 'password': 'long-word-77'}, 'application/json', secure=True,
                          HTTP_ORIGIN=LINK, HTTP_X_CSRFTOKEN=phone.cookies['csrftoken'].value)
        self.assertEqual((said.status_code, said.json()['user']), (200, 'boss'))
        self.assertTrue(said.cookies['sessionid']['secure'])
        self.assertFalse(self.here.get('/api/me').cookies['csrftoken']['secure'])

        process = outside.tunnel.process
        self.assertEqual(self.turn(False).json(), {'state': 'off', 'link': '', 'error': ''})
        process.wait(5)
        self.assertEqual(phone.get('/api/me', secure=True).status_code, 400)
        self.assertEqual(settings.ALLOWED_HOSTS, ['localhost', '127.0.0.1'])

    def test_only_the_main_admin(self):
        self.here.force_login(self.other)
        self.assertEqual(self.here.get('/api/outside').status_code, 403)
        self.assertEqual(self.turn(True).status_code, 403)
        self.assertEqual(outside.tunnel.state, 'off')

    def test_says_when_it_stops(self):
        with tempfile.TemporaryDirectory() as folder:
            self.program(folder, '#!/bin/sh\necho "ERR no network"\n')
            self.turn(True)
            self.assertIn('no network', self.wait('off')['error'])

    def test_a_changed_program_is_not_started(self):
        with patch.object(outside, 'SHA256', 'x'), patch('urllib.request.urlopen') as web:
            web.return_value.__enter__.return_value.read.return_value = b'other'
            self.turn(True)
            self.assertIn('complete', self.wait('off')['error'])
