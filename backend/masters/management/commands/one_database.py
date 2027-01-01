"""Brings the database to its own tables: brings over the rows of the earlier versions, then takes their tables away.

Versions 1 to 4 kept many tables and views in this same database, version 5 used a second database. First everything
is written to a backup file. Rows that are already here stay as they are. A stop halfway does no harm: the next start
goes on. Tables that the software did not make are never touched.
"""
import os
import re
from pathlib import Path

from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.core.management.base import BaseCommand
from django.db import connection, models, transaction
from django.utils import timezone

from accounts.models import UserRight
from chat.models import TABLES as CHAT
from masters.models import MASTERS
from purchase.models import TABLES
from store.models import TABLES as STORE

OTHER_NAMES = {'item_code': ['code'], 'vendor_id': ['code'], 'item_name': ['name'], 'fabric_or_material': ['type'],
               'user_name': ['username'], 'password_hash': ['password'], 'is_admin': ['is_superuser'], 'active': ['is_active']}
#: The masters of versions 3 and 4: a table master_... and a view view_... for each
OLD_MASTERS = ('article article_category article_colour article_restriction barcode_label bin bom_fabric bom_material brand '
               'category colour cup fabric_cut_plan item item_code msl season size stitching_rate subcontracting_bom '
               'subcontracting_rate table terms unit vendor vendor_rate warehouse').split()
OLD = {f'master_{m}' for m in OLD_MASTERS} | {f'view_{m}' for m in OLD_MASTERS} | set(
    'master_history master_last_number article_has_colour article_has_cup article_has_size cache auth_user auth_user_groups '
    'auth_user_user_permissions auth_group auth_group_permissions auth_permission django_admin_log django_content_type '
    'django_migrations django_session'.split())


def rows(cursor, database, table):
    cursor.execute(f'select * from `{database}`.`{table}`')
    names = [c[0] for c in cursor.description]
    return [dict(zip(names, r)) for r in cursor.fetchall()]


def tables(cursor, database):
    """Name -> is it a view"""
    cursor.execute('select table_name, table_type from information_schema.tables where table_schema = %s', [database])
    return {name: kind == 'VIEW' for name, kind in cursor.fetchall()}


def build(model, old, names):
    """A row of today from a row of an earlier version. `names` gives the name behind a code or an earlier name."""
    made = model()
    for f in model._meta.local_fields:
        if isinstance(f, models.ForeignKey):
            value = old[f.column] if f.column in old else old.get(f.column + '_code')
            # An item type was free text in those versions and is a master now. It stays in the backup
            value = None if f.column == 'item_type' else names[f.related_model].get(value, value)
        else:
            column = next((c for c in [f.column, *OTHER_NAMES.get(f.column, [])] if c in old), None)
            if column is None:
                continue  # a field that the old version did not have keeps its blank value
            value = old[column]
            if isinstance(f, models.DateTimeField) and value and timezone.is_naive(value):
                value = timezone.make_aware(value)
        setattr(made, f.attname, value)
    return made


def once(row):
    """What may be in a table only once, apart from the code."""
    return tuple(str(v).casefold() for v in ((row.username,) if hasattr(row, 'username') else
                                             (row.name, row.warehouse_id) if row._meta.db_table == 'bins' else (row.name,)))


def bring_over(model, given, names):
    """Adds the rows that are not here yet. Gives the number added, and those whose code is used by another row."""
    here = list(model.objects.all())
    known, codes = {once(r) for r in here}, {r.pk: r for r in here}
    add, clash, meant = [], [], {}
    for old in given:
        row = build(model, old, names)
        user = hasattr(row, 'username')
        if once(row) not in known and (user or row.pk not in codes):
            if user:
                row.pk = None
            else:
                codes[row.pk] = row
            add.append(row)
            known.add(once(row))
        elif once(row) not in known:
            # The same row under a newer name, or another row that got the same number
            if codes[row.pk].saved_on < row.saved_on:
                clash.append(row.name)
            meant[row.name] = meant[row.pk] = codes[row.pk].name
        if not user:
            meant.setdefault(row.pk, row.name)
    model.objects.bulk_create(add, batch_size=500)
    names[model] = meant
    return len(add), clash


