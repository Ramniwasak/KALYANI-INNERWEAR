"""The API of the chats and documents. It answers users and vendors, so every call asks people.py what this person may see."""
import json
import time
from datetime import timedelta

from django.db import IntegrityError, transaction
from django.db.models import BigIntegerField, Case, F, Max, Q, Value, When
from django.http import FileResponse, HttpResponse, JsonResponse
from django.utils import timezone
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_protect
from django.views.decorators.http import require_POST
from rest_framework.response import Response

from accounts.base import Base, Refused
from accounts.views import IsAdmin
from masters.views import ONE, plain, stamp
from purchase.models import PurchaseOrder
from store.models import Check, GateEntry, ProductionReturn, Receipt, Stock, SupplierReturn
from store.models import Issue as MaterialIssue

from . import files, lifecycle, report
from .live import hub, new_ticket, open_line
from .models import CHAT_FILE, KINDS, PO_TEAM, READY, REMOVED, SCANNING, Chat, ChatHistory, ChatPerson, Document, DocumentLink, Member, Message
from .people import PO, ChatBase, find_room, my_chats, my_document, need_record, number, room_of, same_side, vendor_people, who_gets

PAGE = 30
LONGEST = 4000
MANY = 200  # messages in one go, on the way up to one that was searched
EDIT, DELETE = timedelta(minutes=15), timedelta(hours=1)  # how long after sending. The other side acts on what it read
REACTIONS = ('👍', '❤️', '😂', '😮', '😢', '🙏', '✅', '❌')
PINS, FORWARDS = 5, 5
PICTURE = 100 * 1024  # bytes
protected = method_decorator(csrf_protect, name='dispatch')


def document_json(d):
    return {'id': d.pk, 'name': d.name, 'kind': d.kind, 'type': d.type, 'size': d.size, 'status': d.status, 'scanned': d.scanned}


def message_json(m, quoted=None):
    d = m.document
    return {'edited': bool(m.edited_on), 'deleted': bool(m.deleted_on), 'forwarded': m.forwarded, 'reactions': json.loads(m.reactions or '{}'), 'id': m.pk, 'from': m.sender, 'name': m.name, 'text': m.text, 'on': stamp(m.sent_on), 'form': m.form, 'kept': m.kept_by, 'document': document_json(d) if d else None,
            'reply': quote_json(quoted) if quoted else None}


def quote_json(m):
    return {'id': m.pk, 'from': m.sender, 'name': m.name, 'text': m.text[:200], 'file': m.document.name if m.document else '', 'deleted': bool(m.deleted_on)}


def with_replies(chat, rows):
    """The messages, each with the one it answers. One more question for the whole page, and only when there is an answer in it."""
    wanted = {m.reply_to for m in rows if m.reply_to}
    quoted = Message.objects.filter(chat=chat, pk__in=wanted).prefetch_related('document').in_bulk() if wanted else {}
    return [message_json(m, quoted.get(m.reply_to)) for m in rows]


def messages_of(chat, before=None, after=None, back_to=None):
    """One page, and whether there is more. The place of the next page is the number of a message, so a page costs the same
    however long the chat is."""
    # The documents in a question of their own: with a join MySQL sorts the whole chat first (measured with 100,000 messages)
    found = Message.objects.filter(chat=chat).prefetch_related('document')
    if after is not None:
        rows = list(found.filter(pk__gt=after).order_by('pk')[:PAGE + 1])
        return with_replies(chat, rows[:PAGE]), len(rows) > PAGE
    size = PAGE
    if back_to:  # all down to this one, and a few more so that it does not stand at the edge
        size = min(MANY, Message.objects.filter(chat=chat, pk__gte=back_to, pk__lt=before).count() + 10)
    rows = list((found.filter(pk__lt=before) if before else found).order_by('-pk')[:size + 1])
    return with_replies(chat, rows[:size][::-1]), len(rows) > size


