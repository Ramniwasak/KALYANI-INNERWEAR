"""Version 11: the articles table gets one line for each size, in place of a text with all sizes. Only for MySQL.

Works on the table that is there, after a backup. The column `sizes` goes last, so after a stop halfway the next start
goes on.
"""
from pathlib import Path

from django.core.management.base import BaseCommand
from django.db import connection, transaction
from django.utils import timezone

from masters.articles import number
from masters.models import Article, Brand

from .make_tables import add_columns
from .one_database import write_backup


class Command(BaseCommand):
    help = __doc__

    def add_arguments(self, parser):
        parser.add_argument('backups', type=Path)

    def handle(self, *args, backups, **options):
        if connection.vendor != 'mysql':
            return
        with connection.cursor() as cursor:
            if 'articles' not in connection.introspection.table_names(cursor) or 'sizes' not in self.columns(cursor):
                return
            here = connection.settings_dict['NAME']
            backups.mkdir(parents=True, exist_ok=True)
            write_backup(cursor, here, backups / f'{here} {timezone.localtime():%Y-%m-%d %H-%M-%S} before sizes.sql')

            if 'article_code' in self.columns(cursor):
                cursor.execute('alter table articles rename column article_code to line_code')
            cursor.execute('alter table articles modify sizes varchar(200) null, modify brand varchar(200) null')
            with connection.schema_editor() as editor:
                if 'brands' not in connection.introspection.table_names(cursor):
                    editor.create_model(Brand)
            add_columns(cursor, Article)
            for name in ('articles_once', 'articles_once_in_type'):
                if name in connection.introspection.get_constraints(cursor, 'articles'):
                    cursor.execute(f'alter table articles drop index {name}')

            with transaction.atomic():
                self.split(cursor)
            rule = Article._meta.constraints[0]
            if rule.name not in connection.introspection.get_constraints(cursor, 'articles'):
                with connection.schema_editor() as editor:
                    editor.add_constraint(Article, rule)
            self.order(cursor)
            cursor.execute('alter table articles drop column sizes')
        self.stdout.write(f'Every size of an article has its own line now. A backup from before is in the folder {backups}')

    @staticmethod
    def columns(cursor):
        return [c.name for c in connection.introspection.get_table_description(cursor, 'articles')]

    @staticmethod
    def split(cursor):
        cursor.execute("update articles set brand = null where trim(brand) = ''")
        cursor.execute('select brand, saved_by, saved_on from articles where brand is not null order by line_code')
        known = {b.lower() for b in Brand.objects.values_list('name', flat=True)}
        for brand, by, on in cursor.fetchall():
            if brand.lower() not in known:
                known.add(brand.lower())
                Brand.objects.create(code=f'brand-{len(known):04}', name=brand, saved_by=by, saved_on=timezone.make_aware(on) if timezone.is_naive(on) else on)
        cursor.execute("select line_code, sizes from articles where item_code = '' order by line_code")
        sizes = {code: [s.strip() for s in (text or '').split(',') if s.strip()] for code, text in cursor.fetchall()}
        old = list(Article.objects.filter(code__in=sizes).order_by('code'))
        used = [int(c[8:]) for c in Article.objects.values_list('code', flat=True) if c.startswith('article-') and c[8:].isdigit()]
        last, lines = max(used, default=0), []
        for row in old:
            first, *others = [s[:10] for s in sizes[row.code]] or ['']
            row.size = first
            lines.append(row)
            for size in others:
                last += 1
                copy = Article(**{f.attname: getattr(row, f.attname) for f in Article._meta.local_fields} | {'code': f'article-{last:04}', 'size': size})
                copy._state.adding = True
                lines.append(copy)
        number(lines, [*Article.objects.exclude(itemCode=''), *lines])
        Article.objects.bulk_update([r for r in lines if r.code in sizes], ['size', 'itemCode', 'barcode'], batch_size=200)
        Article.objects.bulk_create([r for r in lines if r.code not in sizes], batch_size=500)

    @staticmethod
    def order(cursor):
        """The columns in the order of the model, so that the table reads well in Workbench."""
        cursor.execute("select column_name, column_type, is_nullable from information_schema.columns "
                       "where table_schema = database() and table_name = 'articles'")
        types = {name: f'{kind} {"null" if null == "YES" else "not null"}' for name, kind, null in cursor.fetchall()}
        after, parts = 'first', []
        for f in Article._meta.local_fields:
            parts.append(f'modify `{f.column}` {types[f.column]} {after}')
            after = f'after `{f.column}`'
        cursor.execute('alter table articles ' + ', '.join(parts))
