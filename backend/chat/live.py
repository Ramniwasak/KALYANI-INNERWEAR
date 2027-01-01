"""New messages come to the screens by themselves, over one open line for each browser (server-sent events). Nobody asks the
database again and again whether there is something new.

Who is online, who types and which chat a browser looks at is only in the memory of this one process, never in the database.
On the laptop, waitress holds the open lines without a thread for each (LiveChannel). Another server uses a thread for each.
"""
import json
import queue
import threading
import time
from importlib import import_module
from types import SimpleNamespace

from django.conf import settings
from django.contrib.auth import get_user
from django.db import close_old_connections
from django.http import StreamingHttpResponse
from django.utils import timezone

PING = 25  # seconds. Also shows that the other end is still there
LOOK = 24  # every so many pings it is checked that the login is still good
OPEN = 15 * 60  # an open chat counts as looked at for so long after it was last read
MOST_WAITING = 512 * 1024  # bytes that a browser did not take yet. Then the line closes, and the browser asks for what it missed
MOST_LINES = 6  # for one login


class Line:
    """One open browser. This kind keeps its thread; the one of waitress is below."""

    def __init__(self, person, session):
        self.person, self.session, self.waiting = person, session, queue.Queue(1000)

    def send(self, data):
        try:
            self.waiting.put_nowait(data)
            return True
        except queue.Full:
            self.close()
            return False

    def close(self):
        hub.remove(self)
        while True:
            try:
                return self.waiting.put_nowait(None)
            except queue.Full:
                self.waiting.get()

    def read(self):
        hub.add(self)
        try:
            while (data := self.waiting.get()) is not None:
                yield data
        finally:
            hub.remove(self)


class Hub:
    def __init__(self):
        self.lock = threading.RLock()
        self.lines = {}  # person -> open lines
        self.looking = {}  # (session, chat) -> who looks, who is at the other side, until when
        self.gone = {}  # person -> when the last line closed. Saved by `keep`, because a line can close where no question to the database may be asked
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

    def online(self, people):
        with self.lock:
            return any(p in self.lines for p in people)

    def there(self, people):
        with self.lock:
            return {p for p in people if p in self.lines}

    def publish(self, people, event, since=None):
        data = pack(event)
        with self.lock:
            lines = [x for p in set(people) for x in self.lines.get(p, [])]
        for line in lines:
            line.send(data)
        self.sent += len(lines)
        if since and lines:
            self.late = [*self.late[-199:], time.monotonic() - since]

    def look(self, session, chat, person, others):
        """This browser looks at this chat now. `others` are the people it writes to."""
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

    def tell_online(self, person, on):
        with self.lock:
            to = {(v.person, chat) for (_, chat), v in self.looking.items() if person in v.others}
            still = {(v.person, chat): any(p in self.lines for p in v.others) for (_, chat), v in self.looking.items()}
        for p, chat in to:
            self.publish([p], {'type': 'online', 'chat': chat, 'on': on or still[p, chat], 'at': timezone.now().isoformat()})

    def end(self, person, but=None):
        """The logins of this person ended, all but one."""
        with self.lock:
            lines = [x for x in self.lines.get(person, []) if x.session != but]
            self.looking = {k: v for k, v in self.looking.items() if v.person != person or k[0] == but}
        for line in lines:
            line.close()

    def forget(self, person):
        """The rights of this person changed: a chat has to be opened again before typing in it is shown."""
        with self.lock:
            self.looking = {k: v for k, v in self.looking.items() if v.person != person}

    def end_session(self, session):
        with self.lock:
            lines = [x for some in self.lines.values() for x in some if x.session == session]
            self.looking = {k: v for k, v in self.looking.items() if k[0] != session}
        for line in lines:
            line.close()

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
            with self.lock:
                lines = [x for some in self.lines.values() for x in some]
            for line in lines:
                try:
                    if logged_in(line, n % LOOK == 0):
                        line.send(b': \n\n')
                    else:
                        line.close()
                except Exception:  # such as a database that is away for a moment. The line is looked at again
                    continue
            if self.gone or n % LOOK == 0:
                self.save_gone(n % LOOK == 0)
            if n % LOOK == 0:
                close_old_connections()


def pack(event):
    return b'data: ' + json.dumps(event, ensure_ascii=False).encode() + b'\n\n'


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


hub = Hub()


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
        def __init__(self, channel, chunked, person, session):
            self.channel, self.chunked, self.person, self.session = channel, chunked, person, session

        def send(self, data):
            channel = self.channel
            with channel.outbuf_lock:
                if not channel.connected or channel.will_close or channel.total_outbufs_len > MOST_WAITING:
                    gone = True
                else:
                    gone = False
                    channel.write_soon(b'%X\r\n%s\r\n' % (len(data), data) if self.chunked else data)
            if gone:
                self.close()
                return False
            channel.server.pull_trigger()
            return True

        def close(self):
            hub.remove(self)
            self.channel.will_close = True
            self.channel.server.pull_trigger()

    class LiveTask(WSGITask):
        kept = None

        def get_environment(self):
            return {**super().get_environment(), 'kalyani.keep': self.keep}

        def keep(self, person, session):
            self.kept = person, session

        def finish(self):
            if not self.kept or not self.status.startswith('200'):
                return super().finish()
            self.write(b'')  # the head of the answer
            self.close_on_finish = False
            self.channel.line = ChannelLine(self.channel, self.chunked_response, *self.kept)
            hub.add(self.channel.line)

    class LiveChannel(HTTPChannel):
        task_class = LiveTask
        line = None

        def readable(self):  # to see that the browser went away
            return not self.will_close if self.line else super().readable()

        def received(self, data):
            return False if self.line else super().received(data)

        def handle_write(self):
            """More than one thread writes to an open line, so always with the lock."""
            if not self.line:
                return super().handle_write()
            if self.total_outbufs_len:
                self._flush_exception(self._flush_some_if_lockable)
            if self.will_close:
                self.handle_close()

        def handle_close(self):
            super().handle_close()
            if self.line:
                hub.remove(self.line)

    server = create_server(application, **settings_)
    server.channel_class = LiveChannel
    return server
