"""What is beside MySQL: Redis, the jobs, the live line and the backup. That the software works without Redis is tested by all other tests."""
import base64
import json
import shutil
import subprocess
import tempfile
import time
import zipfile
from datetime import datetime, timedelta
from pathlib import Path
from unittest import skipUnless
from unittest.mock import patch

from django.core.cache import cache, caches
from django.db import OperationalError, connection
from django.test import RequestFactory, SimpleTestCase, TransactionTestCase

from chat import socket
from chat.live import hub, kept_notices, new_ticket, open_socket, own_page, use_ticket
from chat.models import Message
from chat.people import WRITES
from chat.tests import ChatCase, Heard
from store.tests import StoreCase

from . import backup, changes, fast, jobs, program


def masked(body, kind=socket.TEXT, first=0x80):
    """What a browser sends."""
    size, mask = len(body), b'abcd'
    return bytes([first | kind, 0x80 | (size if size < 126 else 126)]) + (b'' if size < 126 else size.to_bytes(2)) + mask + bytes(b ^ mask[i % 4] for i, b in enumerate(body))


class SocketTests(SimpleTestCase):
    def test_the_example_of_the_standard(self):
        self.assertEqual(socket.accept('dGhlIHNhbXBsZSBub25jZQ=='), 's3pPLMBiTxaQ9kYGzzhZRbK+xOo=')
        self.assertTrue(socket.good_key('dGhlIHNhbXBsZSBub25jZQ=='))
        self.assertFalse(socket.good_key('short') or socket.good_key(''))

    def test_frames_in_pieces(self):
        reader, data = socket.Reader(), masked(b'{"a":1}') + masked(b'x' * 300) + masked(b'', socket.PING)
        got = [f for i in range(len(data)) for f in reader.read(data[i:i + 1])]
        self.assertEqual(got, [(socket.TEXT, b'{"a":1}'), (socket.TEXT, b'x' * 300), (socket.PING, b'')])

    def test_wrong_frames(self):
        for data, code in ((b'\x81\x01a', 1002), (masked(b'a', first=0), 1002), (masked(b'a', 2), 1002), (masked(b'x' * 3000), 1009), (b'\x81\xff' + bytes(12), 1009)):
            with self.assertRaises(socket.Broken) as broken:
                socket.Reader().read(data)
            self.assertEqual(broken.exception.code, code)

    def test_sizes(self):
        self.assertEqual([len(socket.frame(b'x' * n)) - n for n in (5, 125, 126, 65535, 65536)], [2, 2, 4, 4, 10])


class TicketTests(SimpleTestCase):
    def ask(self, ticket, **more):
        kept = []
        head = {'HTTP_UPGRADE': 'websocket', 'HTTP_SEC_WEBSOCKET_VERSION': '13', 'HTTP_SEC_WEBSOCKET_KEY': base64.b64encode(bytes(16)).decode(), 'HTTP_ORIGIN': 'http://testserver', 'kalyani.keep': lambda *a: kept.append(a), **more}
        return open_socket(RequestFactory().get('/', {'ticket': ticket}, **head)).status_code, kept

    def test_good_once_and_only_for_our_page(self):
        with self.settings(ALLOWED_HOSTS=['testserver'], WEB_ORIGIN='https://ours.example'):
            ticket = new_ticket('u:boss', 's1')
            self.assertEqual(self.ask(ticket, HTTP_ORIGIN='https://evil.example')[0], 403)
            self.assertEqual(self.ask(ticket, HTTP_ORIGIN='')[0], 403)
            status, kept = self.ask(ticket)
            self.assertEqual((status, kept[0][:2]), (200, ('u:boss', 's1')))
            self.assertEqual(self.ask(ticket)[0], 403)
            self.assertEqual(self.ask('guess')[0], 403)
            self.assertEqual(self.ask(new_ticket('u:boss', 's1'), HTTP_ORIGIN='https://ours.example')[0], 200)
            self.assertEqual(self.ask(new_ticket('u:boss', 's1'), HTTP_UPGRADE='')[0], 404)
            self.assertFalse(own_page(RequestFactory().get('/', HTTP_ORIGIN='http://testserver.evil.example')))
        self.assertIsNone(use_ticket(None))


