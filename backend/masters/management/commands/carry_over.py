"""Once: copies the logins and masters of the first test database (kalyani_test) into the new one. Only reads the old one."""
from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand
from django.db import connection, models, transaction
from django.utils import timezone

from masters.models import MASTERS

OLD = {
    'category': 'master_category', 'colour': 'master_colour', 'unit': 'master_unit', 'warehouse': 'master_warehouse',
    'bin': 'master_bin', 'table': 'master_table', 'cup': 'master_cup', 'vendor': 'master_vendor', 'item': 'master_item'}
OTHER_NAMES = {'item_code': ['code'], 'vendor_id': ['code'], 'item_name': ['name'], 'fabric_or_material': ['type'],
               'user_name': ['username'], 'password_hash': ['password'], 'is_admin': ['is_superuser'], 'active': ['is_active']}


def rows(cursor, database, table):
    cursor.execute(f'select * from {database}.{table}')
    names = [c[0] for c in cursor.description]
    return [dict(zip(names, r)) for r in cursor.fetchall()]


def build(model, old, names):
    made = model()
    for f in model._meta.local_fields:
        if isinstance(f, models.ForeignKey):
            value = names[f.related_model].get(old.get(f.column + '_code'))
        else:
            column = next((c for c in [f.column, *OTHER_NAMES.get(f.column, [])] if c in old), None)
            if column is None:
                continue  # a field that the old version did not have keeps its blank value
            value = old[column]
            if isinstance(f, models.DateTimeField) and value and timezone.is_naive(value):
                value = timezone.make_aware(value)
        setattr(made, f.attname, value)
    return made


class Command(BaseCommand):
    help = __doc__

    def add_arguments(self, parser):
        parser.add_argument('old')

    def handle(self, *args, old, **options):
        User = get_user_model()
        if User.objects.exists():
            return
        with connection.cursor() as cursor, transaction.atomic():
            cursor.execute('select table_name from information_schema.tables where table_schema = %s', [old])
            there = {r[0] for r in cursor.fetchall()}
            if 'auth_user' not in there:
                return
            users = User.objects.bulk_create([build(User, r, {}) for r in rows(cursor, old, 'auth_user')])
            names, count = {}, 0
            for master, table in OLD.items():
                model = MASTERS[master]
                made = [build(model, r, names) for r in rows(cursor, old, table)] if table in there else []
                model.objects.bulk_create(made, batch_size=500)
                names[model] = {r.code: r.name for r in made}
                count += len(made)
        self.stdout.write(f'Copied from the old database {old}: {len(users)} logins, {count} lines of the masters.')
