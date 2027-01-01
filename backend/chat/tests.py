import base64
import io
import tempfile
import zipfile
from datetime import timedelta
from pathlib import Path
from unittest.mock import patch

from django.test import Client
from django.utils import timezone

from accounts.models import UserRight
from accounts.vendors import kept_login, people
from masters.models import Vendor
from masters.views import save_rows
from purchase.models import PurchaseOrder
from store.tests import StoreCase

from . import cleanup, files, lifecycle
from .live import hub
from .models import BLOCKED, READY, REMOVED, SCANNING, Chat, ChatHistory, Document, DocumentLink, Member, Message

PDF = b'%PDF-1.4 hello'


class Heard:
    """A browser with an open line."""

    def __init__(self, person, session='s'):
        self.person, self.session, self.got, self.open = person, session, [], True

    def send(self, data):
        import json
        self.got.append(json.loads(data[6:]))

    def close(self):
        self.open = False
        hub.remove(self)

    def of(self, kind):
        return [e for e in self.got if e['type'] == kind]


class ChatCase(StoreCase):
    """The office is self.client (boss, the purchaser), meena has no rights yet, and there are two vendors of raw material."""

    def setUp(self):
        super().setUp()
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        change = self.settings(DOCUMENT_FILES=Path(folder.name) / 'documents', CHAT_SETTINGS=Path(folder.name) / 'chat.json')
        change.enable()
        self.addCleanup(change.disable)
        hub.__init__()
        self.addCleanup(hub.__init__)
        self.other, = [r.code for r in save_rows('vendor', [{'name': 'Lace House', 'type': 'Raw material', 'phone': '9876500000', 'email': 'l@gmail.com', 'c1Name': 'Ravi', 'c1Phone': '9822222222', 'c1Role': 'Manager'}], self.boss)]
        self.a, self.b, self.meena = self.vendor(self.raw), self.vendor(self.other), Client()
        self.meena.force_login(self.staff)
        self.n = 0

    def vendor(self, code, key='vendor'):
        client, vendor = Client(), Vendor.objects.get(code=code)
        session = client.session
        session['vendor'] = kept_login(vendor, people(vendor)[key])
        session.save()
        client.cookies['sessionid'] = session.session_key
        return client

    def rights(self, user='meena', page='/po', **has):
        UserRight.objects.update_or_create(user=user, page=page, defaults={'tab': '', 'sub_tab': '', 'sheet': '', 'can_view': True, 'saved_by': 'boss', 'saved_on': timezone.now(), **has})

    def call(self, client, path, body=None, code=200):
        with self.captureOnCommitCallbacks(execute=True):
            r = client.get('/api/chat/' + path) if body is None else client.post('/api/chat/' + path, body, content_type='application/json')
        self.assertEqual(r.status_code, code, r.content[:300])
        return r.json()

    def say(self, client, text, code=200, **to):
        self.n += 1
        return self.call(client, 'send', {'text': text, 'form': f'f{self.n}', **(to or {'order': self.po['id'], 'side': 'vendor'})}, code)

    def po_chat(self, client, side='vendor', code=200, order=None):
        return self.call(client, f'open?order={order or self.po["id"]}&side={side}', code=code)

    def texts(self, client, **more):
        return [m['text'] for m in self.po_chat(client, **more)['messages']]

    def upload(self, client, data=PDF, want=200, name='bill.pdf', kind='Invoice', **more):
        self.n += 1
        return self.call(client, 'documents', {'name': name, 'kind': kind, 'data': base64.b64encode(data).decode(), 'form': f'f{self.n}', **more}, want)

    def complete(self):
        """All material came and QC accepted it."""
        self.receive('1000')
        self.check(('1000', '0', '0'))
        self.receive('500', line=2)
        self.check(('500', '0', '0'))
        return PurchaseOrder.objects.get(code=self.po['id'])


