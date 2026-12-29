"""The masters. One table for each, with names that are easy to find in MySQL Workbench: master_item, master_vendor...

A master points to another one by its code (item.category_code = ca1). The views view_item, view_vendor... show the
names in place of the codes: see views_sql.py.
"""
from django.db import models
from django.db.models import UniqueConstraint


class Master(models.Model):
    code = models.CharField(max_length=60, primary_key=True)

    class Meta:
        abstract = True


class Saved(models.Model):
    """Who saved a row and when. A user name, not a link, so that it can be read in the table itself."""
    added_by = models.CharField(max_length=150)
    added_on = models.DateTimeField()
    saved_by = models.CharField(max_length=150)
    saved_on = models.DateTimeField()

    class Meta:
        abstract = True


def link(to, name, **more):
    return models.ForeignKey(to, models.PROTECT, db_column=name + '_code', related_name='+', **more)


def number(**more):
    return models.DecimalField(max_digits=14, decimal_places=4, **more)


def text(column, length=100):
    """A text that may stay blank."""
    return models.CharField(max_length=length, blank=True, default='', db_column=column)


def unique(table, *fields):
    return [UniqueConstraint(fields=fields, name=table + '_once')]


def simple(name, table, length=200):
    """A master with only a name."""
    meta = type('Meta', (), {'db_table': table})
    return type(name, (Master, Saved), {
        '__module__': __name__, 'name': models.CharField(max_length=length, unique=True), 'Meta': meta})


Category = simple('Category', 'master_category')
Colour = simple('Colour', 'master_colour')
Unit = simple('Unit', 'master_unit')
Terms = simple('Terms', 'master_terms', 500)
Warehouse = simple('Warehouse', 'master_warehouse')
CuttingTable = simple('CuttingTable', 'master_table')
Season = simple('Season', 'master_season')
Cup = simple('Cup', 'master_cup')
ArticleColour = simple('ArticleColour', 'master_article_colour')
Brand = simple('Brand', 'master_brand')
ArticleCategory = simple('ArticleCategory', 'master_article_category')
Size = simple('Size', 'master_size')


class Bin(Master, Saved):
    name = models.CharField(max_length=200)
    warehouse = link(Warehouse, 'warehouse')

    class Meta:
        db_table = 'master_bin'
        constraints = unique('master_bin', 'name', 'warehouse')


class Item(Master, Saved):
    """Raw material, with every field of the Item Master in the present ERP. `code` is its Item Code."""
    name = models.CharField(max_length=200, unique=True, db_column='item_name')
    technicalName = text('technical_name', 200)
    refCode = text('ref_code')
    hsnCode = text('hsn_code', 20)
    kind = models.CharField(max_length=20, db_column='fabric_or_material')
    category = link(Category, 'category')
    subCategory1 = text('sub_category_1')
    subCategory2 = text('sub_category_2')
    colour = link(Colour, 'colour', null=True)
    unit = link(Unit, 'unit')
    attributeType = text('attribute_type')
    itemType = text('item_type')
    gsm = text('gsm', 40)
    width = text('width', 40)
    issuePrice = number(db_column='m_issue_price', null=True)
    gst = number(db_column='gst_percent', null=True)
    warehouse = link(Warehouse, 'warehouse', null=True)
    minStock = number(db_column='min_stock', null=True)
    reorderQty = number(db_column='reorder_qty', null=True)
    lifoFifo = text('lifo_fifo', 10)
    qcReq = text('qc_required', 10)
    active = models.CharField(max_length=10, default='Active', db_column='status')
    remarks = text('remarks', 1000)

    class Meta:
        db_table = 'master_item'


class Vendor(Master, Saved):
    name = models.CharField(max_length=200, unique=True)
    type = models.CharField(max_length=20, db_column='work')
    phone = models.CharField(max_length=40, blank=True)
    password = models.CharField(max_length=128, db_column='password_hash')  # never the password itself

    class Meta:
        db_table = 'master_vendor'


class Article(Master, Saved):
    """Made in the FG software. Here it can only be seen."""
    name = models.CharField(max_length=200, unique=True)
    brand = link(Brand, 'brand')
    category = link(ArticleCategory, 'article_category')
    season = link(Season, 'season')
    colours = models.ManyToManyField(ArticleColour, db_table='article_has_colour', related_name='+')
    cups = models.ManyToManyField(Cup, db_table='article_has_cup', related_name='+')
    sizes = models.ManyToManyField(Size, db_table='article_has_size', related_name='+')

    class Meta:
        db_table = 'master_article'


class ItemCode(Master, Saved):
    """One article in one colour and cup."""
    name = models.CharField(max_length=200, unique=True)
    article = link(Article, 'article')
    colour = link(ArticleColour, 'article_colour')
    cup = link(Cup, 'cup', null=True)

    class Meta:
        db_table = 'master_item_code'


