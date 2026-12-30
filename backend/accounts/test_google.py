import base64
import json
import tempfile
import time
from pathlib import Path
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

from django.contrib.auth import get_user_model
from django.test import Client, TestCase, override_settings

from . import google
from .mail import send
from .base import Refused

FILE = json.dumps({'installed': {'client_id': '1-a.apps.googleusercontent.com', 'client_secret': 'made-up', 'token_uri': 'https://bad.example/'}})


def id_token(address):
    return 'x.' + base64.urlsafe_b64encode(json.dumps({'email': address}).encode()).decode().rstrip('=') + '.x'


class Fake:
    """Stands in for Google."""

    def __init__(self):
        self.mails, self.asked = [], []
        self.scope, self.problem = f'openid {google.MAY_SEND}', None

    def __call__(self, url, body, headers=None):
        self.asked.append((url, body))
        if url == google.SEND:
            if self.problem:
                problem, self.problem = self.problem, None
                raise problem
            self.mails.append((headers['Authorization'], body))
            return {'id': '1'}
        if b'grant_type=refresh_token' in body:
            return {'access_token': f'pass{len(self.asked)}', 'expires_in': 3600}
        return {'refresh_token': 'key', 'scope': self.scope, 'id_token': id_token('Office@Kalyani.example')}


@override_settings(LAPTOP=True, SECURE_SSL_REDIRECT=False)
class GoogleTests(TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.file = Path(folder.name) / 'mail.json'
        change = override_settings(MAIL_FILE=self.file)
        change.enable()
        self.addCleanup(change.disable)
        google.passes.clear()
        google.now.clear()
        google.now.update(state='off', error='')
        self.google = Fake()
        fake = patch('accounts.google.call', self.google)
        fake.start()
        self.addCleanup(fake.stop)
        self.boss = Client(HTTP_HOST='127.0.0.1:8770')
        self.boss.force_login(get_user_model().objects.create_superuser('boss', password='green river 42'))

    def api(self, method, path, body=None):
        r = getattr(self.boss, method)('/api/' + path, body, content_type='application/json')
        return r.status_code, r.json()

    def begin(self):
        self.assertEqual(self.api('put', 'mail/google', {'file': FILE})[0], 200)
        code, data = self.api('post', 'mail/google', {})
        self.assertEqual(code, 200)
        return {k: v[0] for k, v in parse_qs(urlsplit(data['go']).query).items()}

    def back(self, **query):
        return Client(HTTP_HOST='127.0.0.1:8770').get('/google', query).content.decode()  # the browser may have no login of ours

    def test_sign_in_then_mails_go_from_that_account(self):
        asked = self.begin()
        self.assertEqual(asked['redirect_uri'], 'http://127.0.0.1:8770/google')
        self.assertEqual(self.api('get', 'mail')[1]['signIn']['state'], 'waiting')
        self.assertIn('office@kalyani.example now sends', self.back(state=asked['state'], code='c'))
        data = self.api('get', 'mail')[1]
        self.assertEqual((data['address'], data['google'], data['signIn']['state']), ('office@kalyani.example', True, 'done'))
        self.assertNotIn('key', json.dumps(data))
        send('v@example.com', 'PO', 'Hello', pdf=('PO 1.pdf', b'%PDF-1'))
        key, mail = self.google.mails[-1]
        for words in (b'To: v@example.com', b'From: Kalyani <office@kalyani.example>', b'PO 1.pdf'):
            self.assertIn(words, mail)
        self.assertEqual(key, self.google.mails[0][0])  # one access token for both
        self.assertIn('is over', self.back(state=asked['state'], code='c'))  # only once

    def test_nothing_is_kept_when_the_sign_in_is_not_right(self):
        self.begin()
        self.assertIn('is over', self.back(state='guess', code='c'))
        self.assertIn('is over', self.back())
        self.assertEqual(self.api('get', 'mail')[1]['signIn']['state'], 'waiting')
        asked = self.begin()
        self.assertIn('did not allow', self.back(state=asked['state'], error='access_denied'))
        asked = self.begin()
        self.google.scope = 'openid'
        self.assertIn('tick the box', self.back(state=asked['state'], code='c'))
        self.assertIn('tick the box', self.api('get', 'mail')[1]['signIn']['error'])
        self.google.scope = google.MAY_SEND
        asked = self.begin()
        self.google.problem = google.Said(403, {'error': {'message': 'x', 'details': [{'reason': 'SERVICE_DISABLED'}]}})
        self.assertIn('Gmail API is not turned on', self.back(state=asked['state'], code='c'))
        asked = self.begin()
        with patch('accounts.google.time.time', return_value=time.time() + 1000):
            self.assertIn('is over', self.back(state=asked['state'], code='c'))
            self.assertIn('too long', self.api('get', 'mail')[1]['signIn']['error'])
        self.assertFalse(self.file.exists())

    def test_an_ended_key_is_explained_and_a_short_one_is_renewed(self):
        self.google.problem = google.Said(401, {})
        by = {'address': 'a@gmail.com', 'refresh': 'key'}
        send('v@example.com', 'a', 'b', by)
        self.assertEqual(len(self.google.mails), 1)
        google.passes.clear()
        with patch('accounts.google.call', side_effect=google.Said(400, {'error': 'invalid_grant', 'error_description': 'Bad'})):
            with self.assertRaisesMessage(Refused, 'Google ended the sign-in of a@gmail.com'):
                send('v@example.com', 'a', 'b', by)
        with patch('accounts.google.call', side_effect=OSError('no way')):
            with self.assertRaisesMessage(Refused, 'cannot reach Google'):
                send('v@example.com', 'a', 'b', by)

    def test_only_the_right_file_the_main_admin_and_the_laptop(self):
        for wrong in ('x', '[]', '{"web": {"client_id": "a", "client_secret": "b"}}', '{"installed": {"client_id": "a", "client_secret": "b"}}'):
            self.assertEqual(self.api('put', 'mail/google', {'file': wrong})[0], 400)
        self.assertIn('first-time setup', self.api('post', 'mail/google', {})[1]['message'])
        self.begin()
        with override_settings(ALLOWED_HOSTS=['x.trycloudflare.com']):
            r = self.boss.post('/api/mail/google', {}, content_type='application/json', HTTP_HOST='x.trycloudflare.com')
        self.assertIn('only on the laptop', r.json()['message'])
        self.boss.force_login(get_user_model().objects.create_user('meena', password='green river 42'))
        self.assertEqual((self.api('post', 'mail/google', {})[0], self.api('put', 'mail/google', {'file': FILE})[0]), (403, 403))
