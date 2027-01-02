"""Redis: a fast memory beside MySQL, for what may be lost. Logins, counted wrong tries, lists that were read already, waiting
notices and jobs. Everything that must stay is in MySQL, always.

The software never needs Redis. Each value is also kept in the memory of this server, so when Redis is off, or stops in the
middle of the work, everything goes on and nobody is logged out. `redis.up` says whether it answers. Only the thread `watch`
waits for a Redis that is away, never a person.
"""
import json
import logging
import threading
import time
from collections import defaultdict

from django.conf import settings
from django.core.cache.backends.base import DEFAULT_TIMEOUT
from django.core.cache.backends.locmem import LocMemCache

log = logging.getLogger(__name__)
START = 'kalyani:'  # of every name that we use there
WAIT = 0.5  # seconds for an answer. It is on this computer, or in the same network
AGAIN = 3  # seconds between two looks at a Redis that is away


class Down(Exception):
    """Redis does not answer now."""


class Redis:
    def __init__(self):
        self.url, self.client, self.up, self.errors = '', None, False, 0
        self.lock = threading.Lock()
        self.watching = None
        self.back = []  # what has to be done when it answers again, before anybody uses it

    def use(self, url):
        """From now on this Redis is looked for. The address has its password, so it is never written to a log."""
        self.url, self.up = url, False
        with self.lock:
            if self.watching is None:
                self.watching = threading.Thread(target=self.watch, daemon=True)
                self.watching.start()

    def do(self, fn):
        """What `fn` gives with the client, or Down at once."""
        if not self.up:
            raise Down
        try:
            return fn(self.client)
        except self.problems as error:
            self.up = False
            self.errors += 1
            log.warning('Redis does not answer (%s). The software goes on without it.', type(error).__name__)
            raise Down from error

    def connect(self):
        """Every wait has an end, so that a Redis which hangs cannot hold up a page."""
        import redis  # not there on a laptop that did not get it yet, see program.py
        from redis.backoff import NoBackoff
        from redis.retry import Retry
        self.problems = (redis.RedisError, OSError)
        client = redis.Redis.from_url(self.url, socket_timeout=WAIT, socket_connect_timeout=WAIT, retry=Retry(NoBackoff(), 0), health_check_interval=30)
        client.ping()
        for fn in self.back:
            fn(client)
        self.client, self.up = client, True
        for fn in self.back:  # what came in the moment between
            fn(client)

    def watch(self):
        while True:
            if self.url and not self.up:
                try:
                    self.connect()
                except Exception as error:  # not there yet, or its library is not
                    log.debug('Redis is away: %s', error)
            time.sleep(AGAIN)

    def about(self):
        """For the speed report: name and value."""
        if not self.url:
            return [{'name': 'Redis', 'value': 'not in use'}]
        try:
            got = self.do(lambda r: {**r.info('memory'), **r.info('clients'), 'keys': r.dbsize()})
        except Down:
            return [{'name': 'Redis', 'value': 'off, the software works without it'}]
        return [{'name': 'Redis', 'value': 'on'}, {'name': 'Redis, things kept', 'value': str(got['keys'])}, {'name': 'Redis, times it was away', 'value': str(self.errors)}]


redis = Redis()


def pack(value):
    """Only bytes and JSON. Python's own way (pickle) could run a program that somebody put into Redis."""
    return b'b' + value if isinstance(value, bytes) else b'j' + json.dumps(value, separators=(',', ':')).encode()


def unpack(data):
    return data[1:] if data[:1] == b'b' else json.loads(data[1:])


missed = defaultdict(set)  # name of the cache -> keys that were changed while Redis was away


def catch_up(client):
    """Redis is back. What changed meanwhile goes there first, so that a login which ended is not there again."""
    for name, keys in list(missed.items()):
        cache = Cache(name, {})
        while keys:
            key = keys.pop()
            try:
                value = LocMemCache.get(cache, key)
                if value is None:
                    client.delete(cache.key(key))
                else:
                    client.set(cache.key(key), pack(value), ex=cache.left(key))
            except BaseException:
                keys.add(key)
                raise


redis.back.append(catch_up)


class Cache(LocMemCache):
    """In Redis and in the memory of this server. Redis is asked first. When it is away, or dropped the value to make room, the
    memory has it, and it goes back into Redis."""

    def __init__(self, name, params):
        super().__init__(name, params)
        self.name = name  # Django makes one of these for each thread. What they keep is the same

    def key(self, key, version=None):
        return START + self.name + ':' + self.make_key(key, version)

    def write(self, key, change):
        """`change` gets the client and the name there."""
        name = self.key(key)
        try:
            redis.do(lambda r: change(r, name))
        except Down:
            if redis.url:
                missed[self.name].add(key)

    def left(self, key):
        """Seconds until the value in the memory ends, or None when it has no end."""
        end = self._expire_info.get(self.make_key(key))
        return None if end is None else max(1, int(end - time.time()))

    def get(self, key, default=None, version=None):
        try:
            data = redis.do(lambda r: r.get(self.key(key, version)))
            if data is not None:
                return unpack(data)
        except Down:
            return super().get(key, default, version)
        value = super().get(key, None, version)
        if value is None:
            return default
        self.write(key, lambda r, name: r.set(name, pack(value), ex=self.left(key), nx=True))
        return value

    def set(self, key, value, timeout=DEFAULT_TIMEOUT, version=None):
        super().set(key, value, timeout, version)
        data, end = pack(value), self.default_timeout if timeout is DEFAULT_TIMEOUT else timeout
        if end is not None and end <= 0:
            return self.write(key, lambda r, name: r.delete(name))
        self.write(key, lambda r, name: r.set(name, data, ex=None if end is None else max(1, int(end))))

    def add(self, key, value, timeout=DEFAULT_TIMEOUT, version=None):
        if self.get(key, version=version) is not None:
            return False
        self.set(key, value, timeout, version)
        return True

    def has_key(self, key, version=None):
        return self.get(key, version=version) is not None

    def delete(self, key, version=None):
        there = super().delete(key, version)
        self.write(key, lambda r, name: r.delete(name))
        return there

    def touch(self, key, timeout=DEFAULT_TIMEOUT, version=None):
        value = self.get(key, version=version)
        if value is None:
            return False
        self.set(key, value, timeout, version)
        return True

    def incr(self, key, delta=1, version=None):
        value = self.get(key, version=version)
        if value is None:
            raise ValueError(key)
        self.set(key, value + delta, self.left(key), version)
        return value + delta

    def clear(self):
        super().clear()
        try:
            redis.do(lambda r: [r.delete(k) for k in r.scan_iter(f'{START}{self.name}:*')])
        except Down:
            pass


def begin():
    """Looks for the Redis of REDIS_URL, such as the one of docker-compose.yml."""
    if settings.REDIS_URL:
        redis.use(settings.REDIS_URL)
