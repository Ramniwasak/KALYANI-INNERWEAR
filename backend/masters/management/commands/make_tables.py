"""Makes the tables that are missing, and adds columns that are new. It never removes or changes a row, and only
fills in what the units of older rows measure (masters/units.py).

Used in place of Django's migrate, which would add tables of its own. A change that this cannot do, such as another
name for a column, needs its own lines here.
"""
from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand
from django.db import connection, models

from accounts.models import UserRight
from chat.models import TABLES as CHAT
from masters import units
from masters.models import MASTERS
from purchase.models import TABLES
from store.models import TABLES as STORE


def add_columns(cursor, model):
    there = {c.name for c in connection.introspection.get_table_description(cursor, model._meta.db_table)}
    for field in model._meta.local_fields:
        if field.column not in there:
            with connection.schema_editor() as editor:
                editor.add_field(model, field)


class Command(BaseCommand):
    help = __doc__

    def handle(self, *args, **options):
        for model in [get_user_model(), UserRight, *MASTERS.values(), *TABLES, *STORE, *CHAT]:
            table = model._meta.db_table
            with connection.cursor() as cursor:
                if table not in connection.introspection.table_names(cursor):
                    with connection.schema_editor() as editor:
                        editor.create_model(model)
                add_columns(cursor, model)
                if connection.vendor != 'sqlite':
                    self.links(cursor, model)
        units.fill()

    @staticmethod
    def links(cursor, model):
        """The database itself keeps a name the same everywhere, also when somebody changes it in Workbench."""
        table = model._meta.db_table
        there = connection.introspection.get_constraints(cursor, table)
        for field in model._meta.local_fields:
            name = f'{table}_{field.column}'
            if isinstance(field, models.ForeignKey) and name not in there:
                to = field.related_model._meta.db_table
                cursor.execute(f'alter table {table} add constraint {name} foreign key ({field.column}) '
                               f'references {to} ({field.target_field.column}) on update cascade')