class PrivateTests(ChatCase):
    def test_only_the_two_people_see_it(self):
        x3 = type(self.staff).objects.create_user('x3', password='x')
        third = Client()
        third.force_login(x3)
        chat = self.say(self.client, 'hello', to='meena')['chat']
        self.assertEqual([m['text'] for m in self.call(self.meena, f'open?id={chat["id"]}')['messages']], ['hello'])
        self.assertEqual(self.say(self.meena, 'yes', to='boss')['chat']['id'], chat['id'])
        for stranger in (third, self.a):
            self.assertIn('may not see', self.call(stranger, f'open?id={chat["id"]}', code=400)['message'])
            self.assertIn('may not see', self.call(stranger, f'messages?id={chat["id"]}&before=99', code=400)['message'])
            self.say(stranger, 'x', 400, id=chat['id'])
            self.call(stranger, 'read', {'id': chat['id'], 'last': 1}, 400)
            self.assertEqual(self.call(stranger, 'list?q=hello')['chats'], [])
        # Not even the main admin sees a chat of two others
        own = self.say(third, 'between us', to='meena')['chat']['id']
        self.call(self.client, f'open?id={own}', code=400)
        self.say(self.a, 'x', 400, to='boss')
        self.say(self.client, 'x', 400, to='boss')
        self.say(self.client, 'x', 400, to='nobody')
        self.assertEqual(self.call(self.a, 'people'), {'people': []})
        self.assertEqual(Client().get('/api/chat/list').status_code, 403)

    def test_unread_read_and_search(self):
        chat = self.say(self.client, 'one', to='meena')['chat']['id']
        last = self.say(self.client, 'lace is late', to='meena')['message']['id']
        got = self.call(self.meena, 'list')
        self.assertEqual([got['new'], got['chats'][0]['unread'], got['chats'][0]['title'], got['chats'][0]['message']['text']], [1, 2, 'boss', 'lace is late'])
        self.assertEqual(self.call(self.client, 'list')['new'], 0)
        self.assertEqual(self.call(self.client, f'open?id={chat}')['chat']['seen'], 0)
        line = Heard('u:boss')
        hub.add(line)
        self.call(self.meena, 'read', {'id': chat, 'last': last + 1000})
        self.assertEqual(line.of('read'), [{'type': 'read', 'chat': chat, 'person': 'u:meena', 'last': last}])
        self.assertEqual(self.call(self.meena, 'list')['new'], 0)
        self.assertEqual(self.call(self.client, f'open?id={chat}')['chat']['seen'], last)
        self.assertEqual(len(self.call(self.meena, 'list?q=late')['chats']), 1)
        self.assertEqual(len(self.call(self.meena, 'list?q=boss')['chats']), 1)
        self.assertEqual(self.call(self.meena, 'list?q=nothing')['chats'], [])

    def test_pages_of_30(self):
        chat = self.say(self.client, 'm0', to='meena')['chat']['id']
        for n in range(1, 70):
            self.say(self.client, f'm{n}', to='meena')
        first = self.call(self.meena, f'open?id={chat}')
        self.assertEqual([m['text'] for m in first['messages']], [f'm{n}' for n in range(40, 70)])
        second = self.call(self.meena, f'messages?id={chat}&before={first["messages"][0]["id"]}')
        third = self.call(self.meena, f'messages?id={chat}&before={second["messages"][0]["id"]}')
        self.assertEqual([len(second['messages']), second['more'], len(third['messages']), third['more']], [30, True, 10, False])
        missed = self.call(self.meena, f'messages?id={chat}&after={first["messages"][-3]["id"]}')
        self.assertEqual([m['text'] for m in missed['messages']], ['m68', 'm69'])

    def test_reply(self):
        first = self.say(self.client, 'Is it packed?', to='meena')['message']
        there = self.say(self.meena, 'Yes', to='boss', reply=first['id'])['message']
        self.assertEqual((there['reply']['id'], there['reply']['text']), (first['id'], 'Is it packed?'))
        shown = self.call(self.client, 'open?to=meena')['messages']
        self.assertEqual([m['reply'] and m['reply']['id'] for m in shown], [None, first['id']])
        # A message of another chat is never shown by answering it
        other = self.say(self.client, 'secret', order=self.po['id'], side='team')['message']
        self.say(self.meena, 'x', 400, to='boss', reply=other['id'])

    def test_a_second_try_is_not_a_second_message(self):
        line = Heard('u:meena')
        hub.add(line)
        body = {'text': 'once', 'form': 'same', 'to': 'meena'}
        first, second = self.call(self.client, 'send', body), self.call(self.client, 'send', body)
        self.assertEqual(first['message'], second['message'])
        self.assertEqual([Message.objects.count(), len(line.of('message'))], [1, 1])
        self.call(self.meena, 'send', {**body, 'to': 'boss'}, 400)

    def test_nobody_writes_to_a_login_that_is_off(self):
        self.say(self.client, 'hi', to='meena')
        self.staff.is_active = False
        self.staff.save()
        self.say(self.client, 'hi', 400, to='meena')


