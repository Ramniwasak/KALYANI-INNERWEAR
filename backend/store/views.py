"""The API of the store. Each page has its list, and steps that change something. How they work together is in README.md, "Store"."""
import re

from django.db import transaction
from django.utils import timezone
from rest_framework.response import Response

from accounts.base import Base, Refused, unless_same
from chat import lifecycle
from masters.models import Article, Bin, Category, Item, ItemType, Unit, Vendor
from masters.views import ONE, stamp
from purchase.models import PurchaseOrder, PurchaseOrderItem
from server import notices

from . import giving, quality, receiving
from .ledger import Work, need, since
from .models import (Check, GateEntry, GateEntryItem, History, Issue, IssueItem, Movement, ProductionReturn, Receipt, Stock, SupplierReturn)

ORDERS = [PurchaseOrder, PurchaseOrderItem]
#: Page -> what makes its list, and the tables that the list is read from
LISTS = {
    'gate': (receiving.gate_list, [GateEntry, GateEntryItem, Receipt, Stock, Check, Item, *ORDERS]),
    'mr': (receiving.mr_list, [GateEntry, GateEntryItem, Receipt, Stock, Check, Item, Bin, *ORDERS]),
    'qc': (quality.qc_list, [Check, Stock, Receipt, Item]),
    'rejected': (quality.rejected_list, [Stock, Receipt, Check, SupplierReturn, Item, *ORDERS]),
    'stock': (giving.stock_list, [Stock, Receipt, Item, Bin]),
    'issue': (giving.issue_list, [Issue, IssueItem, ProductionReturn, Stock, Receipt, Item, Bin, Vendor, Article]),
    'scan': (giving.scan_list, [Issue, IssueItem, Item]),
    'return': (giving.return_list, [Issue, IssueItem, ProductionReturn, Item]),
}
#: Page and step -> what does it, and the right it needs. `save` needs Add for something new, and Update for a change
STEPS = {
    ('gate', 'save'): (receiving.gate_save, None), ('gate', 'cancel'): (receiving.gate_cancel, 'delete'),
    ('mr', 'save'): (receiving.mr_save, None), ('mr', 'cancel'): (receiving.mr_cancel, 'delete'),
    ('qc', 'check'): (quality.qc_save, 'update'), ('qc', 'approve'): (quality.qc_approve, 'admin'),
    ('qc', 'back'): (quality.qc_back, 'admin'), ('qc', 'undo'): (quality.qc_undo, 'admin'),
    ('rejected', 'save'): (quality.rejected_save, 'add'), ('rejected', 'approve'): (quality.rejected_approve, 'admin'), ('rejected', 'cancel'): (quality.rejected_cancel, 'delete'),
    ('stock', 'bin'): (giving.stock_bin, 'update'),
    ('issue', 'save'): (giving.issue_save, 'add'), ('issue', 'cancel'): (giving.issue_cancel, 'delete'),
    ('scan', 'scan'): (giving.scan, 'update'),
    ('return', 'save'): (giving.return_save, 'add'), ('return', 'cancel'): (giving.return_cancel, 'delete'),
}
FOR_A_PO = ('gate', 'mr', 'qc', 'rejected')
#: The first letters of a document number -> the page where it is
OF = {'GE': 'gate', 'MR': 'mr', 'QC': 'qc', 'SR': 'rejected', 'MI': 'issue', 'PR': 'return'}


class ListView(Base):
    def get(self, request, page):
        if page not in LISTS:
            raise Refused('There is no such page', 404)
        make, tables = LISTS[page]
        mine = need(request.user, f'/store/{page}', 'view')
        first = None if request.GET.get('all') == '1' else since()
        return unless_same(request, [*tables, Category, ItemType, Unit], ('store', page, mine, timezone.localdate(), first), lambda: make(mine, first))


class LedgerView(Base):
    def get(self, request, month):
        need(request.user, '/store/ledger', 'view')
        return unless_same(request, [Movement, Item, Category, ItemType, Unit], ('ledger', month), lambda: giving.ledger_list(month))


class RollView(Base):
    """The movements and conversions of one roll."""

    def get(self, request):
        need(request.user, '/store/stock', 'view')
        return Response(giving.roll_moves(request.GET.get('id', '')))


class HistoryView(Base):
    """Who did what with one document."""

    def get(self, request):
        code = request.GET.get('id', '')
        need(request.user, '/po' if re.match(r'[A-Z]{3}\d\d/', code) else f'/store/{OF.get(code[:2], "stock")}', 'view')
        # MySQL finds GE/... for ge/... too, and the right was checked for the letters that were sent
        return Response({'history': [{'what': h.what, 'note': h.note, 'by': h.saved_by, 'on': stamp(h.saved_on)} for h in History.objects.filter(document=code).order_by('pk') if h.document == code]})


class StepView(Base):
    def post(self, request, page, step):
        if (page, step) not in STEPS:
            raise Refused('There is no such step', 404)
        do, right = STEPS[page, step]
        mine = need(request.user, f'/store/{page}', right or ('update' if request.data.get('id') else 'add'))
        with ONE, transaction.atomic():  # all of it or nothing, and one save at a time
            work = Work(request.user)
            code = do(work, request.data, mine)
            if page in FOR_A_PO:  # giving material out does not change how far its PO is
                for order in sorted(filter(None, work.orders)):
                    lifecycle.update(order, work.by)
                    if (page, step) in notices.STORE and (page != 'mr' or request.data.get('confirm') is True):
                        notices.later('store', work.by, order, [page, step])
        return Response({'id': code})
