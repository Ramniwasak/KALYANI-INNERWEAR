"""Work that nobody has to wait for. One after the other, in a thread of its own, and tried again when it fails.

The jobs wait in Redis, so those that were not done yet go on after a restart. Without Redis they wait in the memory. So only
work belongs here that is also found in another way when it gets lost, or that is not important for long.
"""
import json
import logging
import threading
import time
from importlib import import_module

from django.db import close_old_connections

from .fast import START, Down, redis

log = logging.getLogger(__name__)
#: Name -> what does it
JOBS = {'scan': ('chat.files', 'scan_one'), 'notice': ('server.notices', 'send')}
WAITING, DOING = START + 'jobs', START + 'jobs-doing'
WAITS = (5, 30, 120)  # seconds before the next tries
LOOK = 30  # seconds. Usually a new job wakes the thread at once
here = []  # jobs without Redis
again = []  # (when, job): failed, and tried again
wake = threading.Event()
lock = threading.Lock()
done = {'done': 0, 'failed': 0}  # for the speed report


def later(name, *given):
    """After the save, so in a transaction with on_commit."""
    job = json.dumps({'name': name, 'given': given, 'on': time.time()})
    try:
        redis.do(lambda r: r.lpush(WAITING, job))
    except Down:
        here.append(job)
    wake.set()


def next_job():
    """The job, and whether it is in Redis."""
    with lock:
        due = next((x for x in again if x[0] <= time.monotonic()), None)
        if due:
            again.remove(due)
            return due[1], due[2]
        if here:
            return here.pop(0), False
    try:
        job = redis.do(lambda r: r.lmove(WAITING, DOING, 'RIGHT', 'LEFT'))
    except Down:
        return None, False
    return job and job.decode(), True


def one():
    """Does one job. False when there is none."""
    job, kept = next_job()
    if not job:
        return False
    asked = json.loads(job)
    tries = asked.get('tries', 0)
    try:
        module, name = JOBS[asked['name']]
        getattr(import_module(module), name)(*asked['given'])
        done['done'] += 1
        new = None
    except Exception:
        log.exception('The job %s failed (try %s)', asked['name'], tries + 1)
        done['failed'] += 1
        new = json.dumps({**asked, 'tries': tries + 1}) if tries < len(WAITS) else None
    if kept:
        try:
            redis.do(lambda r: [r.lrem(DOING, 1, job), new and r.lpush(DOING, new)])
        except Down:
            pass
    if new:
        with lock:
            again.append((time.monotonic() + WAITS[tries], new, kept))
    return True


def left_over():
    """Jobs that were being done when the server stopped."""
    try:
        while redis.do(lambda r: r.lmove(DOING, WAITING, 'LEFT', 'RIGHT')):
            pass
    except Down:
        pass


def work():
    looked = False
    while True:
        try:
            if redis.up and not looked:
                looked = True
                left_over()
            while one():
                close_old_connections()
        except Exception:
            log.exception('The jobs stopped for a moment')
        with lock:
            soonest = min((x[0] for x in again), default=None)
        wake.wait(LOOK if soonest is None else max(0.1, min(LOOK, soonest - time.monotonic())))
        wake.clear()


def begin():
    threading.Thread(target=work, daemon=True).start()