class VendorTests(ChatCase):
    def test_vendor_and_team_are_apart(self):
        self.say(self.client, 'When does it come?')
        self.say(self.client, 'They are always late', order=self.po['id'], side='team')
        self.say(self.a, 'Monday')
        self.assertEqual(self.texts(self.a), ['When does it come?', 'Monday'])
        self.assertEqual(self.texts(self.a, side='team'), ['When does it come?', 'Monday'])  # a vendor has no other side
        self.assertEqual(self.texts(self.client, side='team'), ['They are always late'])
        team = Chat.objects.get(kind='PO team')
        self.call(self.a, f'open?id={team.pk}', code=400)
        self.say(self.a, 'x', 400, id=team.pk)
        self.assertEqual(len(self.call(self.a, 'list')['chats']), 1)
        self.assertEqual(self.call(self.a, 'list?q=always')['chats'], [])
        mine = self.po_chat(self.a)['chat']
        for key in ('issue', 'hold', 'mayMark'):
            self.assertNotIn(key, mine)

    def test_one_vendor_never_sees_another(self):
        chat = self.say(self.a, 'our price')['chat']['id']
        doc = self.upload(self.a, page='po', code=self.po['id'])['id']
        line = Heard(f'v:{self.other}:vendor')
        hub.add(line)
        self.say(self.a, 'second')
        self.assertEqual(line.of('message'), [])
        self.po_chat(self.b, code=400)
        self.say(self.b, 'x', 400)
        self.say(self.b, 'x', 400, id=chat)
        for path in (f'open?id={chat}', f'messages?id={chat}&before=99', f'documents?page=po&code={self.po["id"]}', f'documents/file?id={doc}', 'documents?page=gate&code=x'):
            self.call(self.b, path, code=400)
        self.call(self.b, 'documents', {'name': 'x', 'kind': 'Invoice', 'data': 'eA==', 'page': 'po', 'code': self.po['id']}, 400)
        self.assertEqual(self.call(self.b, 'list')['chats'], [])
        self.call(self.b, 'read', {'id': chat, 'last': 1}, 400)

    def test_every_po_has_its_own_chat_and_coordinators_see_it(self):
        second = self.approved()
        self.say(self.client, 'first PO')
        self.say(self.client, 'second PO', order=second['id'], side='vendor')
        self.assertEqual(self.texts(self.a), ['first PO'])
        self.assertEqual(self.texts(self.a, order=second['id']), ['second PO'])
        self.assertEqual(self.call(self.vendor(self.raw, 'c1'), 'list')['new'], 2)

    def test_a_po_that_goes_to_another_vendor_takes_no_chat_along(self):
        self.say(self.a, 'secret of Fabrics')
        doc = self.upload(self.a, page='po', code=self.po['id'])['id']
        back = self.step(self.po, 'takeBack')[1]
        self.call(self.a, f'open?order={self.po["id"]}', code=400)  # not in the vendor login any more
        self.assertEqual(self.call(self.a, 'list')['chats'], [])
        code, o = self.send('orders', self.order(date=self.po['date'], id=back['id'], savedOn=back['savedOn'], vendor=self.other))
        self.assertEqual(code, 200, o)
        self.step(o, 'approve')
        self.assertEqual(self.texts(self.b), [])
        self.assertEqual(self.call(self.b, f'documents?page=po&code={self.po["id"]}')['documents'], [])
        self.call(self.b, f'documents/file?id={doc}', code=400)
        self.say(self.b, 'hello from Lace')
        self.assertEqual(self.texts(self.client), ['hello from Lace'])
        self.call(self.a, f'open?order={self.po["id"]}', code=400)
        old = Chat.objects.get(vendor='Fabrics Ltd')
        self.assertIn('is with Lace House', self.call(self.client, f'open?id={old.pk}')['chat']['why'])

    def test_rights_of_users(self):
        self.say(self.client, 'x')
        self.po_chat(self.meena, code=400)
        self.rights()
        self.assertEqual(self.texts(self.meena), ['x'])
        self.assertFalse(self.po_chat(self.meena)['chat']['may'])
        self.say(self.meena, 'to the vendor', 400)
        self.say(self.meena, 'to the team', order=self.po['id'], side='team')
        self.rights(can_update=True)
        self.say(self.meena, 'to the vendor')
        line = Heard('u:meena')
        hub.add(line)
        self.say(self.a, 'answer')
        self.assertEqual(len(line.of('message')), 1)
        UserRight.objects.all().delete()  # the right is taken away: nothing more comes
        self.say(self.a, 'answer 2')
        self.assertEqual(len(line.of('message')), 1)
        self.assertEqual(self.call(self.meena, 'list')['chats'], [])

    def test_not_before_the_approval(self):
        o = self.make(date=self.po['date'])
        self.say(self.client, 'x', 400, order=o['id'], side='vendor')
        self.po_chat(self.a, order=o['id'], code=400)
        self.say(self.client, 'team', order=o['id'], side='team')
        code, answer = self.send('orders/delete', {'id': o['id'], 'savedOn': o['savedOn']})
        self.assertEqual([code, Chat.objects.count()], [200, 0])

    def test_a_po_with_documents_is_not_deleted(self):
        o = self.make(date=self.po['date'])
        self.upload(self.client, page='po', code=o['id'])
        self.refused('has documents', self.send('orders/delete', {'id': o['id'], 'savedOn': o['savedOn']}))

    def test_a_chat_changes_nothing_in_the_po(self):
        before = PurchaseOrder.objects.values().get(code=self.po['id'])
        self.say(self.a, 'Make the price 99')
        self.assertEqual(before, PurchaseOrder.objects.values().get(code=self.po['id']))