class FakeRedis:
    """As much of Redis as the cache and the jobs need. `off`: it does not answer."""

    def __init__(self):
        self.kept, self.lists, self.off = {}, {}, False

    def look(self):
        if self.off:
            raise ConnectionError

    def get(self, key):
        self.look()
        return self.kept.get(key)

    def set(self, key, value, ex=None, nx=False):
        self.look()
        if not (nx and key in self.kept):
            self.kept[key] = value

    def delete(self, key):
        self.look()
        self.kept.pop(key, None)

    def scan_iter(self, match):
        self.look()
        return [k for k in self.kept if k.startswith(match[:-1])]

    def lpush(self, name, value):
        self.look()
        self.lists.setdefault(name, []).insert(0, value.encode() if isinstance(value, str) else value)

    def lmove(self, a, b, src, dst):
        self.look()
        if not self.lists.get(a):
            return None
        value = self.lists[a].pop(-1 if src == 'RIGHT' else 0)
        self.lists.setdefault(b, []).insert(0 if dst == 'LEFT' else len(self.lists[b]), value)
        return value

    def lrem(self, name, count, value):
        self.look()
        self.lists[name].remove(value.encode() if isinstance(value, str) else value)


class WithRedis:
    def setUp(self):
        super().setUp()
        self.fake = FakeRedis()
        redis = fast.Redis()
        redis.url, redis.client, redis.up, redis.problems = 'redis://test', self.fake, True, (OSError,)
        change = patch.object(fast, 'redis', redis), patch.object(jobs, 'redis', redis)
        for c in change:
            c.start()
            self.addCleanup(c.stop)
        fast.missed.clear()
        self.redis = redis
        self.addCleanup(fast.missed.clear)
        self.addCleanup(caches['default'].clear)

    def back(self):
        self.fake.off = False
        fast.catch_up(self.fake)
        self.redis.up = True


class CacheTests(WithRedis, SimpleTestCase):
    def test_kept_in_redis_as_json(self):
        cache.set('a', {'b': [1, 'ह']}, 60)
        self.assertEqual(list(self.fake.kept.values()), [b'j{"b":[1,"\\u0939"]}'])
        cache.set('b', b'\x00\x01', 60)
        self.assertEqual((cache.get('a'), cache.get('b'), cache.get('c', 5)), ({'b': [1, 'ह']}, b'\x00\x01', 5))
        cache.delete('a')
        self.assertIsNone(cache.get('a'))

    def test_another_server_changed_it(self):
        cache.set('a', 1, 60)
        self.fake.kept[cache.key('a')] = b'j2'
        self.assertEqual(cache.get('a'), 2)

    def test_redis_dropped_it_to_make_room(self):
        cache.set('a', 1, 60)
        self.fake.kept.clear()
        self.assertEqual(cache.get('a'), 1)
        self.assertEqual(list(self.fake.kept.values()), [b'j1'])

    def test_redis_stops_and_comes_back(self):
        cache.set('login', 'yes', 60)
        cache.set('ended', 'yes', 60)
        self.fake.off = True
        with self.assertLogs('server.fast', 'WARNING'):
            self.assertEqual(cache.get('login'), 'yes')
        cache.delete('ended')
        cache.set('new', 'yes', 60)
        self.assertEqual((cache.get('ended'), cache.get('new')), (None, 'yes'))
        self.back()
        self.assertEqual((cache.get('login'), cache.get('ended'), cache.get('new')), ('yes', None, 'yes'))
        self.assertEqual(sorted(k.split(':')[-1] for k in self.fake.kept), ['login', 'new'])


class JobTests(WithRedis, SimpleTestCase):
    def setUp(self):
        super().setUp()
        self.seen = []
        change = patch.dict(jobs.JOBS, {'test': ('server.tests', 'do_test')})
        change.start()
        self.addCleanup(change.stop)
        for kept in (jobs.here, jobs.again):
            kept.clear()
            self.addCleanup(kept.clear)

    def test_done_once(self):
        jobs.later('test', 1)
        with patch('server.tests.do_test') as do:
            self.assertEqual((jobs.one(), jobs.one()), (True, False))
        do.assert_called_once_with(1)
        self.assertEqual(self.fake.lists[jobs.DOING], [])

    def test_tried_again_and_then_given_up(self):
        jobs.later('test', 1)
        with patch('server.tests.do_test', side_effect=ValueError) as do, patch.object(jobs, 'WAITS', (0, 0)), self.assertLogs('server.jobs', 'ERROR'):
            while jobs.one():
                pass
        self.assertEqual((do.call_count, self.fake.lists[jobs.DOING]), (3, []))

    def test_without_redis(self):
        self.redis.up = False
        jobs.later('test', 2)
        with patch('server.tests.do_test') as do:
            self.assertEqual((jobs.one(), jobs.one()), (True, False))
        do.assert_called_once_with(2)

    def test_goes_on_after_a_restart(self):
        jobs.later('test', 3)
        jobs.next_job()  # and then the server stopped
        jobs.left_over()
        with patch('server.tests.do_test') as do:
            self.assertTrue(jobs.one())
        do.assert_called_once_with(3)