def pins(chat):
    """The pinned messages that are still there, in their order."""
    ids = [int(x) for x in chat.pinned.split(',') if x]
    found = Message.objects.filter(chat=chat, deleted_on=None).prefetch_related('document').in_bulk(ids) if ids else {}
    return [found[x] for x in ids if x in found]


def pictures(keys):
    """Who of them has a picture, and since when, so that a browser asks for each only once."""
    return {p: stamp(on) for p, on in ChatPerson.objects.filter(person__in=keys, picture_on__isnull=False).values_list('person', 'picture_on')}


def last_seen(people):
    """When the last of them was there. Who left a moment ago is not in the database yet."""
    now = [hub.gone[p] for p in people if p in hub.gone]
    return max([*now, *ChatPerson.objects.filter(person__in=people, last_online__isnull=False).values_list('last_online', flat=True)], default=None)


def chat_json(chat):
    return {'id': chat.pk, 'kind': chat.kind, 'title': chat.order_id, 'order': chat.order_id, 'vendor': chat.vendor_id, 'vendorCode': chat.vendor.code, 'last': chat.last_message}


def room_json(room):
    me, chat, order, out = room.me, room.chat, room.order, chat_json(room.chat)
    online = hub.online(room.others)
    seen = None if online else last_seen(room.others)
    out |= {'may': not room.closed, 'why': room.closed, 'online': online, 'lastSeen': stamp(seen) if seen else '', 'pinned': [quote_json(m) for m in pins(chat)] if chat.pk else [],
            'pictures': pictures({vendor_key(chat.vendor), *(p for p, _ in room.members)}), 'delivered': room.delivered, 'completedOn': '', 'deleteOn': '', 'status': '', 'deleted': '',
            'seen': max((last for p, last in room.members if not same_side(p, me.key)), default=0), 'lastRead': dict(room.members).get(me.key, 0)}
    gone = None if chat.pk else ChatHistory.objects.filter(about=order.code, what='Chat deleted').aggregate(on=Max('saved_on'))['on']
    out |= {
        'status': room.status.name if me.user or room.status.name in lifecycle.ENDED else 'Open',
        'completedOn': stamp(order.completed_on) if order.completed_on else '', 'deleteOn': stamp(order.chat_delete_on) if order.chat_delete_on else '',
        'deleted': stamp(gone) if gone else '', 'purchaser': order.made_by,
        'lines': [{'name': x.itemName, 'colour': x.colour, 'qty': plain(x.qty), 'unit': x.unit} for x in room.status.lines],
    }
    if me.user:
        out |= {'issue': order.open_issue, 'hold': order.legal_hold, 'mayMark': me.writes_po, 'mayHold': me.may(PO, 'admin')}
    return out


@protected
class TicketView(ChatBase):
    """For a WebSocket, see new_ticket."""

    def post(self, request):
        return Response({'ticket': new_ticket(request.me.key, request.session.session_key)})


class LiveView(ChatBase):
    def get(self, request):
        return open_line(request, request.me.key)


