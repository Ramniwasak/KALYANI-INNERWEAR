"""The masters. One table for each, made to be read as it is in MySQL Workbench: items, vendors, colours...

A row points to another master by its name (items.category = Lace), so no second table is needed to read it. The
database changes the name in all rows when it is changed in its own master (see make_tables.py).
"""
from django.db import models
from django.db.models import UniqueConstraint

from . import vendor_details


def link(to, **more):
    return models.ForeignKey(to, models.PROTECT, to_field='name', related_name='+', db_constraint=False, **more)


def number(column, places=4):
    return models.DecimalField(max_digits=14, decimal_places=places, null=True, db_column=column)


def text(column, length=100):
    """A text that may stay blank."""
    return models.CharField(max_length=length, blank=True, default='', db_column=column)


def day(column):
    return models.DateField(null=True, db_column=column)


def code(column='code'):
    return models.CharField(max_length=60, primary_key=True, db_column=column)


def saved_by():
    """Who saved the row last. A user name, so that it can be read in the table itself."""
    return models.CharField(max_length=150)


def simple(name, table, **more):
    """A master with only a name, and perhaps one thing more."""
    return type(name, (models.Model,), {
        '__module__': __name__, 'code': code(), 'name': models.CharField(max_length=200, unique=True), **more,
        'saved_by': saved_by(), 'saved_on': models.DateTimeField(), 'Meta': type('Meta', (), {'db_table': table})})


ItemType = simple('ItemType', 'item_types', converts=text('unit_conversion', 10))  # Yes: KG, MTR and YD of its items go into each other, see units.py
Colour = simple('Colour', 'colours')
Unit = simple('Unit', 'units', measures=text('measures_in', 10))  # KG, MTR, YD, IN or Other
Warehouse = simple('Warehouse', 'warehouses')
CuttingTable = simple('CuttingTable', 'tables')
Cup = simple('Cup', 'cups')
Brand = simple('Brand', 'brands')
ArticleCategory = simple('ArticleCategory', 'article_categories')


class Category(models.Model):
    """Raw material has three levels: item type, category, sub category. See levels.py for the rules."""
    code = code()
    itemType = link(ItemType, db_column='item_type', null=True)  # blank only in a row from before version 31
    name = models.CharField(max_length=200, unique=True)
    saved_by = saved_by()
    saved_on = models.DateTimeField()

    class Meta:
        db_table = 'categories'


class SubCategory(models.Model):
    code = code()
    category = link(Category, db_column='category')
    name = models.CharField(max_length=100)
    saved_by = saved_by()
    saved_on = models.DateTimeField()

    class Meta:
        db_table = 'sub_categories'
        constraints = [UniqueConstraint(fields=['name', 'category'], name='sub_categories_once')]


class Bin(models.Model):
    code = code()
    name = models.CharField(max_length=200)
    warehouse = link(Warehouse, db_column='warehouse')
    saved_by = saved_by()
    saved_on = models.DateTimeField()

    class Meta:
        db_table = 'bins'
        constraints = [UniqueConstraint(fields=['name', 'warehouse'], name='bins_once')]


class Vendor(models.Model):
    code = code('vendor_id')
    name = models.CharField(max_length=200, unique=True)
    type = models.CharField(max_length=20, db_column='work')
    phone = text('phone', 40)  # 10 digits, the user name of the vendor's login
    email = text('gmail', 254)
    password = models.CharField(max_length=128, db_column='password_hash')  # never the password itself
    passwordSent = models.DateTimeField(null=True, db_column='password_sent_on')
    # The people to talk to. See vendor_details.py for the rules
    c1Name = text('coordinator_1_name', 200)
    c1Phone = text('coordinator_1_mobile', 10)
    c1Email = text('coordinator_1_gmail', 254)
    c1Role = text('coordinator_1_designation')
    c1Dob = day('coordinator_1_date_of_birth')
    c1Password = text('coordinator_1_password_hash', 128)  # each one has an own login
    c2Name = text('coordinator_2_name', 200)
    c2Phone = text('coordinator_2_mobile', 10)
    c2Email = text('coordinator_2_gmail', 254)
    c2Role = text('coordinator_2_designation')
    c2Dob = day('coordinator_2_date_of_birth')
    c2Password = text('coordinator_2_password_hash', 128)  # each one has an own login
    c3Name = text('coordinator_3_name', 200)
    c3Phone = text('coordinator_3_mobile', 10)
    c3Email = text('coordinator_3_gmail', 254)
    c3Role = text('coordinator_3_designation')
    c3Dob = day('coordinator_3_date_of_birth')
    c3Password = text('coordinator_3_password_hash', 128)  # each one has an own login
    # Bank and business
    firmType = text('type_of_firm', 20)
    gstNo = text('gst_no', 15)
    gstFile = text('gst_certificate', 200)  # names of files, see vendor_files.py
    msmeFile = text('msme_certificate', 200)
    panFile = text('pan_card', 200)
    photoFile = text('photo', 200)
    bankFile = text('bank_document', 200)
    panNo = text('pan_no', 10)
    msmeNo = text('msme_no', 19)
    address = text('address', 500)
    city = text('city')
    state = text('state')
    pin = text('pin_code', 6)
    accountName = text('account_holder_name', 200)
    bankName = text('bank_name')
    accountNo = text('account_no', 18)
    ifsc = text('ifsc_code', 11)
    branch = text('branch')
    accountType = text('account_type', 10)
    ownerName = text('owner_name', 200)
    organisation = text('owner_organisation', 200)
    ownerPhone = text('owner_mobile', 10)
    ownerEmail = text('owner_gmail', 254)
    ownerDob = day('owner_date_of_birth')
    ownerAddress = text('owner_address', 500)
    ownerPassword = text('owner_password_hash', 128)
    saved_by = saved_by()
    saved_on = models.DateTimeField()

    class Meta:
        db_table = 'vendors'


