"""The masters. One table for each, made to be read as it is in MySQL Workbench: items, vendors, colours...

A row points to another master by its name (items.category = Lace), so no second table is needed to read it. The
database changes the name in all rows when it is changed in its own master (see make_tables.py).
"""
from django.db import models
from django.db.models import UniqueConstraint


def link(to, **more):
    return models.ForeignKey(to, models.PROTECT, to_field='name', related_name='+', db_constraint=False, **more)


def number(column, places=4):
    return models.DecimalField(max_digits=14, decimal_places=places, null=True, db_column=column)


def text(column, length=100):
    """A text that may stay blank."""
    return models.CharField(max_length=length, blank=True, default='', db_column=column)


def code(column='code'):
    return models.CharField(max_length=60, primary_key=True, db_column=column)


def saved_by():
    """Who saved the row last. A user name, so that it can be read in the table itself."""
    return models.CharField(max_length=150)


def simple(name, table):
    """A master with only a name."""
    return type(name, (models.Model,), {
        '__module__': __name__, 'code': code(), 'name': models.CharField(max_length=200, unique=True),
        'saved_by': saved_by(), 'saved_on': models.DateTimeField(), 'Meta': type('Meta', (), {'db_table': table})})


Category = simple('Category', 'categories')
Colour = simple('Colour', 'colours')
Unit = simple('Unit', 'units')
Warehouse = simple('Warehouse', 'warehouses')
CuttingTable = simple('CuttingTable', 'tables')
Cup = simple('Cup', 'cups')
Brand = simple('Brand', 'brands')
ArticleCategory = simple('ArticleCategory', 'article_categories')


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
    saved_by = saved_by()
    saved_on = models.DateTimeField()

    class Meta:
        db_table = 'vendors'


class Item(models.Model):
    """Raw material, with every field of the Item Master in the present ERP."""
    code = code('item_code')
    name = models.CharField(max_length=200, unique=True, db_column='item_name')
    technicalName = text('technical_name', 200)
    refCode = text('ref_code')
    hsnCode = text('hsn_code', 20)
    kind = models.CharField(max_length=20, db_column='fabric_or_material')
    category = link(Category, db_column='category')
    subCategory1 = text('sub_category_1')
    subCategory2 = text('sub_category_2')
    colour = link(Colour, db_column='colour', null=True)
    unit = link(Unit, db_column='unit')
    attributeType = text('attribute_type')
    itemType = text('item_type')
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
    'category': Category, 'colour': Colour, 'unit': Unit, 'warehouse': Warehouse, 'bin': Bin, 'table': CuttingTable,
    'cup': Cup, 'vendor': Vendor, 'item': Item, 'brand': Brand, 'fgCategory': ArticleCategory, 'article': Article,
}
#: The sizes an article can have. A panty size has a number too (S = 32 ... 5XL = 46). The same lists are in
#: frontend/src/domain/masters.ts.
SIZES = {
    'Bra': [str(n) for n in range(28, 53, 2)],
    'Panty': ['XS', 'S', 'M', 'L', 'XL', '2XL', '3XL', '4XL', '5XL'],
}
CHOICES = {
    ('item', 'kind'): ['Fabric', 'Material'], ('item', 'lifoFifo'): ['LIFO', 'FIFO'], ('item', 'qcReq'): ['Yes', 'No'],
    ('item', 'active'): ['Active', 'Deactive'],
    ('article', 'type'): ['Finished Good', 'Production'], ('article', 'active'): ['Active', 'Deactive'],
    ('vendor', 'type'): ['Raw material', 'Job work', 'Stitching', 'Finished goods'],
}