class ListView(ChatBase):
    """The chats of this person, newest first. Read once when the software opens. After that the open line brings each change."""

    def get(self, request):
        me, text = request.me, str(request.GET.get('q') or '').strip()[:100]
        places = my_chats(me)
        new = places.filter(unread__gt=0).count() if not text else 0
        if request.GET.get('before'):
            places = places.filter(chat__last_message__lt=number(request.GET['before']))
        found = {}
        if text:
            names = Q(chat__order__code__icontains=text) | Q(chat__vendor__name__icontains=text)
            if len(text) >= 3:  # only in the chats of this person, and only the newest hits
                # The newest hits of all chats, so that one chat with many hits does not hide the others
                hits = Message.objects.filter(chat__in=places.values('chat'), text__icontains=text).values('chat').annotate(m=Max('pk')).order_by('-m')[:PAGE]
                found = {h['chat']: h['m'] for h in hits}
            places = places.filter(names | Q(chat__in=list(found)))
        if not text and not request.GET.get('before'):
            self.delivered(me)
        places = list(places.select_related('chat__order', 'chat__vendor').order_by('-chat__last_message')[:PAGE + 1])
        more, places = len(places) > PAGE, places[:PAGE]
        last = Message.objects.select_related('document').in_bulk([found.get(p.chat_id, p.chat.last_message) for p in places])
        out = []
        for p in places:
            m = last.get(found.get(p.chat_id, p.chat.last_message))
            order = p.chat.order
            state = 'Completed' if order.completed_on else order.status if me.user else 'Open'
            out.append({**chat_json(p.chat), 'state': state, 'unread': p.unread, 'message': message_json(m) if m else None})
        keys = {vendor_key(p.chat.vendor) for p in places} | {picture_key(me)}
        return Response({'me': me.key, 'chats': out, 'more': more, 'new': new, 'pictures': pictures(keys)})

    @staticmethod
    def delivered(me):
        """A browser that was away is there again. Usually nothing is open, and then this is one question and no change."""
        late = list(my_chats(me).filter(last_delivered__lt=F('chat__last_message')).values_list('pk', 'chat', 'chat__last_message', 'unread'))
        for pk, chat, last, unread in late:
            Member.objects.filter(pk=pk, last_delivered__lt=last).update(last_delivered=last)
            if unread:
                to = set(Member.objects.filter(chat=chat).exclude(person=me.key).values_list('person', flat=True))
                hub.publish(to, {'type': 'delivered', 'chat': chat, 'person': me.key, 'last': last})


class OpenView(ChatBase):
    """What the head of a chat shows, and its newest messages."""

    def get(self, request):
        room = find_room(request.me, request.GET)
        rows, more = messages_of(room.chat) if room.chat.pk else ([], False)
        if room.chat.pk and not room.closed:
            hub.look(request.session.session_key, room.chat.pk, room.me.key, who_gets(room, room.others))
        return Response({'me': room.me.key, 'chat': room_json(room), 'messages': rows, 'more': more})


class MessagesView(ChatBase):
    """Older messages (`before`), or what came while the line was away (`after`)."""

    def get(self, request):
        room = find_room(request.me, {'id': request.GET.get('id')})
        q = request.GET
        rows, more = messages_of(room.chat, **({'after': number(q['after'])} if 'after' in q else {'before': number(q.get('before')), 'back_to': number(q.get('to') or 0)}))
        return Response({'messages': rows, 'more': more})


class FindView(ChatBase):
    """Searches in one chat, the newest hits first."""

    def get(self, request):
        room, text = find_room(request.me, {'id': request.GET.get('id')}), str(request.GET.get('q') or '').strip()[:100]
        if len(text) < 2:
            return Response({'found': []})
        hits = Message.objects.filter(chat=room.chat).filter(Q(text__icontains=text) | Q(document__name__icontains=text)).select_related('document').order_by('-pk')[:50]
        return Response({'found': [{**quote_json(m), 'on': stamp(m.sent_on)} for m in hits]})