def do_test(n):
    """Stands for the work of a job."""


def nothing_waits():
    """A test before this one may have left something that is told a second later."""
    if changes.told.timer:
        changes.told.timer.cancel()
    changes.told.__init__()


class LiveTests(ChatCase):
    """Who hears what."""

    def setUp(self):
        super().setUp()
        nothing_waits()
        self.rights()
        jobs.here.clear()
        self.raj = f'v:{self.raw}:vendor'
        self.lines = [Heard(p) for p in ('u:boss', 'u:meena', self.raj, f'v:{self.other}:vendor')]
        for line in self.lines:
            hub.add(line)
            line.got.clear()

    def work(self):
        while jobs.one():
            pass

    def heard(self, kind):
        return [len(x.of(kind)) for x in self.lines]

    def post(self, client, path, body, code=200):
        with self.captureOnCommitCallbacks(execute=True):
            r = client.post('/api/' + path, body, content_type='application/json')
        self.assertEqual(r.status_code, code, r.content[:300])
        self.work()
        return r.json()

    def test_the_vendor_answers_a_po(self):
        order = next(o for o in self.a.get('/api/vendor/orders').json()['orders'] if o['id'] == self.po['id'])
        self.post(self.a, 'vendor/orders/accept', {'id': order['id'], 'savedOn': order['savedOn']})
        self.assertIn('accepted it', self.lines[0].of('notice')[0]['texts'][0])
        self.assertEqual(self.heard('notice'), [1, 0, 0, 0])
        self.assertIn('orders', self.lines[1].of('stale')[0]['lists'])
        self.assertEqual(self.lines[3].got, [])

    def test_a_gate_entry_is_for_the_office(self):
        with self.captureOnCommitCallbacks(execute=True):
            self.gate()
        self.assertEqual(self.heard('stale')[3], 0)
        self.assertIn('store', str(self.lines[1].of('stale')))
        self.assertEqual(self.heard('notice')[2:], [0, 0])

    def test_nothing_is_told_when_nothing_was_saved(self):
        self.post(self.client, 'orders/approve', {'id': 'none'}, 400)
        self.assertEqual([x.got for x in self.lines], [[], [], [], []])

    def test_notices_wait_for_who_is_away(self):
        self.lines[2].close()
        hub.notice({self.raj}, 'one')
        hub.notice({self.raj}, 'two')
        line = Heard(self.raj)
        hub.add(line)
        self.assertEqual(line.of('notice')[0]['texts'] if line.of('notice') else kept_notices(self.raj), ['one', 'two'])
        self.assertEqual(kept_notices(self.raj), [])

    def test_too_many_writes(self):
        self.say(self.client, 'hello')
        with patch('chat.people.WRITES', 3):
            self.assertEqual([self.client.post('/api/chat/ticket', {}, content_type='application/json').status_code for _ in range(4)][-1], 429)
            self.assertEqual(self.a.post('/api/chat/ticket', {}, content_type='application/json').status_code, 200)  # only this person
        self.assertGreater(WRITES, 100)
        self.assertEqual(Message.objects.count(), 1)


class TogetherTests(SimpleTestCase):
    def test_many_saves_are_told_together(self):
        nothing_waits()
        told = changes.Told()
        with patch.object(hub, 'stale') as stale, patch.object(changes, 'GAP', 0.1):
            told.last = -1
            for lists in (['a'], ['b'], ['masters']):
                told.tell(lists)
            time.sleep(0.3)
        self.assertEqual([c.args for c in stale.call_args_list], [(['a'],), (['b', 'masters'],), (['vendor/prices'], 'v:')])

    def test_two_at_the_same_moment_tell_it_once(self):
        told = changes.Told()
        told.lists = {'a'}
        with patch.object(hub, 'stale') as stale:
            told.go()
            told.go()
        stale.assert_called_once_with(['a'])