class LiveTests(ChatCase):
    def test_messages_typing_and_online(self):
        line = Heard(f'v:{self.raw}:vendor')
        hub.add(line)
        self.assertEqual(line.got, [{'type': 'hello'}])
        chat = self.say(self.client, 'hello')['chat']['id']
        got, = line.of('message')
        self.assertEqual([got['message']['text'], got['chat']['title']], ['hello', self.po['id']])
        self.assertTrue(self.po_chat(self.client)['chat']['online'])
        with self.assertNumQueries(0):  # typing never asks the database
            self.client.post(f'/api/chat/typing/{chat}')
            self.b.post(f'/api/chat/typing/{chat}')  # never opened it, so nothing happens
        self.assertEqual(line.of('typing'), [{'type': 'typing', 'chat': chat, 'person': 'u:boss'}])
        office = Heard('u:boss', self.client.session.session_key)
        hub.add(office)
        line.close()
        self.assertEqual(office.of('online'), [{'type': 'online', 'chat': chat, 'on': False}])

    def test_the_line_ends_with_the_login(self):
        mine, hers = Heard('u:boss', self.client.session.session_key), Heard('u:meena')
        hub.add(mine), hub.add(hers)
        self.client.patch(f'/api/users/{self.staff.pk}', {'active': False}, content_type='application/json')
        self.assertEqual([mine.open, hers.open], [True, False])
        self.client.post('/api/logout', {}, content_type='application/json')
        self.assertFalse(mine.open)

    def test_what_a_message_costs(self):
        """The same few questions, however long the chat is."""
        def cost():
            from django.db import connection
            from django.test.utils import CaptureQueriesContext
            with CaptureQueriesContext(connection) as q:
                self.say(self.client, 'x')
            return len(q)
        self.say(self.client, 'first')
        before = cost()
        for _ in range(40):
            self.say(self.a, 'y')
        self.assertEqual(cost(), before)
        self.assertLess(before, 25)