def send(me, target, text, form, document=None, reply=None, forwarded=False):
    """Saves a message, and only then tells it to the others. The same `form` twice gives the first message again."""
    started = time.monotonic()
    form = str(form or '')[:40]
    if not form:
        raise Refused('Wrong data')
    with transaction.atomic():
        room = find_room(me, target)
        if room.closed:
            raise Refused(room.closed)
        if not room.chat.pk:
            fresh, _ = Chat.objects.get_or_create(key=room.chat.key, defaults={'kind': room.chat.kind, 'order': room.order, 'vendor': room.chat.vendor, 'made_on': timezone.now()})
            room = room_of(me, fresh)
        # One message after the other in one chat, so that their numbers are in the order in which they can be read
        Chat.objects.select_for_update().get(pk=room.chat.pk)
        if PurchaseOrder.objects.filter(pk=room.order.pk, completed_on__isnull=False).exists():
            raise Refused('This PO is completed. The chat can only be read.')
        first = Message.objects.filter(chat=room.chat, form=form).select_related('document').first()
        if first:
            if first.sender != me.key:
                raise Refused('Wrong data')
            return room.chat, {**with_replies(room.chat, [first])[0], 'delivered': room.delivered >= first.pk}
        reply = number(reply or 0)
        if reply and not Message.objects.filter(chat=room.chat, pk=reply).exists():
            raise Refused('The message you answer is not there any more.')
        if document:
            document.save()
            DocumentLink.objects.create(document=document, page='po', code=room.order.code)
            if document.status == SCANNING:
                document.status = files.scan_soon(document.pk)
        message = Message.objects.create(chat=room.chat, sender=me.key, name=me.name, text=text, document=document, reply_to=reply, form=form, forwarded=forwarded, sent_on=timezone.now())
        Chat.objects.filter(pk=room.chat.pk).update(last_message=message.pk)
        room.chat.last_message = message.pk
        there = set(Member.objects.filter(chat=room.chat).values_list('person', flat=True))
        want = {me.key} | (there and vendor_people(room.chat.vendor) or room.first_members())
        Member.objects.bulk_create([Member(chat=room.chat, person=p) for p in sorted(want - there)])
        Member.objects.filter(chat=room.chat, person=me.key).update(last_read=message.pk, last_delivered=message.pk, unread=0)
        to, shown = who_gets(room, there | want), with_replies(room.chat, [message])[0]
        online = hub.there(to)
        Member.objects.filter(chat=room.chat).exclude(person=me.key).update(
            unread=F('unread') + 1, last_delivered=Case(When(person__in=online, then=Value(message.pk)), default=F('last_delivered'), output_field=BigIntegerField()))
        shown['delivered'] = any(not same_side(p, me.key) for p in online)

        event = {'type': 'message', 'chat': chat_json(room.chat), 'message': shown}
        transaction.on_commit(lambda: hub.publish(to, event, started))
    return room.chat, shown


def words(value, needed=True):
    text = str(value or '').replace('\x00', '').strip()
    if needed and not text:
        raise Refused('Write a message')
    if len(text) > LONGEST:
        raise Refused(f'The message is too long. It can have {LONGEST} letters at most.')
    return text


@protected
class SendView(ChatBase):
    def post(self, request):
        data = request.data
        chat, message = send(request.me, data, words(data.get('text')), data.get('form'), reply=data.get('reply'))
        return Response({'chat': chat_json(chat), 'message': message})


@protected
class ReadView(ChatBase):
    """Up to which message it was read. The screen waits a moment and sends only the last one."""

    def post(self, request):
        room = find_room(request.me, {'id': request.data.get('id')})
        last = min(number(request.data.get('last')), room.chat.last_message)
        left = Message.objects.filter(chat=room.chat, pk__gt=last).exclude(sender=request.me.key).count() if last < room.chat.last_message else 0
        if Member.objects.filter(chat=room.chat, person=request.me.key, last_read__lt=last).update(last_read=last, unread=left):
            # Also to the other browsers of the same person, so that the number of new messages goes down there
            hub.publish({p for p, _ in room.members}, {'type': 'read', 'chat': room.chat.pk, 'person': request.me.key, 'last': last})
        return Response({})


@require_POST
@csrf_protect
def typing(request, pk):
    """Not one question to the database: see Hub.typing."""
    hub.typing(request.session.session_key, pk)
    return JsonResponse({})


def change(me, pk, do):
    """Changes one message and shows it to all who are in the chat. One change after the other, as with sending."""
    with transaction.atomic():
        message = Message.objects.select_related('chat__order', 'chat__vendor').filter(pk=number(pk)).first()
        if message is None:
            raise Refused(GONE)
        room = room_of(me, message.chat)
        if room.closed:
            raise Refused(room.closed)
        Chat.objects.select_for_update().get(pk=message.chat_id)
        message = Message.objects.select_related('chat', 'document').filter(pk=message.pk).first()
        if message is None or message.deleted_on:
            raise Refused(GONE)
        do(message, room)
        shown = with_replies(room.chat, [message])[0]
        to = who_gets(room, [p for p, _ in room.members])
        transaction.on_commit(lambda: hub.publish(to, {'type': 'changed', 'chat': room.chat.pk, 'message': shown}))
    return shown


