"""Makes the tables that are missing, and adds columns that are new. It never removes or changes
anything else than the codes of articles from before version 10.

Used in place of Django's migrate, which would add tables of its own. A change that this cannot do, such as another
name for a column, needs its own lines here.
"""
import re

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand
from django.db import connection, models

from masters.models import M_MARK, MASTERS, Article


class Command(BaseCommand):
    help = __doc__

    def handle(self, *args, **options):
        for model in [get_user_model(), *MASTERS.values()]:
            table = model._meta.db_table
            with connection.cursor() as cursor:
                if table not in connection.introspection.table_names(cursor):
                    with connection.schema_editor() as editor:
                        editor.create_model(model)
                there = {c.name for c in connection.introspection.get_table_description(cursor, table)}
                for field in model._meta.local_fields:
                    if field.column not in there:
                        with connection.schema_editor() as editor:
                            editor.add_field(model, field)
                if connection.vendor != 'sqlite':
                    self.links(cursor, model)
        for old, m_code in list(Article.objects.values_list('code', 'mCode')):
            new = re.sub(r'^article-(?=\d+$)', 'A', old)  # version 9 wrote article-0001. Nothing points to an article yet
            if (new, M_MARK + new) != (old, m_code):
                Article.objects.filter(code=old).update(code=new, mCode=M_MARK + new)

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
                               f'references {to} (name) on update cascade')
