"""What is new comes to the screens by itself, over one open line for each browser: messages, who is there and who types, which
lists are old now (server/changes.py), and short notices (server/notices.py). Nobody asks again and again.

The line is a WebSocket. Where a network does not let that through, the browser takes server-sent events, with the same events.
waitress holds the open lines without a thread for each (LiveChannel). Another server has only the second kind.

Who is online, who types and which chat a browser looks at is never in MySQL. It is in the memory of this process, and every
other server process hears of it over Redis (Bus).
"""
import json
import logging
import queue
import secrets
import threading
import time
from importlib import import_module
from types import SimpleNamespace
from urllib.parse import urlsplit

from django.conf import settings
from django.contrib.auth import get_user
from django.core.cache import cache
from django.db import close_old_connections
from django.http import HttpResponse, StreamingHttpResponse
from django.utils import timezone

from server.fast import START, Down, redis

from . import socket

log = logging.getLogger(__name__)
PING = 25  # seconds. Also shows that the other end is still there
LOST = 70  # seconds without any sign of a WebSocket. Then the other end is gone, such as a phone without a network
LOOK = 24  # every so many pings it is checked that the login is still good
OPEN = 15 * 60  # an open chat counts as looked at for so long after it was last read
MOST_WAITING = 512 * 1024  # bytes that a browser did not take yet. Then the line closes, and the browser asks for what it missed
MOST_LINES = 6  # for one login
TICKET = 30  # seconds in which a browser opens the line it asked for
KEEP, MOST_KEPT = 3 * 24 * 60 * 60, 10  # notices for somebody who is away


class Line:
    """One open browser, with server-sent events. This kind keeps its thread; the ones of waitress are below."""

    def __init__(self, person, session):
        self.person, self.session, self.waiting = person, session, queue.Queue(1000)

    def send(self, data):
        try:
            self.waiting.put_nowait(event_of(data))
            return True
        except queue.Full:
            self.close()
            return False

    def ping(self):
        return self.send(None)

    def close(self):
        hub.remove(self)
        while True:
            try:
                return self.waiting.put_nowait(b'')
            except queue.Full:
                self.waiting.get()

    def read(self):
        hub.add(self)
        try:
            while data := self.waiting.get():
                yield data
        finally:
            hub.remove(self)


class Bus:
    """Tells the other server processes, over Redis, what happened here. The laptop has one process, so there it only waits.
    Sending has a thread of its own, so nobody waits for Redis."""
    CHANNEL = START + 'live'

    def __init__(self):
        self.me, self.out, self.started = secrets.token_hex(6), queue.Queue(2000), False

    def start(self):
        if not self.started:
            self.started = True
            for run in (self.send, self.hear):
                threading.Thread(target=run, daemon=True).start()

    def tell(self, what, *given):
        if self.started and redis.up:
            try:
                self.out.put_nowait(json.dumps([self.me, what, *given]))
            except queue.Full:
                log.warning('The other servers did not hear of something')

    def send(self):
        while True:
            text = self.out.get()
            try:
                redis.do(lambda r: r.publish(self.CHANNEL, text))
            except Down:
                pass

    def hear(self):
        while True:
            try:
                with redis.do(lambda r: r.pubsub(ignore_subscribe_messages=True)) as line:
                    line.subscribe(self.CHANNEL)
                    self.tell('who')
                    while redis.up:
                        got = line.get_message(timeout=0.4)
                        if got:
                            self.take(got['data'])
            except Exception as error:
                log.debug('Not connected to the other servers: %s', error)
            time.sleep(2)

    def take(self, data):
        who, what, *given = json.loads(data)
        if who != self.me:
            hub.heard(who, what, given)