GONE = 'This message is not there any more.'


def own_and_new(me, message, room, time_, what):
    """What was agreed must stay as it was written: only the sender, only soon after sending, and not in a dispute."""
    if message.sender != me.key:
        raise Refused(f'Only who sent a message can {what} it.')
    if message.kept_by:
        raise Refused(f'This message is kept as a decision, so nobody can {what} it.')
    if room.order.legal_hold or room.order.open_issue:
        raise Refused(f'The PO has a dispute or hold, so nobody can {what} a message.')
    if timezone.now() - message.sent_on > time_:
        raise Refused(f'This message is too old to {what}. It can be done for {"15 minutes" if time_ == EDIT else "1 hour"} after sending.')


@protected
class EditView(ChatBase):
    def post(self, request):
        me, given = request.me, request.data

        def do(m, room):
            own_and_new(me, m, room, EDIT, 'edit')
            text = words(given.get('text'), not m.document_id)
            if text == m.text:
                return
            m.first_text = m.text if m.first_text is None else m.first_text
            m.text, m.edited_on = text, timezone.now()
            m.save(update_fields=['text', 'first_text', 'edited_on'])
        return Response(change(me, given.get('message'), do))


@protected
class DeleteView(ChatBase):
    """Takes the words and the chat file off all screens. A business document stays at the PO."""

    def post(self, request):
        me = request.me

        def do(m, room):
            own_and_new(me, m, room, DELETE, 'delete')
            d = m.document
            first = m.text if m.first_text is None else m.first_text
            m.first_text = first + (f'\n(File: {d.name})' if d else '')
            m.text, m.document, m.reactions, m.deleted_on = '', None, None, timezone.now()
            m.save(update_fields=['text', 'first_text', 'document', 'reactions', 'deleted_on'])
            if d and d.kind == CHAT_FILE and not Message.objects.filter(document=d).exists():
                Document.objects.filter(pk=d.pk).update(status=REMOVED)
            if str(m.pk) in room.chat.pinned.split(','):
                set_pins(room, [x for x in pins(room.chat) if x.pk != m.pk])
        return Response(change(me, request.data.get('message'), do))


@protected
class ReactView(ChatBase):
    def post(self, request):
        me, emoji = request.me, request.data.get('emoji')
        if emoji and emoji not in REACTIONS:
            raise Refused('Wrong data')

        def do(m, room):
            all_ = json.loads(m.reactions or '{}')
            all_.pop(me.key, None)
            if emoji:
                all_[me.key] = [emoji, me.name]
            m.reactions = json.dumps(all_, ensure_ascii=False) if all_ else None
            m.save(update_fields=['reactions'])
        return Response(change(me, request.data.get('message'), do))


def set_pins(room, messages):
    room.chat.pinned = ','.join(str(m.pk) for m in messages)
    Chat.objects.filter(pk=room.chat.pk).update(pinned=room.chat.pinned)
    event = {'type': 'pinned', 'chat': room.chat.pk, 'pinned': [quote_json(m) for m in messages]}
    to = who_gets(room, [p for p, _ in room.members])
    transaction.on_commit(lambda: hub.publish(to, event))


@protected
class PinView(ChatBase):
    def post(self, request):
        on = request.data.get('on') is True

        def do(m, room):
            room.chat.refresh_from_db(fields=['pinned'])
            there = [x for x in pins(room.chat) if x.pk != m.pk]
            if on and len(there) >= PINS:
                raise Refused(f'{PINS} messages are pinned already. Take one away first.')
            set_pins(room, [m, *there] if on else there)
        return Response(change(request.me, request.data.get('message'), do))