class VendorRate(Master, Saved):
    vendor = link(Vendor, 'vendor')
    item = link(Item, 'item')
    rate = number()

    class Meta:
        db_table = 'master_vendor_rate'
        constraints = unique('master_vendor_rate', 'vendor', 'item')


class BomFabric(Master, Saved):
    article = link(Article, 'article')
    item = link(Item, 'item')
    perPc = number(db_column='qty_for_1_piece')
    type = models.CharField(max_length=20, db_column='fabric_type')

    class Meta:
        db_table = 'master_bom_fabric'
        constraints = unique('master_bom_fabric', 'article', 'item')


class BomMaterial(Master, Saved):
    article = link(Article, 'article')
    item = link(Item, 'item')
    perPc = number(db_column='qty_for_1_piece')

    class Meta:
        db_table = 'master_bom_material'
        constraints = unique('master_bom_material', 'article', 'item')


class CutRatio(Master, Saved):
    article = link(Article, 'article')
    size = link(Size, 'size')
    ratio = number()

    class Meta:
        db_table = 'master_fabric_cut_plan'
        constraints = unique('master_fabric_cut_plan', 'article', 'size')


class BomJob(Master, Saved):
    output = link(Item, 'item_we_get_back')
    input = link(Item, 'item_we_send')
    perUnit = number(db_column='sent_for_1_unit_back')

    class Meta:
        db_table = 'master_subcontracting_bom'
        constraints = unique('master_subcontracting_bom', 'output', 'input')


class JobRate(Master, Saved):
    vendor = link(Vendor, 'vendor')
    item = link(Item, 'item_we_get_back')
    rate = number()

    class Meta:
        db_table = 'master_subcontracting_rate'
        constraints = unique('master_subcontracting_rate', 'vendor', 'item')


class StitchRate(Master, Saved):
    vendor = link(Vendor, 'vendor')
    article = link(Article, 'article')
    rate = number(db_column='rate_for_1_piece')

    class Meta:
        db_table = 'master_stitching_rate'
        constraints = unique('master_stitching_rate', 'vendor', 'article')


class Msl(Master, Saved):
    # `code` is taken by the code of the row, so the item code is called item_code here
    item_code = link(ItemCode, 'item')
    size = link(Size, 'size')
    msl = number()

    class Meta:
        db_table = 'master_msl'
        constraints = unique('master_msl', 'item_code', 'size')


class Restriction(Master, Saved):
    article = models.OneToOneField(Article, models.PROTECT, db_column='article_code', related_name='+')
    note = models.CharField(max_length=500, db_column='restriction')

    class Meta:
        db_table = 'master_article_restriction'


class Barcode(Master, Saved):
    name = models.CharField(max_length=200, unique=True, db_column='label_name')
    width = number(db_column='width_mm')
    height = number(db_column='height_mm')

    class Meta:
        db_table = 'master_barcode_label'


class Counter(models.Model):
    """The last number given to a new row of a master."""
    master = models.CharField(max_length=30, primary_key=True)
    last = models.PositiveIntegerField(default=0)

    class Meta:
        db_table = 'master_last_number'


class History(models.Model):
    """One line for every row that was added or changed."""
    saved_on = models.DateTimeField()
    saved_by = models.CharField(max_length=150)
    master = models.CharField(max_length=30)
    code = models.CharField(max_length=60)
    what = models.TextField()

    class Meta:
        db_table = 'master_history'
        indexes = [models.Index(fields=['master', 'code'], name='master_history_row')]


#: Name used by the screens -> table. The order is the order of saving: a master stands after the ones it points to.
MASTERS = {
    'category': Category, 'colour': Colour, 'unit': Unit, 'terms': Terms, 'warehouse': Warehouse, 'bin': Bin,
    'table': CuttingTable, 'season': Season, 'cup': Cup, 'fgColour': ArticleColour, 'brand': Brand,
    'fgCategory': ArticleCategory, 'size': Size, 'item': Item, 'vendor': Vendor, 'article': Article,
    'itemCode': ItemCode, 'vendorRate': VendorRate, 'bomFabric': BomFabric, 'bomMaterial': BomMaterial,
    'cutRatio': CutRatio, 'bomJob': BomJob, 'jobRate': JobRate, 'stitchRate': StitchRate, 'msl': Msl,
    'restriction': Restriction, 'barcode': Barcode,
}
READ_ONLY = ('article', 'itemCode')  # made in the FG software
CHOICES = {
    ('item', 'kind'): ['Fabric', 'Material'], ('item', 'lifoFifo'): ['LIFO', 'FIFO'], ('item', 'qcReq'): ['Yes', 'No'],
    ('item', 'active'): ['Active', 'Deactive'], ('bomFabric', 'type'): ['MAIN', 'ASTER'],
    ('vendor', 'type'): ['Raw material', 'Job work', 'Stitching', 'Finished goods'],
}