class Hub:
    """`publish`, `look`, `end`, `forget`, `end_session` and who is there count for all server processes. What ends in `_here` is
    the part that each process does for its own lines."""

    def __init__(self):
        self.lock = threading.RLock()
        self.lines = {}  # person -> open lines
        self.looking = {}  # (session, chat) -> who looks, who is at the other side, until when
        self.gone = {}  # person -> when the last line closed. Saved by `keep`, because a line can close where no question to the database may be asked
        self.far = {}  # other process -> who is there, until when that counts
        self.pinger = None
        self.sent, self.late = 0, []  # for the speed report

    def add(self, line):
        with self.lock:
            lines = self.lines.setdefault(line.person, [])
            new, old = not lines, [x for x in lines if x.session == line.session][:-MOST_LINES + 1]
            lines.append(line)
            if self.pinger is None:
                self.pinger = threading.Thread(target=self.keep, daemon=True)
                self.pinger.start()
        for x in old:
            x.close()
        line.send(pack({'type': 'hello'}))
        if new:
            self.tell_online(line.person, True)
            self.tell_people()
            texts = kept_notices(line.person)
            if texts:
                line.send(pack({'type': 'notice', 'texts': texts}))

    def remove(self, line):
        with self.lock:
            lines = self.lines.get(line.person, [])
            if line not in lines:
                return
            lines.remove(line)
            if not lines:
                del self.lines[line.person]
                self.gone[line.person] = timezone.now()
        if not lines:
            self.tell_online(line.person, False)
            self.tell_people()

    # Who is there

    def all_there(self):
        now = time.monotonic()
        with self.lock:
            return set(self.lines).union(*(people for people, until in self.far.values() if until > now))

    def online(self, people):
        return bool(self.there(people))

    def there(self, people):
        return self.all_there().intersection(people)

    def tell_people(self):
        with self.lock:
            people = list(self.lines)
        bus.tell('people', people)

    def people_far(self, who, people):
        before = self.all_there()
        with self.lock:
            self.far[who] = set(people), time.monotonic() + 3 * PING
        now = self.all_there()
        for person in before ^ now:
            self.tell_online(person, person in now)

    def tell_online(self, person, on):
        there = self.all_there()
        with self.lock:
            to = {(v.person, chat) for (_, chat), v in self.looking.items() if person in v.others}
            still = {(v.person, chat): bool(there & v.others) for (_, chat), v in self.looking.items()}
        for p, chat in to:
            self.publish_here([p], {'type': 'online', 'chat': chat, 'on': on or still[p, chat], 'at': timezone.now().isoformat()})

    # Sending

    def publish(self, people, event, since=None):
        people = list(set(people))
        bus.tell('publish', people, event)
        self.publish_here(people, event, since)

    def publish_here(self, people, event, since=None):
        with self.lock:
            lines = [x for p in people for x in self.lines.get(p, [])]
        self.send(lines, event)
        if since and lines:
            self.late = [*self.late[-199:], time.monotonic() - since]

    def send(self, lines, event):
        data = pack(event)
        for line in lines:
            line.send(data)
        self.sent += len(lines)

    def stale(self, lists, start='u:'):
        """These lists changed. To everybody whose name starts so: u: is the office, v: the vendors, v:V001: one of them."""
        bus.tell('stale', lists, start)
        self.stale_here(lists, start)

    def stale_here(self, lists, start):
        with self.lock:
            lines = [x for p, some in self.lines.items() if p.startswith(start) for x in some]
        self.send(lines, {'type': 'stale', 'lists': lists})

    def notice(self, people, text):
        """A short sentence at the bottom of the screen. Who is away gets it when the software is opened again."""
        people = set(people)
        there = self.there(people)
        if there:
            self.publish(there, {'type': 'notice', 'texts': [text]})
        with NOTICES:
            for p in people - there:
                cache.set(notice_key(p), [*cache.get(notice_key(p), []), text][-MOST_KEPT:], KEEP)

    # Looking at a chat, and typing

    def look(self, session, chat, person, others):
        """This browser looks at this chat now. `others` are the people it writes to."""
        bus.tell('look', session, chat, person, sorted(others))
        self.look_here(session, chat, person, others)

    def look_here(self, session, chat, person, others):
        now = time.monotonic()
        with self.lock:
            self.looking = {k: v for k, v in self.looking.items() if v.until > now}
            self.looking[session, chat] = SimpleNamespace(person=person, others=frozenset(others), until=now + OPEN)

    def typing(self, session, chat):
        """Without any question to the database: that this person may write here was checked when the chat was opened."""
        with self.lock:
            seen = self.looking.get((session, chat))
        if seen and seen.until > time.monotonic():
            self.publish(seen.others, {'type': 'typing', 'chat': chat, 'person': seen.person})

    # The end of a login, and new rights

    def end(self, person, but=None):
        """The logins of this person ended, all but one."""
        bus.tell('end', person, but)
        self.end_here(person, but)

    def end_here(self, person, but=None):
        with self.lock:
            lines = [x for x in self.lines.get(person, []) if x.session != but]
            self.looking = {k: v for k, v in self.looking.items() if v.person != person or k[0] == but}
        for line in lines:
            line.close()

    def forget(self, person):
        """The rights of this person changed: a chat has to be opened again before typing in it is shown."""
        bus.tell('forget', person)
        self.forget_here(person)

    def forget_here(self, person):
        with self.lock:
            self.looking = {k: v for k, v in self.looking.items() if v.person != person}

    def end_session(self, session):
        bus.tell('end_session', session)
        self.end_session_here(session)

    def end_session_here(self, session):
        with self.lock:
            lines = [x for some in self.lines.values() for x in some if x.session == session]
            self.looking = {k: v for k, v in self.looking.items() if k[0] != session}
        for line in lines:
            line.close()

    def heard(self, who, what, given):
        """Another process did this."""
        if what == 'who':
            self.tell_people()
        elif what == 'people':
            self.people_far(who, *given)
        elif what in ('publish', 'stale', 'look', 'end', 'forget', 'end_session'):
            getattr(self, f'{what}_here')(*given)

    def save_gone(self, everybody=False):
        """`everybody`: also who is there now, for the day on which the laptop is switched off without a goodbye."""
        from .models import ChatPerson
        with self.lock:
            gone, self.gone = self.gone, {}
            if everybody:
                gone = {**gone, **dict.fromkeys(self.lines, timezone.now())}
        try:
            for person, on in gone.items():
                ChatPerson.objects.update_or_create(person=person, defaults={'last_online': on})
        except Exception:  # the database is away for a moment. It is tried again
            with self.lock:
                self.gone = {**gone, **self.gone}

    def keep(self):
        n = 0
        while True:
            time.sleep(PING)
            n += 1
            self.tell_people()
            with self.lock:
                lines = [x for some in self.lines.values() for x in some]
            for line in lines:
                try:
                    if logged_in(line, n % LOOK == 0):
                        line.ping()
                    else:
                        line.close()
                except Exception:  # such as a database that is away for a moment. The line is looked at again
                    continue
            if self.gone or n % LOOK == 0:
                self.save_gone(n % LOOK == 0)
            if n % LOOK == 0:
                close_old_connections()


