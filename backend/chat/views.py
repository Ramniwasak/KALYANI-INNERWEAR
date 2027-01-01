"""The API of the chats and documents. It answers users and vendors, so every call asks people.py what this person may see."""
import time

from django.db import IntegrityError, transaction
from django.db.models import F, Max, Q
from django.http import FileResponse, JsonResponse
from django.utils import timezone
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_protect
from django.views.decorators.http import require_POST
from rest_framework.response import Response

from accounts.base import Base, Refused
from accounts.models import User
from accounts.views import IsAdmin
from masters.views import ONE, plain, stamp
from purchase.models import PurchaseOrder
from store.models import Check, GateEntry, ProductionReturn, Receipt, Stock, SupplierReturn
from store.models import Issue as MaterialIssue

from . import files, lifecycle, report
from .live import hub, open_line
from .models import CHAT_FILE, KINDS, PO_TEAM, PO_VENDOR, PRIVATE, READY, REMOVED, Chat, ChatHistory, Document, DocumentLink, Member, Message
from .people import PO, ChatBase, find_room, my_chats, my_document, need_record, number, room_of, same_side, vendor_people, who_gets

PAGE = 30
LONGEST = 4000
protected = method_decorator(csrf_protect, name='dispatch')


def document_json(d):
    return {'id': d.pk, 'name': d.name, 'kind': d.kind, 'type': d.type, 'size': d.size, 'status': d.status, 'scanned': d.scanned}


def message_json(m, quoted=None):
    d = m.document
    return {'id': m.pk, 'from': m.sender, 'name': m.name, 'text': m.text, 'on': stamp(m.sent_on), 'form': m.form, 'kept': m.kept_by, 'document': document_json(d) if d else None,
            'reply': {'id': quoted.pk, 'from': quoted.sender, 'name': quoted.name, 'text': quoted.text[:200], 'file': quoted.document.name if quoted.document else ''} if quoted else None}


def with_replies(chat, rows):
    """The messages, each with the one it answers. One more question for the whole page, and only when there is an answer in it."""
    wanted = {m.reply_to for m in rows if m.reply_to}
    quoted = Message.objects.filter(chat=chat, pk__in=wanted).prefetch_related('document').in_bulk() if wanted else {}
    return [message_json(m, quoted.get(m.reply_to)) for m in rows]


def messages_of(chat, before=None, after=None):
    """One page, and whether there is more. The place of the next page is the number of a message, so a page costs the same
    however long the chat is."""
    # The documents in a question of their own: with a join MySQL sorts the whole chat first (measured with 100,000 messages)
    found = Message.objects.filter(chat=chat).prefetch_related('document')
    if after is not None:
        rows = list(found.filter(pk__gt=after).order_by('pk')[:PAGE + 1])
        return with_replies(chat, rows[:PAGE]), len(rows) > PAGE
    rows = list((found.filter(pk__lt=before) if before else found).order_by('-pk')[:PAGE + 1])
    return with_replies(chat, rows[:PAGE][::-1]), len(rows) > PAGE


def title_for(key, chat):
    """What the chat is called by this person. The other one of a private chat, or the PO."""
    if chat.kind == PRIVATE:
        return next(n for n in chat.key.split(':', 1)[1].split('|') if f'u:{n}' != key)
    return chat.order_id


def chat_json(key, chat):
    return {'id': chat.pk, 'kind': chat.kind, 'title': title_for(key, chat), 'order': chat.order_id or '',
            'vendor': chat.vendor_id or '', 'last': chat.last_message}


def room_json(room):
    me, chat, order, out = room.me, room.chat, room.order, chat_json(room.me.key, room.chat)
    out |= {'may': not room.closed, 'why': room.closed, 'online': hub.online(room.others), 'completedOn': '', 'deleteOn': '', 'status': '', 'deleted': '',
            'seen': max((last for p, last in room.members if not same_side(chat.kind, p, me.key)), default=0), 'lastRead': dict(room.members).get(me.key, 0)}
    if order is None:
        return out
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
            if me.user:
                names |= Q(chat__kind=PRIVATE, chat__key__icontains=text)
            if len(text) >= 3:  # only in the chats of this person, and only the newest hits
                # The newest hits of all chats, so that one chat with many hits does not hide the others
                hits = Message.objects.filter(chat__in=places.values('chat'), text__icontains=text).values('chat').annotate(m=Max('pk')).order_by('-m')[:PAGE]
                found = {h['chat']: h['m'] for h in hits}
            places = places.filter(names | Q(chat__in=list(found)))
        places = list(places.select_related('chat').order_by('-chat__last_message')[:PAGE + 1])
        more, places = len(places) > PAGE, places[:PAGE]
        last = Message.objects.select_related('document').in_bulk([found.get(p.chat_id, p.chat.last_message) for p in places])
        out = []
        for p in places:
            m = last.get(found.get(p.chat_id, p.chat.last_message))
            out.append({**chat_json(me.key, p.chat), 'unread': p.unread, 'message': message_json(m) if m else None})
        return Response({'me': me.key, 'chats': out, 'more': more, 'new': new})