class DocumentTests(ChatCase):
    def test_in_the_chat_and_at_the_po_but_one_file(self):
        sent = self.upload(self.a, chat={'order': self.po['id']}, text='our bill')
        self.assertEqual([sent['message']['text'], sent['message']['document']['name']], ['our bill', 'bill.pdf'])
        self.upload(self.a, chat={'order': self.po['id']}, name='again.pdf')
        shown = self.call(self.client, f'documents?page=po&code={self.po["id"]}')['documents']
        self.assertEqual([[d['name'], d['shared']] for d in shown], [['again.pdf', 'Fabrics Ltd'], ['bill.pdf', 'Fabrics Ltd']])
        self.assertEqual(len([p for p in files.settings.DOCUMENT_FILES.rglob('*') if p.is_file()]), 1)
        r = self.client.get(f'/api/chat/documents/file?id={shown[0]["id"]}')
        self.assertEqual([b''.join(r.streaming_content), r['Content-Type'], r['X-Content-Type-Options']], [PDF, 'application/pdf', 'nosniff'])
        self.assertIn('attachment', r['Content-Disposition'])

    def test_office_documents_stay_in_the_office(self):
        inside = self.upload(self.client, page='po', code=self.po['id'])['id']
        team = self.upload(self.client, chat={'order': self.po['id'], 'side': 'team'})['message']['document']['id']
        shared = self.upload(self.client, page='po', code=self.po['id'], share=True)['id']
        entry = self.gate()
        challan = self.upload(self.client, page='gate', code=entry, kind='Delivery challan')['id']
        self.assertEqual([d['id'] for d in self.call(self.a, f'documents?page=po&code={self.po["id"]}')['documents']], [shared])
        for pk in (inside, team, challan):
            self.call(self.a, f'documents/file?id={pk}', code=400)
        self.assertEqual(len(self.call(self.client, f'documents?page=po&code={self.po["id"]}')['documents']), 4)
        self.assertEqual(len(self.call(self.client, f'documents?page=gate&code={entry}')['documents']), 1)
        self.call(self.meena, f'documents/file?id={challan}', code=400)
        self.rights(page='/store/gate')
        self.assertEqual(self.meena.get(f'/api/chat/documents/file?id={challan}').status_code, 200)
        self.call(self.meena, f'documents/file?id={inside}', code=400)

    def test_a_file_of_a_private_chat(self):
        pk = self.upload(self.client, chat={'to': 'meena'}, kind='Chat file')['message']['document']['id']
        self.assertEqual(self.meena.get(f'/api/chat/documents/file?id={pk}').status_code, 200)
        self.call(self.a, f'documents/file?id={pk}', code=400)

    def test_only_safe_files(self):
        def excel(*names):
            out = io.BytesIO()
            with zipfile.ZipFile(out, 'w') as z:
                for n in names:
                    z.writestr(n, 'x')
            return out.getvalue()
        for data, words in ((b'MZ program', 'Only PDF'), (b'<html><script>', 'Only PDF'), (excel('a.txt'), 'Only PDF'), (excel('xl/workbook.xml', 'xl/vbaProject.bin'), 'macros'),
                            (b'', 'did not arrive'), (PDF + b'x' * files.BIGGEST, 'too big')):
            self.assertIn(words, self.upload(self.client, data, 400, page='po', code=self.po['id'])['message'])
        d = self.upload(self.client, excel('xl/workbook.xml'), name='../..\\rates\u202e.exe', page='po', code=self.po['id'])
        self.assertEqual([d['type'], d['name']], ['xlsx', 'rates .exe.xlsx'])
        self.assertEqual(Document.objects.count(), 1)

    def test_a_virus(self):
        with patch.object(files, 'scanner', return_value='x'), patch.object(files.threading, 'Thread'):
            pk = self.upload(self.a, chat={'order': self.po['id']})['message']['document']['id']
        self.assertEqual(Document.objects.get(pk=pk).status, SCANNING)
        self.assertIn('being checked', self.call(self.client, f'documents/file?id={pk}', code=400)['message'])
        line = Heard('u:boss')
        hub.add(line)
        with patch.object(files, 'scan', return_value=False):
            files.scan_one(pk)
        self.assertEqual([Document.objects.get(pk=pk).status, line.of('document')[0]['status']], [BLOCKED, BLOCKED])
        self.assertIn('virus', self.call(self.client, f'documents/file?id={pk}', code=400)['message'])

    def test_taking_away_keeps_the_file_of_another_document(self):
        one, two = (self.upload(self.client, page='po', code=self.po['id'])['id'] for _ in range(2))
        self.call(self.a, 'documents/remove', {'id': one, 'reason': 'x'}, 400)
        self.call(self.client, 'documents/remove', {'id': one}, 400)
        self.call(self.client, 'documents/remove', {'id': one, 'reason': 'wrong bill'})
        files.sweep()
        self.assertEqual(self.client.get(f'/api/chat/documents/file?id={two}').status_code, 200)
        self.call(self.client, 'documents/remove', {'id': two, 'reason': 'wrong bill'})
        files.sweep()
        self.assertEqual([p for p in files.settings.DOCUMENT_FILES.rglob('*') if p.is_file()], [])