def write_backup(cursor, database, file):
    """Everything in the database as SQL, so that it can be put back with MySQL Workbench."""
    words = connection.connection.literal

    def literal(value):  # a picture as numbers, because its bytes are no text
        return '0x' + value.hex() if isinstance(value, bytes) and value else words(value)
    part = file.with_suffix('.part')
    with part.open('w', encoding='utf-8') as out:
        out.write(f'-- Backup of the database {database}\nset names utf8mb4;\nset foreign_key_checks = 0;\n')
        for table, view in sorted(tables(cursor, database).items(), key=lambda t: (t[1], t[0])):
            cursor.execute(f'show create table `{database}`.`{table}`')
            made = re.sub(r' DEFINER=\S+', '', cursor.fetchone()[1])  # a view then belongs to the person who puts it back
            out.write(f'\n{made};\n'.replace(f'`{database}`.', ''))
            if view:
                continue
            cursor.execute(f'select * from `{database}`.`{table}`')
            while lines := cursor.fetchmany(200):
                out.write(f'insert into `{table}` values\n' + ',\n'.join(
                    '(' + ', '.join(literal(v) for v in line) + ')' for line in lines) + ';\n')
        out.write('\nset foreign_key_checks = 1;\n-- End of the backup\n')
        out.flush()
        os.fsync(out.fileno())
    part.replace(file)


class Command(BaseCommand):
    help = __doc__

    def add_arguments(self, parser):
        parser.add_argument('second', help='the database of version 5')
        parser.add_argument('backups', type=Path)

    def handle(self, *args, second, backups, **options):
        User = get_user_model()
        ours = {m._meta.db_table for m in [User, UserRight, *MASTERS.values(), *TABLES, *STORE, *CHAT]}
        here = connection.settings_dict['NAME']
        with connection.cursor() as cursor:
            connection.ensure_connection()
            there = tables(cursor, here)
            old = OLD & set(there) if 'auth_user' in there else set()
            other = tables(cursor, second)
            if 'users' not in other:
                other = {}  # not made by version 5
            if not old and not other:
                call_command('make_tables')
                return

            backups.mkdir(parents=True, exist_ok=True)
            now = timezone.localtime().strftime('%Y-%m-%d %H-%M-%S')
            for database, full in ((here, there), (second, other)):
                if full:
                    write_backup(cursor, database, backups / f'{database} {now}.sql')
            call_command('make_tables')

            count, clashes = 0, []
            with transaction.atomic():
                for database, full, user_table, name in (
                        (second, other, 'users', lambda k: MASTERS[k]._meta.db_table),
                        (here, old, 'auth_user', lambda k: f'master_{k}')):
                    names = {}
                    if user_table in full:
                        bring_over(User, rows(cursor, database, user_table), names)
                    for master, model in MASTERS.items():
                        given = rows(cursor, database, name(master)) if name(master) in full and master not in ('article', 'brand') else []  # those were only samples
                        added, clash = bring_over(model, given, names)
                        count += added
                        clashes += clash

            cursor.execute('set foreign_key_checks = 0')
            for t in sorted(old, key=lambda t: (t == 'auth_user', t)):  # the last one shows that all is done
                cursor.execute(f"drop {'view' if there[t] else 'table'} `{t}`")
            if other and set(other) <= ours:
                cursor.execute(f'drop database `{second}`')
            cursor.execute('set foreign_key_checks = 1')
        self.stdout.write(f'The database {here} has only its {len(ours)} tables now. Lines brought over: {count}.\n'
                          f'A backup of everything before this is in the folder {backups}')
        if clashes:
            self.stdout.write('These names are only in the backup, because their number is used by another line: ' + ', '.join(clashes))