class Item(models.Model):
    """Raw material, with the fields of the Item Master in the present ERP. One line is one item in one colour."""
    #: Not used any more. The columns stay, so what was saved in them is not lost, but no screen reads or writes them.
    UNUSED = ('kind', 'subCategory2', 'attributeType', 'issuePrice', 'minStock', 'reorderQty', 'active')
    code = code('item_code')
    name = models.CharField(max_length=200, db_column='item_name')
    technicalName = text('technical_name', 200)
    refCode = text('ref_code')
    hsnCode = text('hsn_code', 20)
    kind = text('fabric_or_material', 20)
    category = link(Category, db_column='category')
    subCategory1 = text('sub_category_1')  # a name in sub_categories, under the category of this row
    subCategory2 = text('sub_category_2')
    colour = link(Colour, db_column='colour', null=True)
    unit = link(Unit, db_column='unit')  # the stock is counted in this one
    purchaseUnit = text('purchase_unit', 10)  # KG, MTR or YD, only what a form starts with. Blank: the same as unit
    issueUnit = text('issue_unit', 10)
    attributeType = text('attribute_type')
    itemType = link(ItemType, db_column='item_type', null=True)
    gsm = text('gsm', 40)
    width = text('width', 40)
    issuePrice = number('m_issue_price')
    gst = number('gst_percent')
    warehouse = link(Warehouse, db_column='warehouse', null=True)
    minStock = number('min_stock')
    reorderQty = number('reorder_qty')
    lifoFifo = text('lifo_fifo', 10)
    qcReq = text('qc_required', 10)
    active = models.CharField(max_length=10, default='Active', db_column='status')
    remarks = text('remarks', 1000)
    saved_by = saved_by()
    saved_on = models.DateTimeField()

    class Meta:
        db_table = 'items'
        constraints = [UniqueConstraint(fields=['name', 'colour'], name='items_once_in_colour')]


class Article(models.Model):
    """One line is one size of an article in one colour, cup and type. See articles.py for the codes."""
    code = code('line_code')
    brand = link(Brand, db_column='brand', null=True)
    fgCategory = link(ArticleCategory, db_column='category')
    articleCode = models.CharField(max_length=20, db_index=True, default='', db_column='article_code')
    itemCode = models.CharField(max_length=60, db_index=True, default='', db_column='item_code')
    barcode = models.CharField(max_length=60, unique=True, null=True, db_column='barcode')
    name = models.CharField(max_length=200, db_column='article_name')
    cup = link(Cup, db_column='cup', null=True)
    colour = link(Colour, db_column='colour')
    size = text('size', 10)
    mrp = number('mrp', 2)
    wsp = number('wsp', 2)
    boxMrp = number('box_mrp', 2)
    packingQty = number('packing_qty', 0)
    type = models.CharField(max_length=20, default='Production', db_column='type')
    hsnCode = text('hsn_code', 20)
    packingType = text('packing_type')
    active = models.CharField(max_length=10, default='Active', db_column='status')
    remarks = text('remarks', 1000)
    saved_by = saved_by()
    saved_on = models.DateTimeField()

    class Meta:
        db_table = 'articles'
        constraints = [UniqueConstraint(fields=['name', 'colour', 'cup', 'type', 'size'], name='articles_once_in_size')]


#: Name used by the screens -> table. A master stands after the ones it points to.
MASTERS = {
    'itemType': ItemType, 'category': Category, 'subCategory': SubCategory, 'colour': Colour, 'unit': Unit, 'warehouse': Warehouse, 'bin': Bin,
    'table': CuttingTable, 'cup': Cup, 'vendor': Vendor, 'item': Item, 'brand': Brand, 'fgCategory': ArticleCategory, 'article': Article,
}
#: The sizes an article can have. A panty size has a number too (S = 32 ... 5XL = 46). The same lists are in
#: frontend/src/domain/masters.ts.
SIZES = {
    'Bra': [str(n) for n in range(28, 53, 2)],
    'Panty': ['XS', 'S', 'M', 'L', 'XL', '2XL', '3XL', '4XL', '5XL'],
}
CHOICES = {
    ('itemType', 'converts'): ['Yes', 'No'], ('unit', 'measures'): ['KG', 'MTR', 'YD', 'IN', 'Other'],
    ('item', 'purchaseUnit'): ['KG', 'MTR', 'YD'], ('item', 'issueUnit'): ['KG', 'MTR', 'YD'],
    ('item', 'lifoFifo'): ['LIFO', 'FIFO'], ('item', 'qcReq'): ['Yes', 'No'],
    ('article', 'type'): ['Finished Good', 'Production'], ('article', 'active'): ['Active', 'Deactive'],
    ('vendor', 'type'): ['Raw material', 'Job work', 'Stitching', 'Finished goods'],
    **vendor_details.CHOICES,
}
