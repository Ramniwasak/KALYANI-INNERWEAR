"""How fast the server is, for the main admin: what each call costs, and what MySQL says about itself. Counted in memory since
the start, so it costs next to nothing and writes nothing."""
import threading
import time

from django.db import connection

from server import backup, jobs
from server.fast import redis

from .live import hub

SLOW = 0.3  # seconds
STARTED, CPU = time.time(), time.process_time()
lock = threading.Lock()
calls, slow = {}, []
MYSQL = {'Threads_connected': 'Connections now', 'Max_used_connections': 'Most connections at once', 'Questions': 'Questions in all', 'Com_select': 'Reads', 'Com_insert': 'New rows (statements)',
         'Com_update': 'Changes (statements)', 'Com_delete': 'Deletes (statements)', 'Slow_queries': 'Slow, by the limit of MySQL'}


class Count:
    """Around every call: how long it took, and how many questions went to the database."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        if not request.path.startswith('/api/'):
            return self.get_response(request)
        number, spent, started = 0, 0.0, time.monotonic()

        def count(execute, sql, params, many, context):
            nonlocal number, spent
            start = time.monotonic()
            try:
                return execute(sql, params, many, context)
            finally:
                took = time.monotonic() - start
                number, spent = number + 1, spent + took
                if took > SLOW:
                    with lock:  # the words of the question, never the values in it
                        slow[:] = [*slow[-19:], {'sql': ' '.join(str(sql).split())[:300], 'ms': round(took * 1000), 'on': time.time()}]
        with connection.execute_wrapper(count):
            response = self.get_response(request)
        took = time.monotonic() - started
        route = f'{request.method} {getattr(request.resolver_match, "route", "?")}'
        with lock:
            c = calls.setdefault(route, [0, 0.0, 0.0, 0, 0.0, 0, 0])
            c[0] += 1
            c[1] += took
            c[2] = max(c[2], took)
            c[3] += number
            c[4] += spent
            c[5] += response.status_code >= 500
            c[6] += response.headers.get('X-Same') == '1'
        return response


def make():
    from . import cleanup
    from .models import REMOVED, SCANNING, Document, Message
    ms = lambda s: round(s * 1000, 1)  # noqa: E731
    with lock:
        rows = [{'call': k, 'count': c[0], 'ms': ms(c[1] / c[0]), 'most': ms(c[2]), 'questions': round(c[3] / c[0], 1), 'sqlMs': ms(c[4] / c[0]), 'errors': c[5], 'same': c[6]} for k, c in calls.items()]
        slowest = list(slow)
    with hub.lock:
        lines, people, late = sum(map(len, hub.lines.values())), len(hub.lines), sorted(hub.late)
    mysql = []
    if connection.vendor == 'mysql':
        with connection.cursor() as cursor:
            cursor.execute('show global status where Variable_name in %s', [tuple(MYSQL)])
            got = dict(cursor.fetchall())
        mysql = [{'name': name, 'value': got.get(k, '')} for k, name in MYSQL.items()]
    mysql += [*redis.about(), {'name': 'Background jobs done', 'value': str(jobs.done['done'])}, {'name': 'Background jobs that failed', 'value': str(jobs.done['failed'])},
              {'name': 'Last backup', 'value': backup.last['on'][:16].replace('T', ' ') + (', with a problem' if backup.last['problems'] else '') if backup.last else 'not since the start'}]
    sizes = Document.objects.exclude(status=REMOVED).values('file').distinct().values_list('file', 'size')
    up = time.time() - STARTED
    return {
        'since': STARTED, 'cpu': round(100 * (time.process_time() - CPU) / max(up, 1), 1), 'calls': sorted(rows, key=lambda r: -r['count'] * r['ms'])[:40], 'slow': slowest[::-1], 'mysql': mysql,
        'chat': {'people': people, 'lines': lines, 'sent': hub.sent, 'ms': ms(late[len(late) // 2]) if late else None, 'messages': Message.objects.count()},
        'documents': {'count': Document.objects.exclude(status=REMOVED).count(), 'bytes': sum(s for _, s in sizes), 'checking': Document.objects.filter(status=SCANNING).count()},
        'cleanup': cleanup.last or None,
    }