class LifecycleTests(ChatCase):
    def status(self):
        return self.po_chat(self.client)['chat']['status']

    def test_the_way_of_a_po(self):
        self.say(self.client, 'x')
        self.assertEqual(self.status(), 'Open')
        entry = self.gate('600')
        self.assertEqual(self.status(), 'Material at gate')
        self.do('mr/save', entry=entry, date=self.po['date'], confirm=True, rolls=[{'line': 1, 'qty': '600'}])
        self.assertEqual(self.status(), 'QC pending')
        self.check(('500', '60', '40'))
        self.assertEqual(self.status(), 'Return pending')
        stock = self.stock()
        code = self.do('rejected/save', way='Debit note', date=self.po['date'], rows=[{'stock': stock, 'qty': '60'}])
        self.do('rejected/approve', id=code, savedOn=self.row('rejected', 'returns', code, 'code')['savedOn'])
        self.assertEqual(self.status(), 'QC pending')  # the hold
        self.check(('40', '0', '0'))
        self.assertEqual(self.status(), 'Partly received')
        self.receive('400')
        self.check(('400', '0', '0'))
        self.receive('500', line=2)
        self.assertIsNone(PurchaseOrder.objects.get(code=self.po['id']).completed_on)
        self.check(('500', '0', '0'))
        o = PurchaseOrder.objects.get(code=self.po['id'])
        self.assertEqual([self.status(), (o.chat_delete_on - o.completed_on).days], ['Completed', 45])
        self.assertIn('completed', self.say(self.a, 'x', 400)['message'])
        self.assertEqual(self.texts(self.a), ['x'])  # still to read
        # Opened again: the day is taken away, and it starts again after the next end
        last = self.checks('Approved')
        newest = max(c['code'] for c in last)
        self.do('qc/undo', rows=[{'id': c['id'], 'savedOn': c['savedOn']} for c in last if c['code'] == newest], reason='wrong')
        o.refresh_from_db()
        self.assertEqual([o.completed_on, o.chat_delete_on], [None, None])
        self.say(self.a, 'again')

    def test_dispute_and_legal_hold(self):
        self.say(self.client, 'x')
        self.complete()
        self.call(self.a, 'mark', {'order': self.po['id'], 'issue': 'Dispute pending', 'note': 'x'}, 400)
        self.call(self.client, 'mark', {'order': self.po['id'], 'issue': 'Dispute pending'}, 400)
        self.call(self.client, 'mark', {'order': self.po['id'], 'issue': 'Dispute pending', 'note': 'wrong shade'})
        self.assertEqual(self.status(), 'Dispute pending')
        self.say(self.a, 'we look at it')
        self.call(self.client, 'mark', {'order': self.po['id'], 'issue': ''})
        self.call(self.client, 'mark', {'order': self.po['id'], 'hold': True, 'note': 'court'})
        o = PurchaseOrder.objects.get(code=self.po['id'])
        self.assertEqual([o.completed_on is None, o.chat_delete_on], [False, None])
        cleanup.run(timezone.now() + timedelta(days=4000))
        self.assertEqual(Message.objects.count(), 2)
        self.rights(can_update=True)
        self.call(self.meena, 'mark', {'order': self.po['id'], 'hold': False, 'note': 'x'}, 400)
        self.call(self.client, 'mark', {'order': self.po['id'], 'hold': False, 'note': 'settled'})
        o.refresh_from_db()
        self.assertEqual((o.chat_delete_on - o.completed_on).days, 45)