class AwayTests(StoreCase):
    def test_the_database_does_not_answer(self):
        with patch('store.views.unless_same', side_effect=OperationalError(2003, 'no')), self.assertLogs('accounts.base', 'WARNING'):
            r = self.client.get('/api/store/stock')
        self.assertEqual(r.status_code, 503)
        self.assertNotIn('2003', r.json()['message'])


class OldBackupTests(SimpleTestCase):
    def test_which_ones_stay(self):
        now = datetime(2027, 6, 30, 9)
        found = [Path(f'Kalyani {now - timedelta(days=n):%Y-%m-%d %H-%M-%S}.zip') for n in range(500)]
        gone = backup.old(found)
        kept = [f.name[8:18] for f in found if f not in gone]
        self.assertEqual(len(kept), 14 + 12)
        self.assertEqual((kept[0], kept[13], kept[14], kept[15], kept[-1]), ('2027-06-30', '2027-06-17', '2027-06-01', '2027-05-01', '2026-07-01'))
        self.assertEqual([f for f in backup.old(found[:3])], [])

    def test_only_our_names(self):
        self.assertIsNone(backup.day_of(Path('Kalyani copy of ram.zip')))

    def test_statements(self):
        text = "-- x\nINSERT INTO a VALUES ('it\\'s;\n', 1);\nDROP TABLE b;\n"
        self.assertEqual(len(list(backup.statements(text))), 2)


@skipUnless(connection.vendor == 'mysql', 'the backup is for MySQL')
class BackupTests(TransactionTestCase):
    def test_back_to_what_it_was(self):
        from django.contrib.auth import get_user_model

        from chat.models import ChatPerson as Person
        folder = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, folder, True)
        users = get_user_model().objects
        users.create_user("ram's; \\ \n;\nराम 😀", password='secret-pass-1')
        picture = bytes(range(256)) * 9
        Person.objects.create(person='u:ram', picture=picture)
        with self.settings(MAIL_FILE=folder / 'mail.json', DOCUMENT_FILES=folder / 'documents', VENDOR_FILES=folder / 'vendor-files', CHAT_SETTINGS=folder / 'chat.json'):
            (folder / 'documents' / 'ab').mkdir(parents=True)
            (folder / 'documents' / 'ab' / 'one').write_bytes(b'bill')
            (folder / 'backup').mkdir()
            (folder / 'usb').mkdir()
            (folder / 'backup' / 'second-folder.txt').write_text(str(folder / 'usb'))
            self.assertTrue(backup.needed())
            self.assertTrue(backup.run())
            self.assertFalse(backup.needed())
            second = backup.backups(folder / 'usb' / 'Kalyani backup')[0]
            users.all().delete()
            users.create_user('later')
            Person.objects.all().delete()
            shutil.rmtree(folder / 'documents')
            kept = backup.restore(second)
            self.assertEqual([u.username for u in users.all()], ["ram's; \\ \n;\nराम 😀"])
            self.assertEqual(bytes(Person.objects.get().picture), picture)
            self.assertEqual((folder / 'documents' / 'ab' / 'one').read_bytes(), b'bill')
            self.assertIn('later', zipfile.ZipFile(kept).read('database.sql').decode())
            broken = folder / 'broken.zip'
            with zipfile.ZipFile(broken, 'w') as z:
                z.writestr('database.sql', 'CREATE TABLE `users`')
            with self.assertRaises(OSError):
                backup.restore(broken)
            self.assertEqual(users.count(), 1)


class ProgramTests(SimpleTestCase):
    def test_only_this_computer_and_with_a_password(self):
        command = program.command('GarnetServer.exe', 8771, 'secret')
        self.assertEqual(command[command.index('--bind') + 1], '127.0.0.1')
        self.assertEqual(command[command.index('--password') + 1], 'secret')

    def test_a_changed_file_is_not_used(self):
        folder = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, folder, True)

        class Page:
            def __enter__(self):
                return self

            def __exit__(self, *_):
                pass

            def read(self, *_):
                return b'something else'
        with self.settings(MAIL_FILE=folder / 'mail.json'), patch('urllib.request.urlopen', return_value=Page()), patch.object(subprocess, 'Popen') as start:
            with self.assertRaises(Exception):
                program.files()
        start.assert_not_called()
        self.assertEqual([f for f in folder.rglob('*') if f.suffix in ('.exe', '.dll', '.whl')], [])