@protected
class ForwardView(ChatBase):
    """Into the chats of other POs. What belongs to one vendor never reaches another: only words that the office itself wrote may go
    to any vendor, everything else stays with the same vendor."""

    def post(self, request):
        me, given = request.me, request.data
        to, form = given.get('to'), str(given.get('form') or '')[:28]
        if not isinstance(to, list) or not to or len(to) > FORWARDS or not form:
            raise Refused(f'Choose 1 to {FORWARDS} chats')
        with files.ONE_FILE, transaction.atomic():
            m = Message.objects.select_related('chat__order', 'chat__vendor', 'document').filter(pk=number(given.get('message')), deleted_on=None).first()
            if m is None:
                raise Refused(GONE)
            room_of(me, m.chat)
            d = m.document
            if d and d.status != READY:
                raise Refused('This file is still being checked.' if d.status == SCANNING else 'This file cannot be sent.')
            if not d and not m.text:
                raise Refused(GONE)
            out = []
            for pk in sorted({number(x) for x in to}):  # in one order, so that two who do it at once do not wait for each other
                room = find_room(me, {'id': pk})
                if room.chat.vendor_id != m.chat.vendor_id and (d or not m.sender.startswith('u:')):
                    raise Refused('A file, or what a vendor wrote, can only go to chats of the same vendor.')
                copy = Document(name=d.name, kind=CHAT_FILE, type=d.type, size=d.size, file=d.file, vendor=room.chat.vendor, status=READY, scanned=d.scanned, by=me.key, by_name=me.name, on=timezone.now()) if d else None
                chat, shown = send(me, {'id': pk}, m.text, f'{form}:{pk}', copy, forwarded=True)
                out.append({'chat': chat_json(chat), 'message': shown})
        return Response({'sent': out})


def vendor_key(vendor):
    return f'v:{vendor.code}'


def picture_key(me):
    """A user has an own picture, a vendor one for the company."""
    return me.key if me.user else vendor_key(me.vendor)


@protected
class PictureView(ChatBase):
    def get(self, request):
        me, of = request.me, str(request.GET.get('of') or '')
        if me.vendor:  # its own, and of users who are in one of its chats
            fine = of == picture_key(me) or of.startswith('u:') and Member.objects.filter(person=of, chat__in=my_chats(me).values('chat')).exists()
        else:
            fine = of == me.key or me.may(PO)
        found = ChatPerson.objects.filter(person=of, picture__isnull=False).first() if fine else None
        if not found:
            raise Refused('There is no picture.')
        data = bytes(found.picture)
        return HttpResponse(data, content_type=files.TYPES[files.kind_of(data)])

    def post(self, request):
        me, data = request.me, None
        if request.data.get('data'):
            data, kind = files.check(request.data['data'])
            if kind not in ('.jpg', '.png', '.webp') or len(data) > PICTURE:
                raise Refused('This picture cannot be used. Choose another one.')
        ChatPerson.objects.update_or_create(person=picture_key(me), defaults={'picture': data, 'picture_on': timezone.now() if data else None})
        return Response({'pictures': pictures({picture_key(me)}), 'of': picture_key(me)})


@protected
class KeepView(ChatBase):
    """Marks a message as a decision. It stays when the chat is deleted."""

    def post(self, request):
        me = request.me
        message = Message.objects.select_related('chat__order', 'chat__vendor', 'document').filter(pk=number(request.data.get('message'))).first()
        if message is None or message.deleted_on:
            raise Refused(GONE)
        room = room_of(me, message.chat)
        if not me.user or not me.writes_po:
            raise Refused('Only people who may write a Purchase order can keep a decision.')
        on = request.data.get('on') is True
        if not on and room.order.legal_hold:
            raise Refused('The PO has a legal hold, so nothing can be taken away.')
        message.kept_by = me.name if on else ''
        message.save(update_fields=['kept_by'])
        lifecycle.log(room.order.code, 'Decision kept' if on else 'Decision not kept any more', me.name, message.text or message.document.name)
        hub.publish(who_gets(room, [p for p, _ in room.members]), {'type': 'kept', 'chat': message.chat_id, 'id': message.pk, 'by': message.kept_by})
        return Response(message_json(message))