class CleanupTests(ChatCase):
    def after(self, days):
        return cleanup.run(timezone.now() + timedelta(days=days))

    def test_only_the_chat_goes(self):
        self.say(self.client, 'chat')
        self.say(self.client, 'team', order=self.po['id'], side='team')
        decision = self.say(self.a, 'We give 2% for the late goods')['message']['id']
        self.upload(self.a, b'%PDF- photo', chat={'order': self.po['id']}, kind='Chat file')
        became = self.upload(self.a, b'%PDF- became', chat={'order': self.po['id']}, kind='Chat file')['message']['document']['id']
        self.upload(self.a, chat={'order': self.po['id']})
        self.call(self.client, 'documents/type', {'id': became, 'kind': 'Quotation'})
        self.call(self.a, 'keep', {'message': decision, 'on': True}, 400)
        self.call(self.client, 'keep', {'message': decision, 'on': True})
        self.complete()
        self.assertEqual([self.after(44)['messages'], Message.objects.count()], [0, 6])
        with patch.object(cleanup, 'PART', 2):
            done = self.after(46)
        self.assertEqual([done['messages'], done['files'], done['failed']], [5, 1, 0])
        self.assertEqual(list(Message.objects.values_list('text', flat=True)), ['We give 2% for the late goods'])
        self.assertEqual(sorted(Document.objects.values_list('kind', flat=True)), ['Invoice', 'Quotation'])
        self.assertEqual(len([p for p in files.settings.DOCUMENT_FILES.rglob('*') if p.is_file()]), 2)
        self.assertEqual(ChatHistory.objects.get(what='Chat deleted').note, '5 messages, 1 chat files')
        self.assertEqual([self.after(46)['orders'], Chat.objects.count(), Member.objects.exclude(chat__in=Chat.objects.all()).count()], [0, 1, 0])
        self.assertEqual(self.texts(self.client), ['We give 2% for the late goods'])

    def test_the_po_is_looked_at_again(self):
        self.say(self.client, 'chat')
        o = self.complete()
        PurchaseOrder.objects.filter(pk=o.pk).update(open_issue='Dispute pending')  # as if a step had not told the chat
        self.after(46)
        o.refresh_from_db()
        self.assertEqual([Message.objects.count(), o.completed_on], [1, None])

    def test_a_run_that_breaks_goes_on_the_next_day(self):
        self.say(self.client, 'one')
        self.say(self.client, 'two')
        self.complete()
        real = cleanup.part_of
        with patch.object(cleanup, 'PART', 1), patch.object(cleanup, 'part_of', side_effect=[real(self.po['id'], timezone.now() + timedelta(days=46)), OSError('power')]), self.assertLogs('chat.cleanup', 'ERROR'):
            self.assertEqual(self.after(46)['failed'], 1)
        self.after(47)
        self.assertEqual([Message.objects.count(), Chat.objects.count()], [0, 0])
        self.assertTrue(self.po_chat(self.client)['chat']['deleted'])

    def test_days_are_a_setting(self):
        self.say(self.client, 'chat')
        o = self.complete()
        put = lambda client, **data: client.put('/api/chat/settings', data, content_type='application/json')  # noqa: E731
        self.assertEqual(self.call(self.client, 'settings'), {'days': 45, 'normal': 45, 'waiting': 1})
        self.assertEqual([put(self.meena, days=60).status_code, put(self.a, days=60).status_code], [403, 403])
        for wrong in (6, 4000, '60', True, None):
            self.assertEqual(put(self.client, days=wrong).status_code, 400)
        put(self.client, days=60)
        o.refresh_from_db()
        self.assertEqual([(o.chat_delete_on - o.completed_on).days, lifecycle.days()], [60, 60])
        # A shorter time leaves 7 days, and says before how many chats that are
        PurchaseOrder.objects.filter(pk=o.pk).update(completed_on=o.completed_on - timedelta(days=50), chat_delete_on=o.chat_delete_on - timedelta(days=50))
        self.assertEqual(put(self.client, days=20, look=True).json(), {'waiting': 1, 'soon': 1})
        self.assertEqual(lifecycle.days(), 60)
        put(self.client, days=20)
        o.refresh_from_db()
        self.assertEqual(round((o.chat_delete_on - timezone.now()).total_seconds() / 86400), 7)
        self.assertEqual(ChatHistory.objects.filter(what='Days changed').latest('pk').note, '60 to 20 days')

    def test_report(self):
        self.say(self.client, 'chat')
        self.assertEqual(self.meena.get('/api/chat/report').status_code, 403)
        got = self.call(self.client, 'report')
        self.assertEqual(got['chat']['messages'], 1)
        self.assertTrue(any(c['call'].endswith('send') for c in got['calls']))