class PeopleView(ChatBase):
    """The users to whom a private message can go. Vendors write only about a PO."""

    def get(self, request):
        if request.me.vendor:
            return Response({'people': []})
        names = User.objects.filter(is_active=True).exclude(pk=request.me.user.pk).order_by('username').values_list('username', flat=True)
        return Response({'people': [{'name': n, 'online': hub.online([f'u:{n}'])} for n in names]})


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
        rows, more = messages_of(room.chat, **({'after': number(request.GET['after'])} if 'after' in request.GET else {'before': number(request.GET.get('before'))}))
        return Response({'messages': rows, 'more': more})


def send(me, target, text, form, document=None, reply=None):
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
            fresh, _ = Chat.objects.get_or_create(key=room.chat.key, defaults={'kind': room.kind, 'order': room.order, 'vendor': room.chat.vendor, 'made_on': timezone.now()})
            room = room_of(me, fresh)
        # One message after the other in one chat, so that their numbers are in the order in which they can be read
        Chat.objects.select_for_update().get(pk=room.chat.pk)
        if room.order and PurchaseOrder.objects.filter(pk=room.order.pk, completed_on__isnull=False).exists():
            raise Refused('This PO is completed. The chat can only be read.')
        first = Message.objects.filter(chat=room.chat, form=form).select_related('document').first()
        if first:
            if first.sender != me.key:
                raise Refused('Wrong data')
            return room.chat, with_replies(room.chat, [first])[0]
        reply = number(reply or 0)
        if reply and not Message.objects.filter(chat=room.chat, pk=reply).exists():
            raise Refused('The message you answer is not there any more.')
        if document:
            document.save()
            page, code = ('po', room.order.code) if room.order else ('chat', str(room.chat.pk))
            DocumentLink.objects.bulk_create([DocumentLink(document=document, page=page, code=code)])
            document.status = files.scan_soon(document.pk)
        message = Message.objects.create(chat=room.chat, sender=me.key, name=me.name, text=text, document=document, reply_to=reply, form=form, sent_on=timezone.now())
        Chat.objects.filter(pk=room.chat.pk).update(last_message=message.pk)
        room.chat.last_message = message.pk
        there = set(Member.objects.filter(chat=room.chat).values_list('person', flat=True))
        want = {me.key} | (there and (vendor_people(room.chat.vendor) if room.kind == PO_VENDOR else set()) or room.first_members())
        Member.objects.bulk_create([Member(chat=room.chat, person=p) for p in sorted(want - there)])
        Member.objects.filter(chat=room.chat, person=me.key).update(last_read=message.pk, unread=0)
        Member.objects.filter(chat=room.chat).exclude(person=me.key).update(unread=F('unread') + 1)
        to, shown = who_gets(room, there | want), with_replies(room.chat, [message])[0]

        def tell():
            for person in to:
                hub.publish([person], {'type': 'message', 'chat': chat_json(person, room.chat), 'message': shown}, started)
        transaction.on_commit(tell)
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
        return Response({'chat': chat_json(request.me.key, chat), 'message': message})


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


@protected
class KeepView(ChatBase):
    """Marks a message as a decision. It stays when the chat is deleted."""

    def post(self, request):
        me = request.me
        message = Message.objects.select_related('chat__order', 'chat__vendor', 'document').filter(pk=number(request.data.get('message'))).first()
        if message is None:
            raise Refused('This message is not there any more.')
        room = room_of(me, message.chat)
        if not me.user or not me.writes_po or room.order is None:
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
                return Response({'chat': chat_json(me.key, chat), 'message': message})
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
    """A PO that was never approved is deleted, and its number can come again. So its team chat goes too."""
    if DocumentLink.objects.filter(page='po', code=code).exclude(document__status=REMOVED).exists():
        raise Refused(f'{code} has documents, so it cannot be deleted. An admin can destroy it.')
    chats = list(Chat.objects.filter(order=code, kind=PO_TEAM).values_list('pk', flat=True))
    Message.objects.filter(chat__in=chats).delete()
    Member.objects.filter(chat__in=chats).delete()
    Chat.objects.filter(pk__in=chats).delete()
