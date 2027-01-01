"""Chats and documents. Who may see what is decided in people.py, when a chat ends in lifecycle.py.

A person is written as `u:ram` (a user) or `v:V001:c1` (a person of a vendor: code of the vendor, key of the person). One
table serves all chats, so a new user, vendor or PO never needs a table of its own.
"""
from django.db import models

from masters.models import Vendor, link, saved_by, text
from purchase.models import PurchaseOrder

PO_VENDOR = 'PO vendor'
#: Until version 41 there were also chats between two users and inside the office. Their rows stay, and people.py opens none of them
PRIVATE, PO_TEAM = 'Private', 'PO team'
#: A file that is only part of a chat and goes with it. Every other kind is a business record and stays
CHAT_FILE = 'Chat file'
KINDS = ('Invoice', 'Purchase order', 'Delivery challan', 'Gate entry', 'GRN', 'QC report', 'Material specification', 'Quotation', 'Photo', 'Other document')
SCANNING, READY, BLOCKED, REMOVED = 'Scanning', 'Ready', 'Blocked', 'Removed'


def person(column='person', **more):
    return models.CharField(max_length=220, db_column=column, **more)


class Chat(models.Model):
    """The chat of a PO with its vendor, seen by the office and that one vendor."""
    kind = models.CharField(max_length=20)
    key = models.CharField(max_length=340, unique=True, db_column='chat_key')  # so that two people who start it at once get the same one
    order = models.ForeignKey(PurchaseOrder, models.PROTECT, related_name='+', null=True, db_constraint=False, db_column='order_no')
    vendor = link(Vendor, db_column='vendor_name', null=True)
    last_message = models.BigIntegerField(default=0, db_column='last_message_id')
    pinned = text('pinned_message_ids', 200)  # the numbers of the pinned messages, newest first
    made_on = models.DateTimeField()

    SHOWN_BY = 'order_id'

    class Meta:
        db_table = 'chats'


class Member(models.Model):
    """Who gets the messages, and up to which one the person has read. One place for each person, not one for each message."""
    chat = models.ForeignKey(Chat, models.PROTECT, related_name='members', db_constraint=False, db_column='chat_id', db_index=False)
    person = person(db_index=True)
    last_read = models.BigIntegerField(default=0, db_column='last_read_message_id')
    last_delivered = models.BigIntegerField(default=0, db_column='last_delivered_message_id')  # it reached an open browser of this person
    unread = models.PositiveIntegerField(default=0, db_column='unread_messages')  # counted up with each message, so a list never has to count

    class Meta:
        db_table = 'chat_members'
        constraints = [models.UniqueConstraint(fields=['chat', 'person'], name='chat_members_once')]


class Document(models.Model):
    """What is known about a file. The file itself is in a folder, under the SHA-256 of what is in it, so the same file is there
    once however often it is sent."""
    name = models.CharField(max_length=200, db_column='file_name')
    kind = models.CharField(max_length=40, db_column='document_type')
    type = models.CharField(max_length=10, db_column='file_type')
    size = models.PositiveBigIntegerField(db_column='file_size')
    file = models.CharField(max_length=64, db_index=True, db_column='storage_name')
    vendor = link(Vendor, db_column='shared_with_vendor', null=True)  # blank: only the office sees it
    status = models.CharField(max_length=20, default=SCANNING, db_index=True)
    scanned = models.BooleanField(default=False, db_column='virus_checked')
    by = person('uploaded_by')
    by_name = models.CharField(max_length=200, db_column='uploaded_by_name')
    on = models.DateTimeField(db_column='uploaded_on')

    SHOWN_BY = 'name'

    class Meta:
        db_table = 'documents'


class DocumentLink(models.Model):
    """Where a document belongs. One document can stand at a gate entry and at its PO without a second copy."""
    document = models.ForeignKey(Document, models.CASCADE, related_name='links', db_constraint=False, db_column='document_id', db_index=False)
    page = models.CharField(max_length=10)  # po, gate, mr ... (PAGES in people.py)
    code = models.CharField(max_length=20, db_column='record_no')

    class Meta:
        db_table = 'document_links'
        constraints = [models.UniqueConstraint(fields=['document', 'page', 'code'], name='document_links_once')]
        indexes = [models.Index(fields=['page', 'code'], name='document_links_record')]


class Message(models.Model):
    chat = models.ForeignKey(Chat, models.PROTECT, related_name='+', db_constraint=False, db_column='chat_id', db_index=False)
    sender = person('sender')
    kept_by = text('kept_by', 150)  # a decision that stays when the chat is deleted
    name = models.CharField(max_length=200, db_column='sender_name')
    text = models.TextField(blank=True, db_column='message')
    document = models.ForeignKey(Document, models.PROTECT, related_name='+', null=True, db_constraint=False, db_column='document_id')
    reply_to = models.BigIntegerField(default=0, db_column='reply_to_message_id')  # a message of the same chat, or 0. Only its number, so nothing stays of a deleted one
    form = models.CharField(max_length=40, db_column='form_key')  # made by the screen once for each message, so a second try is not a second message
    sent_on = models.DateTimeField()
    forwarded = models.BooleanField(default=False)
    reactions = models.TextField(null=True)  # {person: [emoji, name]}. One of each person, so it needs no table of its own
    edited_on = models.DateTimeField(null=True)
    deleted_on = models.DateTimeField(null=True)  # its place stays, so that everybody sees that something was there
    first_text = models.TextField(null=True, db_column='first_message')  # as it was sent. No screen shows it; it is there for a dispute, and goes with the chat

    class Meta:
        db_table = 'chat_messages'
        constraints = [models.UniqueConstraint(fields=['chat', 'form'], name='chat_messages_once')]
        indexes = [models.Index(fields=['chat', 'id'], name='chat_messages_order')]


class ChatPerson(models.Model):
    """When somebody was last there, and the picture. The picture of a vendor stands under `v:V001`, one for the company."""
    person = person(primary_key=True)
    last_online = models.DateTimeField(null=True)
    picture = models.BinaryField(null=True)
    picture_on = models.DateTimeField(null=True)

    SHOWN_BY = 'person'

    class Meta:
        db_table = 'chat_people'


class ChatHistory(models.Model):
    """Completed, opened again, deleted, held: what happened to a chat or a document. It stays when the chat is gone."""
    about = models.CharField(max_length=60, db_index=True, db_column='record_no')
    what = models.CharField(max_length=60, db_column='action')
    note = text('note', 500)
    saved_by = saved_by()
    saved_on = models.DateTimeField()

    class Meta:
        db_table = 'chat_history'


TABLES = [Chat, Member, Document, DocumentLink, Message, ChatPerson, ChatHistory]