@protected
class MarkView(ChatBase):
    """A dispute, a replacement or a legal hold, which the store cannot know."""

    def post(self, request):
        me, data = request.me, request.data
        issue, hold = data.get('issue'), data.get('hold')
        if not me.user or issue is not None and not me.writes_po or hold is not None and not me.may(PO, 'admin'):
            raise Refused('You do not have the right to do this. Ask the admin.')
        if issue not in (None, '', *lifecycle.ISSUES) or hold not in (None, True, False):
            raise Refused('Wrong data')
        note = words(data.get('note'), False)[:500]
        if (issue or hold is not None) and not note:
            raise Refused('Write the reason')
        with ONE, transaction.atomic():
            order = PurchaseOrder.objects.filter(code=str(data.get('order') or '')).first()
            if order is None:
                raise Refused('This PO is not there any more.')
            lifecycle.mark(order, me.name, issue, hold, note)
        return Response({})


# Documents

#: How the PO of a record is found, so that its documents are seen at the PO too
ORDER_OF = {
    'gate': lambda c: GateEntry.objects.filter(code=c).values_list('order', flat=True), 'mr': lambda c: Receipt.objects.filter(code=c).values_list('order', flat=True),
    'qc': lambda c: Check.objects.filter(code=c).values_list('stock__order', flat=True), 'rejected': lambda c: SupplierReturn.objects.filter(code=c).values_list('order', flat=True),
    'stock': lambda c: Stock.objects.filter(code=c).values_list('order', flat=True),
    'po': lambda c: PurchaseOrder.objects.filter(code=c).values_list('code', flat=True),
    # These have no one PO
    'issue': lambda c: [None] if MaterialIssue.objects.filter(code=c).exists() else [], 'return': lambda c: [None] if ProductionReturn.objects.filter(code=c).exists() else [],
}


def listed(d, me):
    return {**document_json(d), 'by': d.by_name, 'on': stamp(d.on), 'shared': d.vendor_id or '', 'mine': d.by == me.key,
            **({'links': [{'page': x.page, 'code': x.code} for x in d.links.all()]} if me.user else {})}


@protected
class DocumentsView(ChatBase):
    def get(self, request):
        me, page, code = request.me, request.GET.get('page', ''), request.GET.get('code', '')
        need_record(me, page, code)
        found = Document.objects.filter(links__page=page, links__code=code).exclude(status=REMOVED)
        if me.vendor:
            found = found.filter(vendor=me.vendor.name)
        else:
            found = found.prefetch_related('links')
        return Response({'documents': [listed(d, me) for d in found.order_by('-pk')[:200]], 'kinds': KINDS})

    def post(self, request):
        """Into a chat (`chat` says which one, as for a message), or to a record (`page` and `code`)."""
        me, given = request.me, request.data
        target, kind = given.get('chat'), str(given.get('kind') or '')
        if kind not in (KINDS if target is None else (CHAT_FILE, *KINDS)):
            raise Refused('Choose the type of the document')
        if target is not None:
            if not isinstance(target, dict):
                raise Refused('Wrong data')
            room = find_room(me, target)
            if room.closed:
                raise Refused(room.closed)
            vendor = room.chat.vendor
        else:
            page, code = str(given.get('page') or ''), str(given.get('code') or '')
            need_record(me, page, code)
            orders = set(ORDER_OF[page](code))
            if not orders:
                raise Refused('This record is not there any more.')
            vendor = self.shared_with(me, given, page, orders)
        data, type_ = files.check(given.get('data'))
        files.enough_room(me.key, len(data))
        document = Document(name=files.clean_name(given.get('name'), type_), kind=kind, type=type_[1:], size=len(data), vendor=vendor, by=me.key, by_name=me.name, on=timezone.now())
        with files.ONE_FILE:  # until it is saved, so that the file is not taken away in between
            document.file = files.store(data)
            if target is not None:
                chat, message = send(me, target, words(given.get('text'), False), given.get('form'), document, given.get('reply'))
                return Response({'chat': chat_json(chat), 'message': message})
            with transaction.atomic():
                document.save()
                links = {(page, code), *(('po', o) for o in orders if o)}
                DocumentLink.objects.bulk_create([DocumentLink(document=document, page=p, code=c) for p, c in sorted(links)])
                document.status = files.scan_soon(document.pk)
                lifecycle.log(code, 'Document added', me.name, f'{kind}: {document.name}')
        return Response(listed(document, me))

    @staticmethod
    def shared_with(me, given, page, orders):
        if me.vendor:
            return me.vendor
        if given.get('share') is not True:
            return None
        if page != 'po' or not me.writes_po:
            raise Refused('Only people who may write a Purchase order can share a document with the vendor.')
        return PurchaseOrder.objects.select_related('vendor').get(code=next(iter(orders))).vendor