NOTICES = threading.Lock()


def notice_key(person):
    return 'notices:' + person.encode().hex()


def kept_notices(person):
    """What came while this person was away. Only once."""
    with NOTICES:
        texts = cache.get(notice_key(person), [])
        if texts:
            cache.delete(notice_key(person))
    return texts


def pack(event):
    return json.dumps(event, ensure_ascii=False).encode()


def event_of(data):
    """As a server-sent event. None: only a sign that the line is open."""
    return b': \n\n' if data is None else b'data: ' + data + b'\n\n'


def logged_in(line, with_database):
    store = import_module(settings.SESSION_ENGINE).SessionStore(line.session)
    if not store.exists(line.session):
        return False
    if not with_database:
        return True
    from accounts.vendors import of_login
    if line.person.startswith('v:'):
        return of_login(store.get('vendor')) is not None
    return get_user(SimpleNamespace(session=store)).is_authenticated


bus, hub = Bus(), Hub()


def new_ticket(person, session):
    """A page cannot send a login along when it opens a WebSocket, and another site could open one with the cookie of this browser.
    So a page first asks for a ticket, as with every other call. It is good once, for some seconds."""
    ticket = secrets.token_urlsafe(32)
    cache.set('line:' + ticket.encode().hex(), [person, session], TICKET)
    return ticket


USED = threading.Lock()


def use_ticket(ticket):
    key = 'line:' + str(ticket)[:100].encode().hex()
    with USED:
        kept = cache.get(key)
        cache.delete(key)
    return kept


def own_page(request):
    """Opened by our own page, and not by another web site. Browsers always say who opens a WebSocket."""
    origin = request.headers.get('Origin', '')
    return bool(origin) and (origin == settings.WEB_ORIGIN or urlsplit(origin).netloc == request.get_host())


def open_socket(request):
    keep, key = request.environ.get('kalyani.keep'), request.headers.get('Sec-WebSocket-Key', '')
    if not keep or request.headers.get('Upgrade', '').lower() != 'websocket' or request.headers.get('Sec-WebSocket-Version') != '13' or not socket.good_key(key):
        return HttpResponse(status=404)  # the page takes the other kind of line then
    kept = own_page(request) and use_ticket(request.GET.get('ticket', ''))
    if not kept:
        return HttpResponse(status=403)
    keep(*kept, key)
    return HttpResponse()


def open_line(request, person):
    session = request.session.session_key
    keep = request.environ.get('kalyani.keep')
    if keep:
        keep(person, session)
        answer = StreamingHttpResponse(iter(()), content_type='text/event-stream')
    else:
        answer = StreamingHttpResponse(Line(person, session).read(), content_type='text/event-stream')
    answer['Cache-Control'] = 'no-store'
    answer['X-Accel-Buffering'] = 'no'
    answer['Content-Encoding'] = 'identity'  # else it is packed, and waits until there is enough to pack
    return answer


