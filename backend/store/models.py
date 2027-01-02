"""The store: what came in at the gate, what was counted, checked, kept, given out and given back.

`stock` has one line for each roll or lot, with its barcode and what is there now. `stock_ledger` has every movement and
is never changed. Only move() in ledger.py writes to these two quantities, so they always agree (a test adds them up).

An item is linked by its code, a vendor and a warehouse by name, as everywhere (masters/models.py).
"""
from django.db import models

from masters.models import Bin, Item, Vendor, Warehouse, link, saved_by, text
from purchase.models import PurchaseOrder, number

# Status of the documents. Nothing is ever deleted: a document that was wrong is Cancelled, with the reason in store_history
AT_GATE, RECEIVED, COMPLETED, CANCELLED = 'At gate', 'Received', 'Completed', 'Cancelled'
DRAFT, QC_PENDING, PARTLY = 'Draft', 'QC pending', 'Partly checked'
PENDING, SUBMITTED, APPROVED, REVERSED = 'Pending', 'Submitted', 'Approved', 'Reversed'
WAITING = 'Needs approval'
ISSUED = 'Issued'

CUTTING, TO_VENDOR = 'Cutting', 'Vendor'
DEBIT_NOTE, NEW_PRICE = 'Debit note', 'New price'


def point(to, column, **more):
    """A link by the number of a document. The database itself keeps the rule (make_tables.py)."""
    return models.ForeignKey(to, models.PROTECT, related_name=more.pop('back', '+'), db_constraint=False, db_column=column, **more)


def zero(column):
    return models.DecimalField(max_digits=18, decimal_places=3, default=0, db_column=column)


def typed(column, **more):
    """A quantity or a measure as a person typed it, in the unit beside it."""
    return models.DecimalField(max_digits=18, decimal_places=3, null=True, db_column=column, **more)


def table(name, **more):
    return type('Meta', (), {'db_table': name, **more})


class GateEntry(models.Model):
    """One delivery of a vendor for one PO."""
    code = models.CharField(max_length=20, primary_key=True, db_column='gate_entry_no')
    date = models.DateField(db_column='gate_date')
    order = point(PurchaseOrder, 'order_no')
    vendor = link(Vendor, db_column='vendor_name')
    challanNo = models.CharField(max_length=60, db_column='vendor_challan_no')
    challanDate = models.DateField(null=True, db_column='vendor_challan_date')
    vehicleNo = text('vehicle_no', 40)
    packages = text('packages', 40)
    remarks = text('remarks', 1000)
    status = models.CharField(max_length=20, default=AT_GATE)
    made_by = models.CharField(max_length=150)
    saved_by = saved_by()
    saved_on = models.DateTimeField()

    SHOWN_BY = 'code'
    Meta = table('gate_entries')


class GateEntryItem(models.Model):
    entry = point(GateEntry, 'gate_entry_no', back='lines')
    line = models.PositiveIntegerField(db_column='order_line_no')  # the line of the PO
    item = point(Item, 'item_code')
    qty = number('challan_qty', 3)

    SHOWN_BY = 'entry_id'
    Meta = table('gate_entry_items', constraints=[models.UniqueConstraint(fields=['entry', 'line'], name='gate_entry_items_once')])


class Receipt(models.Model):
    """MR: what was really counted. A draft keeps its rolls in `draft`; they come into stock when it is confirmed."""
    code = models.CharField(max_length=20, primary_key=True, db_column='mr_no')
    date = models.DateField(db_column='mr_date')
    entry = point(GateEntry, 'gate_entry_no')
    order = point(PurchaseOrder, 'order_no')
    vendor = link(Vendor, db_column='vendor_name')
    remarks = text('remarks', 1000)
    status = models.CharField(max_length=20, default=DRAFT)
    draft = models.JSONField(default=list, db_column='draft_rolls')
    made_by = models.CharField(max_length=150)
    saved_by = saved_by()
    saved_on = models.DateTimeField()

    SHOWN_BY = 'code'
    Meta = table('material_receipts')


