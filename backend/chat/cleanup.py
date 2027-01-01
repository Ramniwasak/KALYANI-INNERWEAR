"""Deletes the chats of POs that were completed long enough ago. Once a day, at night or soon after the start of the laptop.

It reads only the POs whose day has come, looks at each of them again, and deletes in small parts. When it is stopped in the
middle, the day stays in the PO and the next run goes on. Business documents and kept decisions stay.
"""
import logging
import threading
import time
from datetime import timedelta

from django.db import close_old_connections, transaction
from django.utils import timezone

from masters.views import ONE
from purchase.models import PurchaseOrder

from . import files, lifecycle
from .models import CHAT_FILE, REMOVED, SCANNING, Chat, Document, Member, Message

log = logging.getLogger(__name__)
PART = 500  # messages in one go, so that nobody waits for it
SOFTWARE = 'Kalyani'  # who did it, in the history
NIGHT = 3  # o'clock
SOON = 10 * 60  # seconds after the start, because a laptop is often off at night
last = {}  # of the newest run, for the speed report


def part_of(code, now):
    """One part. Gives (messages, files) and whether more is left. The PO is looked at again each time, because it can be
    opened again or held meanwhile."""
    with ONE, transaction.atomic():
        order = PurchaseOrder.objects.select_for_update().filter(code=code, chat_delete_on__lte=now).first()
        if order is None or order.legal_hold or not order.completed_on:
            return 0, 0, False
        if lifecycle.Status(order).name not in lifecycle.ENDED:
            lifecycle.settle(order, False, SOFTWARE)
            return 0, 0, False
        chats = list(Chat.objects.filter(order=order))
        rows = list(Message.objects.filter(chat__in=chats, kept_by='').order_by('pk').values_list('pk', 'document_id')[:PART])
        Message.objects.filter(pk__in=[pk for pk, _ in rows]).delete()
        documents = {d for _, d in rows if d}
        documents -= set(Message.objects.filter(document__in=documents).values_list('document_id', flat=True))
        # A file that was given a business type meanwhile is not a chat file any more
        gone = Document.objects.filter(pk__in=documents, kind=CHAT_FILE).update(status=REMOVED)
        more = len(rows) == PART
        if not more:
            for chat in chats:
                left = Message.objects.filter(chat=chat).order_by('-pk').values_list('pk', flat=True).first()
                if left:  # only decisions that were kept
                    Chat.objects.filter(pk=chat.pk).update(last_message=left)
                    Member.objects.filter(chat=chat).update(unread=0)
                else:
                    Member.objects.filter(chat=chat).delete()
                    Chat.objects.filter(pk=chat.pk).delete()
            lifecycle.write(order, chat_delete_on=None)
    return len(rows), gone, more


def clean(code, now):
    messages = removed = 0
    more = True
    while more:
        m, f, more = part_of(code, now)
        messages, removed = messages + m, removed + f
    if messages:
        lifecycle.log(code, 'Chat deleted', SOFTWARE, f'{messages} messages, {removed} chat files')
        lifecycle.tell(code)
    return messages, removed


def run(now=None):
    started, now = time.monotonic(), now or timezone.now()
    found = {'on': now.isoformat(), 'orders': 0, 'messages': 0, 'files': 0, 'failed': 0}
    for code in list(PurchaseOrder.objects.filter(chat_delete_on__lte=now).order_by('chat_delete_on').values_list('code', flat=True)):
        try:
            found['messages'] += clean(code, now)[0]
            found['orders'] += 1
        except Exception:  # the others still go. This one is tried again the next day
            log.exception('The chat of %s could not be deleted', code)
            found['failed'] += 1
    found['files'] = files.sweep()
    found['ms'] = round((time.monotonic() - started) * 1000)
    last.clear()
    last.update(found)
    return found


def next_night(now):
    day = timezone.localtime(now).replace(hour=NIGHT, minute=0, second=0, microsecond=0)
    return day if day > now else day + timedelta(days=1)


def forever():
    try:
        for pk in list(Document.objects.filter(status=SCANNING).values_list('pk', flat=True)):
            files.scan_one(pk)
    except Exception:
        log.exception('The virus check after the start failed')
    wait = SOON
    while True:
        close_old_connections()
        time.sleep(wait)
        try:
            run()
        except Exception:
            log.exception('The daily cleaning failed')
        wait = max(60, (next_night(timezone.now()) - timezone.now()).total_seconds())


def start():
    threading.Thread(target=forever, daemon=True).start()