class FileView(ChatBase):
    """Gives one file. There is no address that opens it without a login, so none can be passed on."""

    def get(self, request):
        d = my_document(request.me, request.GET.get('id'))
        if d.status != READY:
            raise Refused('This file is still being checked.' if d.status != 'Blocked' else 'A virus was found in this file, so it cannot be opened.')
        try:
            file = files.path_of(d.file).open('rb')
        except OSError:
            raise Refused('The file is not on this laptop.')
        return FileResponse(file, as_attachment=True, filename=d.name, content_type=files.TYPES['.' + d.type])


@protected
class DocumentStepView(ChatBase):
    """Gives a document another type, or takes away one that was wrong."""

    def post(self, request, step):
        me = request.me
        d = my_document(me, request.data.get('id'))
        codes = [x.code for x in d.links.all() if x.page != 'chat']
        orders = PurchaseOrder.objects.filter(code__in=codes)
        if not me.user or not codes or step not in ('type', 'remove'):
            raise Refused('This cannot be done here.')
        if step == 'type':
            kind = request.data.get('kind')
            if not me.writes_po or kind not in KINDS:
                raise Refused('Choose the type of the document' if me.writes_po else 'You do not have the right to do this. Ask the admin.')
            d.kind = kind
            d.save(update_fields=['kind'])
            lifecycle.log(codes[0], 'Type of document', me.name, f'{kind}: {d.name}')
            return Response(listed(d, me))
        reason = words(request.data.get('reason'), False)
        if not me.may(PO, 'admin'):
            raise Refused('Only an admin of Purchase order can take a document away.')
        if not reason:
            raise Refused('Write the reason')
        if any(o.legal_hold for o in orders):
            raise Refused('The PO has a legal hold, so nothing can be taken away.')
        d.status = REMOVED
        Document.objects.filter(pk=d.pk).update(status=REMOVED)
        Message.objects.filter(document=d).update(document=None, text=f'(File taken away: {d.name})')
        lifecycle.log(codes[0], 'Document taken away', me.name, f'{d.name}: {reason}')
        return Response({})


# For the main admin

class SettingsView(Base):
    permission_classes = [IsAdmin]

    def get(self, request):
        return Response({'days': lifecycle.days(), 'normal': lifecycle.NORMAL, 'waiting': lifecycle.waiting().count()})

    def put(self, request):
        """With `look` it only says what would happen."""
        return Response(lifecycle.change_days(request.data.get('days'), request.user.get_username(), request.data.get('look') is True))


class ReportView(Base):
    permission_classes = [IsAdmin]

    def get(self, request):
        return Response(report.make())


def forget_order(code):
    """A PO that was never approved is deleted, and its number can come again. So a chat of the office from before version 42 goes too."""
    if DocumentLink.objects.filter(page='po', code=code).exclude(document__status=REMOVED).exists():
        raise Refused(f'{code} has documents, so it cannot be deleted. An admin can destroy it.')
    chats = list(Chat.objects.filter(order=code, kind=PO_TEAM).values_list('pk', flat=True))
    Message.objects.filter(chat__in=chats).delete()
    Member.objects.filter(chat__in=chats).delete()
    Chat.objects.filter(pk__in=chats).delete()