class Stock(models.Model):
    """One roll, or one lot of loose material, and where its quantity is now."""
    code = models.CharField(max_length=20, primary_key=True, db_column='stock_id')  # also the barcode
    item = point(Item, 'item_code')
    receipt = point(Receipt, 'mr_no', back='rolls')
    order = point(PurchaseOrder, 'order_no')
    line = models.PositiveIntegerField(db_column='order_line_no')
    vendorRoll = text('vendor_roll_no', 60)
    warehouse = link(Warehouse, db_column='warehouse', null=True)
    bin = point(Bin, 'bin_code', null=True)
    received = number('received_qty', 3)  # in the unit of the item, like all quantities below
    originalQty = typed('original_qty')  # as it was bought, in the unit of the PO. Blank in a roll from before version 53
    originalUnit = text('original_unit', 200)
    gsm = typed('gsm')
    width = typed('width_in')
    measuredBy = text('measured_by', 20)  # QC, or the item master until then
    qc = zero('qc_pending_qty')
    available = zero('available_qty')
    hold = zero('hold_qty')
    rejected = zero('rejected_qty')
    saved_by = saved_by()
    saved_on = models.DateTimeField()

    SHOWN_BY = 'code'
    Meta = table('stock')


#: Where a quantity can be -> how stock_ledger writes it
PLACES = {'qc': 'QC pending', 'available': 'Available', 'hold': 'On hold', 'rejected': 'Rejected'}


class Movement(models.Model):
    """One line for each time a quantity came into, or went out of, one of PLACES."""
    moved_on = models.DateTimeField(db_index=True)
    stock = point(Stock, 'stock_id')
    item = point(Item, 'item_code')
    place = models.CharField(max_length=20, db_column='stock_type')
    came = zero('qty_in')
    went = zero('qty_out')
    balance = number('balance_qty', 3)  # of this roll, in this stock type
    entered = typed('entered_qty')  # what the person typed, and with which GSM and width it was turned into the unit of the stock
    enteredUnit = text('entered_unit', 200)
    gsm = typed('gsm')
    width = typed('width_in')
    what = models.CharField(max_length=40, db_column='movement')
    document = models.CharField(max_length=20, db_index=True, db_column='document_no')
    line = models.PositiveBigIntegerField(db_column='document_line')
    saved_by = saved_by()

    SHOWN_BY = 'document'
    #: The database refuses to write one movement twice
    Meta = table('stock_ledger', constraints=[models.UniqueConstraint(fields=['document', 'line', 'stock', 'place', 'what'], name='stock_ledger_once')])


class Check(models.Model):
    """QC of one roll. What is put on hold gets a new line, to be checked again."""
    code = models.CharField(max_length=20, db_index=True, db_column='qc_no')
    source = models.CharField(max_length=20, db_index=True, db_column='source_no')  # the MR or the production return
    stock = point(Stock, 'stock_id', back='checks')
    place = models.CharField(max_length=20, db_column='checked_from')  # 'qc' or 'hold', see PLACES
    round = models.PositiveIntegerField(db_column='check_no')  # 1 is the first check, 2 the one after a hold
    qty = number('qty', 3)  # like accepted, rejected and hold in `unit`, the one of the PO
    unit = text('unit', 200)
    stockQty = typed('stock_qty')  # the same quantity in the unit of the stock
    gsm = typed('actual_gsm')
    width = typed('actual_width_in')
    accepted = zero('accepted_qty')
    rejected = zero('rejected_qty')
    hold = zero('hold_qty')
    reason = text('reason', 500)
    status = models.CharField(max_length=20, default=PENDING)
    checked_by = text('checked_by', 150)
    checked_on = models.DateTimeField(null=True)
    approved_by = text('approved_by', 150)
    approved_on = models.DateTimeField(null=True)
    saved_by = saved_by()
    saved_on = models.DateTimeField()

    SHOWN_BY = 'code'
    Meta = table('qc_checks')


