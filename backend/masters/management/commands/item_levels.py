"""Version 31: item types and sub categories get their own masters, and one item name can be there in many colours. Only
for MySQL.

What was typed as Item Type and Sub Category 1 in the items goes into the new masters, and each category gets its item
type when all of its items have the same one. A PO line points to the item by its code, in place of the name. No row of
the items goes away. Works after a backup. The rule that an item name is there once goes last, so after a stop halfway
the next start goes on.
"""
from pathlib import Path

from django.core.management.base import BaseCommand
from django.db import connection, transaction
from django.utils import timezone

from masters.models import Category, Item, ItemType, SubCategory

from .one_database import write_backup


def table_names(cursor):
    return connection.introspection.table_names(cursor)


def rules(cursor, table):
    return connection.introspection.get_constraints(cursor, table)


def columns(cursor, table):
    return {c.name: c for c in connection.introspection.get_table_description(cursor, table)}


class Command(BaseCommand):
    help = __doc__

    def add_arguments(self, parser):
        parser.add_argument('backups', type=Path)

    def handle(self, *args, backups, **options):
        if connection.vendor != 'mysql':
            return
        with connection.cursor() as cursor:
            if 'items' not in table_names(cursor):
                return
            once = [name for name, r in rules(cursor, 'items').items() if r['unique'] and r['columns'] == ['item_name']]
            if not once:
                return
            here = connection.settings_dict['NAME']
            backups.mkdir(parents=True, exist_ok=True)
            write_backup(cursor, here, backups / f'{here} {timezone.localtime():%Y-%m-%d %H-%M-%S} before item levels.sql')

            with connection.schema_editor() as editor:
                for model in (ItemType, SubCategory):
                    if model._meta.db_table not in table_names(cursor):
                        editor.create_model(model)
            if 'item_type' not in columns(cursor, 'categories'):
                cursor.execute('alter table categories add column item_type varchar(200) null after code')
            cursor.execute('alter table items modify item_type varchar(200) null')
            with transaction.atomic():
                self.fill(cursor)
            if 'purchase_order_items' in table_names(cursor):
                self.orders(cursor)
            rule = Item._meta.constraints[0]
            if rule.name not in rules(cursor, 'items'):
                with connection.schema_editor() as editor:
                    editor.add_constraint(Item, rule)
            for name in once:
                cursor.execute(f'alter table items drop index `{name}`')
        self.stdout.write('Item Type, Category and Sub Category have their own masters now, and an item can have many colours.\n'
                          f'A backup from before is in the folder {backups}')

    @staticmethod
    def fill(cursor):
        now = timezone.now()
        cursor.execute("update items set item_type = nullif(trim(item_type), ''), sub_category_1 = trim(sub_category_1)")
        # MySQL says which spellings are the same, because its rules for the new tables are the ones that count
        cursor.execute('select min(item_type), min(saved_by) from items where item_type is not null group by item_type order by 1')
        known = ItemType.objects.count()
        for name, by in cursor.fetchall():
            if not ItemType.objects.filter(name=name).exists():
                known += 1
                ItemType.objects.create(code=f'item-type-{known:04}', name=name, saved_by=by, saved_on=now)
        cursor.execute("select category, min(sub_category_1), min(saved_by) from items where sub_category_1 <> '' group by category, sub_category_1 order by 1, 2")
        known = SubCategory.objects.count()
        for category, name, by in cursor.fetchall():
            if not SubCategory.objects.filter(category=category, name=name).exists():
                known += 1
                SubCategory.objects.create(code=f'sub-category-{known:04}', category_id=category, name=name, saved_by=by, saved_on=now)
        # One spelling everywhere
        cursor.execute('update items i join item_types t on t.name = i.item_type set i.item_type = t.name')
        cursor.execute('update items i join sub_categories s on s.category = i.category and s.name = i.sub_category_1 set i.sub_category_1 = s.name')
        for category in Category.objects.filter(itemType=None):
            kinds = set(Item.objects.filter(category=category.name).values_list('itemType', flat=True))
            if len(kinds) == 1 and None not in kinds:
                Category.objects.filter(pk=category.pk).update(itemType=kinds.pop())

    @staticmethod
    def orders(cursor):
        if 'colour' not in columns(cursor, 'purchase_order_items'):
            cursor.execute('alter table purchase_order_items add column colour varchar(200) not null after item_name')
        cursor.execute('update purchase_order_items p join items i on i.item_name = p.item_name set p.item_code = i.item_code where p.item_code <> i.item_code')
        if 'purchase_order_items_item_name' in rules(cursor, 'purchase_order_items'):
            cursor.execute('alter table purchase_order_items drop foreign key purchase_order_items_item_name')
        for name, r in rules(cursor, 'purchase_order_items').items():
            if r['index'] and r['columns'] == ['item_name']:
                cursor.execute(f'alter table purchase_order_items drop index `{name}`')