def serve(application, **settings_):
    """waitress, with open lines. An open line is only a socket in its list and uses no thread and no database connection."""
    from waitress.channel import HTTPChannel
    from waitress.server import create_server
    from waitress.task import WSGITask

    class ChannelLine:
        """Server-sent events."""

        def __init__(self, channel, chunked, person, session):
            self.channel, self.chunked, self.person, self.session = channel, chunked, person, session

        def send(self, data):
            data = event_of(data)
            return self.write(b'%X\r\n%s\r\n' % (len(data), data) if self.chunked else data)

        def ping(self):
            return self.send(None)

        def write(self, data):
            channel = self.channel
            with channel.outbuf_lock:
                if not channel.connected or channel.will_close or channel.total_outbufs_len > MOST_WAITING:
                    gone = True
                else:
                    gone = False
                    channel.write_soon(data)
            if gone:
                self.close()
                return False
            channel.server.pull_trigger()
            return True

        def close(self):
            hub.remove(self)
            self.channel.will_close = True
            self.channel.server.pull_trigger()

        def received(self, data):
            """Nothing comes over this kind."""

    class SocketLine(ChannelLine):
        """A WebSocket."""

        def __init__(self, channel, person, session):
            super().__init__(channel, False, person, session)
            self.reader, self.alive, self.typed = socket.Reader(), time.monotonic(), 0

        def send(self, data):
            return self.write(socket.frame(data))

        def ping(self):
            if time.monotonic() - self.alive > LOST:
                self.close()
                return False
            # The browser answers the first by itself, and the page sees only the second
            return self.write(socket.frame(b'', socket.PING) + socket.frame(b'{"type":"ping"}'))

        def close(self, code=socket.AWAY):
            channel = self.channel
            hub.remove(self)
            with channel.outbuf_lock:
                if channel.connected and not channel.will_close and not channel.close_when_flushed:
                    channel.write_soon(socket.closing(code))
                    channel.close_when_flushed = True
            channel.server.pull_trigger()

        def received(self, data):
            """In the one thread of all sockets, so nothing here may wait for anything."""
            self.alive = now = time.monotonic()
            try:
                for kind, body in self.reader.read(data):
                    if kind == socket.CLOSE:
                        self.close(1000)
                    elif kind == socket.PING:
                        self.write(socket.frame(body, socket.PONG))
                    elif kind == socket.TEXT and now - self.typed > 1:
                        given = json.loads(body)
                        if isinstance(given, dict) and given.get('type') == 'typing' and isinstance(given.get('chat'), int):
                            self.typed = now
                            hub.typing(self.session, given['chat'])
            except socket.Broken as error:
                self.close(error.code)
            except ValueError:
                self.close(socket.WRONG)

    class LiveTask(WSGITask):
        kept = None

        def get_environment(self):
            return {**super().get_environment(), 'kalyani.keep': self.keep}

        def keep(self, person, session, key=None):
            self.kept = person, session, key

        def write(self, data):
            """The head of a WebSocket is not one of a page (see finish)."""
            if not (self.kept and self.kept[2]):
                super().write(data)

        def finish(self):
            if not self.kept or not self.status.startswith('200'):
                return super().finish()
            person, session, key = self.kept
            if key:
                self.wrote_header = True
                self.channel.write_soon(f'HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: {socket.accept(key)}\r\n\r\n'.encode())
                self.channel.line = SocketLine(self.channel, person, session)
            else:
                self.write(b'')  # the head of the answer
                self.channel.line = ChannelLine(self.channel, self.chunked_response, person, session)
            self.close_on_finish = False
            hub.add(self.channel.line)

    class LiveChannel(HTTPChannel):
        task_class = LiveTask
        line = None

        def readable(self):  # also to see that the browser went away
            return not (self.will_close or self.close_when_flushed) if self.line else super().readable()

        def received(self, data):
            return self.line.received(data) if self.line else super().received(data)

        def handle_write(self):
            """More than one thread writes to an open line, so always with the lock."""
            if not self.line:
                return super().handle_write()
            if self.total_outbufs_len:
                self._flush_exception(self._flush_some_if_lockable)
            if self.will_close or self.close_when_flushed and not self.total_outbufs_len:
                self.handle_close()

        def handle_close(self):
            super().handle_close()
            if self.line:
                hub.remove(self.line)

    server = create_server(application, **settings_)
    server.channel_class = LiveChannel
    return server