class SupplierReturn(models.Model):
    """What is done with a rejected quantity: back to the vendor with a debit note, or kept at a new price. One line for a roll."""
    code = models.CharField(max_length=20, db_index=True, db_column='return_no')
    date = models.DateField(db_column='return_date')
    way = models.CharField(max_length=20, db_column='type')
    vendor = link(Vendor, db_column='vendor_name')
    order = point(PurchaseOrder, 'order_no')
    stock = point(Stock, 'stock_id')
    qty = number('qty', 3)
    entered = typed('entered_qty')  # in the unit of the PO, because the rate is for that one
    enteredUnit = text('entered_unit', 200)
    oldRate = number('po_rate', 4)
    rate = number('rate', 4)  # the PO rate for a debit note, or the new price
    gst = number('gst_percent', 4)
    amount = number('amount', 2)  # qty x rate, without GST
    remarks = text('remarks', 1000)
    status = models.CharField(max_length=20, default=WAITING)
    made_by = models.CharField(max_length=150)
    approved_by = text('approved_by', 150)
    saved_by = saved_by()
    saved_on = models.DateTimeField()

    SHOWN_BY = 'code'
    Meta = table('supplier_returns', constraints=[models.UniqueConstraint(fields=['code', 'stock'], name='supplier_returns_once')])


class Issue(models.Model):
    """Material that goes to cutting (fabric challan) or to a vendor."""
    code = models.CharField(max_length=20, primary_key=True, db_column='issue_no')
    date = models.DateField(db_column='issue_date')
    to = models.CharField(max_length=20, db_column='issue_to')
    vendor = link(Vendor, db_column='vendor_name', null=True)
    article = text('for_article', 200)
    reference = text('reference_no', 60)  # lot or order number, until those pages are connected
    remarks = text('remarks', 1000)
    status = models.CharField(max_length=20, default=ISSUED)
    made_by = models.CharField(max_length=150)
    saved_by = saved_by()
    saved_on = models.DateTimeField()

    SHOWN_BY = 'code'
    Meta = table('material_issues')


class IssueItem(models.Model):
    issue = point(Issue, 'issue_no', back='lines')
    stock = point(Stock, 'stock_id')
    item = point(Item, 'item_code')
    qty = number('qty', 3)
    entered = typed('entered_qty')
    enteredUnit = text('entered_unit', 200)
    scanned_by = text('scanned_by', 150)
    scanned_on = models.DateTimeField(null=True)

    SHOWN_BY = 'issue_id'
    Meta = table('material_issue_items', constraints=[models.UniqueConstraint(fields=['issue', 'stock'], name='material_issue_items_once')])


class ProductionReturn(models.Model):
    """Material that came back from cutting or a vendor. One line for a roll."""
    code = models.CharField(max_length=20, db_index=True, db_column='return_no')
    date = models.DateField(db_column='return_date')
    issue = point(Issue, 'issue_no')
    sent = point(IssueItem, 'issue_item_id', back='returns')
    stock = point(Stock, 'stock_id')
    qty = number('qty', 3)
    entered = typed('entered_qty')
    enteredUnit = text('entered_unit', 200)
    needsQc = models.BooleanField(default=False, db_column='qc_needed')
    reason = text('reason', 500)
    status = models.CharField(max_length=20, default=COMPLETED)
    made_by = models.CharField(max_length=150)
    saved_by = saved_by()
    saved_on = models.DateTimeField()

    SHOWN_BY = 'code'
    Meta = table('production_returns', constraints=[models.UniqueConstraint(fields=['code', 'sent'], name='production_returns_once')])


class History(models.Model):
    """Who did what with a document, and when."""
    document = models.CharField(max_length=20, db_index=True, db_column='document_no')
    what = models.CharField(max_length=60, db_column='action')
    note = text('note', 500)
    form = models.CharField(max_length=40, null=True, unique=True, db_column='form_key')  # stops a form that is sent twice
    saved_by = saved_by()
    saved_on = models.DateTimeField()

    Meta = table('store_history')


#: Page -> its tables. A master that one of them uses cannot be deleted (masters/views.py)
PAGE_TABLES = {
    '/store/gate': [GateEntry, GateEntryItem], '/store/mr': [Receipt], '/store/stock': [Stock], '/store/ledger': [Movement],
    '/store/qc': [Check], '/store/rejected': [SupplierReturn], '/store/issue': [Issue, IssueItem], '/store/return': [ProductionReturn],
}
TABLES = [m for models_ in PAGE_TABLES.values() for m in models_] + [History]
