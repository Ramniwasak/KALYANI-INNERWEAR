"""Purchase orders (PO) for raw material. One line in purchase_orders for each PO, and one in purchase_order_items for
each item on it. The column names are the ones of the PO screen in the present ERP.

The vendor is linked by name, as in the masters, and an item by its code, because one item name can be there in many
colours. A new name in the master is a new name here. The colour and the other details of the item are written into the PO, so an old PO stays as it was when the item master changes.
"""
from django.db import models

from masters import models as masters
from masters.models import Item, Vendor, link, saved_by, text

#: What the vendor says about a PO that was sent. Blank: no answer yet. It is only information and changes no stock.
ACCEPT, REJECT, PROCESS, DONE, DISPATCH = 'Accept', 'Reject', 'Process', 'Done', 'Dispatch'
WAITING, APPROVED, SENT, DESTROYED = 'Needs approval', 'Approved', 'Sent', 'Destroyed'


def number(column, places):
    return models.DecimalField(max_digits=18, decimal_places=places, db_column=column)


class PurchaseOrder(models.Model):
    code = models.CharField(max_length=20, primary_key=True, db_column='order_no')
    date = models.DateField(db_column='order_date')
    vendor = link(Vendor, db_column='party_name')
    delivery = models.DateField(null=True, db_column='delivery_date')  # for every item that has no date of its own
    remarks = text('po_remarks', 1000)
    terms = text('terms_conditions', 4000)
    totalQty = number('total_qty', 3)
    subTotal = number('sub_total', 2)
    gstAmt = number('gst_amt', 2)
    freight = number('freight', 2)
    netTotal = number('net_total', 2)
    status = models.CharField(max_length=20, default=WAITING)
    made_by = models.CharField(max_length=150, db_column='user_name')
    # The last approval. It stays when a PO is taken back, so that such a PO cannot be deleted.
    approved_by = models.CharField(max_length=150, blank=True, default='')
    approved_on = models.DateTimeField(null=True)
    vendorStatus = text('vendor_status', 20)
    vendorNote = text('vendor_note', 500)  # why the vendor rejects it
    vendorStatusOn = models.DateTimeField(null=True, db_column='vendor_status_on')  # also the last dispatch
    vendorStatusBy = text('vendor_status_by', 200)  # which person of the vendor
    # For the chats (chat/lifecycle.py)
    completed_on = models.DateTimeField(null=True)  # all material came and everything about it is settled
    chat_delete_on = models.DateTimeField(null=True, db_index=True)
    open_issue = text('open_issue', 40)  # a dispute, or goods that will be replaced
    legal_hold = models.BooleanField(default=False)
    saved_by = saved_by()
    saved_on = models.DateTimeField()

    SHOWN_BY = 'code'

    class Meta:
        db_table = 'purchase_orders'


class PurchaseOrderItem(models.Model):
    order = models.ForeignKey(PurchaseOrder, models.CASCADE, related_name='lines', db_constraint=False, db_column='order_no')
    line = models.PositiveIntegerField(db_column='line_no')
    item = models.ForeignKey(Item, models.PROTECT, related_name='+', db_constraint=False, db_column='item_code')
    itemName = models.CharField(max_length=200, db_column='item_name')
    colour = text('colour', 200)
    technicalName = text('technical_name', 200)
    category = text('category', 200)
    gsm = text('gsm', 40)
    width = text('width', 40)
    article = text('for_article', 200)  # name of the article it is bought for
    qty = number('qty', 3)
    unit = text('unit', 200)
    rate = number('rate', 4)
    gst = number('gst_percent', 4)
    amount = number('amount', 2)
    remarks = text('item_remarks', 1000)
    dispatched = models.DecimalField(max_digits=18, decimal_places=3, default=0, db_column='vendor_dispatched_qty')  # all parts together
    delivery = models.DateField(null=True, db_column='delivery_date')  # blank in a PO from before version 49: see due()

    SHOWN_BY = 'order_id'

    def due(self, order):
        """When this item has to come. Older POs have one date for all items."""
        return self.delivery or order.delivery

    class Meta:
        db_table = 'purchase_order_items'
        constraints = [models.UniqueConstraint(fields=['order', 'line'], name='purchase_order_items_once')]


class VendorPrice(models.Model):
    """The price of one item from one vendor, typed by the vendor (prices.py). `price` is the one that Kalyani accepted,
    and only that one goes into a new PO. `new_price` waits for the office, or was refused."""
    vendor = link(Vendor, db_column='vendor_name')
    item = models.ForeignKey(Item, models.PROTECT, related_name='+', db_constraint=False, db_column='item_code')
    unit = text('unit', 200)  # of both prices. Blank: the unit of the item
    price = masters.number('price')
    newPrice = masters.number('new_price')
    status = models.CharField(max_length=20)
    note = text('reason', 500)  # why the office refused it
    sentBy = text('sent_by', 200)  # which person of the vendor
    sentOn = models.DateTimeField(db_column='sent_on')
    answeredBy = text('answered_by', 150)
    answeredOn = models.DateTimeField(null=True, db_column='answered_on')

    SHOWN_BY = 'vendor_id'

    class Meta:
        db_table = 'vendor_prices'
        constraints = [models.UniqueConstraint(fields=['vendor', 'item'], name='vendor_prices_once')]


TABLES = [PurchaseOrder, PurchaseOrderItem, VendorPrice]
