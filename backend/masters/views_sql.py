"""One readable view for each master, for people who look into the database: view_item shows the category by its name."""
from django.db import connections, models


def name_of(table):
    return table.replace('master_', 'view_', 1)


def selects():
    from .models import MASTERS
    for model in MASTERS.values():
        columns, joins = ['t.code'], []
        # Who and when stand last, so that the name comes first
        for f in sorted(model._meta.fields, key=lambda f: f.name in ('added_by', 'added_on', 'saved_by', 'saved_on')):
            if f.name in ('code', 'password'):
                continue
            if isinstance(f, models.ForeignKey):
                a = f'j{len(joins)}'
                to = f.related_model._meta
                joins.append((a, to.db_table, f.column))
                columns.append(f'{a}.{to.get_field("name").column} as {f.column.removesuffix("_code")}')
            else:
                columns.append('t.' + f.column)
        table = model._meta.db_table
        sql = f'select {", ".join(columns)} from {table} t'
        yield name_of(table), sql + ''.join(f' left join {to} {a} on {a}.code = t.{column}' for a, to, column in joins)


def drop(using, **_):
    with connections[using].cursor() as cursor:
        there = {t.name for t in connections[using].introspection.get_table_list(cursor) if t.type == 'v'}
        for name, _sql in selects():
            if name in there:
                cursor.execute(f'drop view {name}')


def create(using, **kwargs):
    drop(using)
    with connections[using].cursor() as cursor:
        there = set(connections[using].introspection.table_names(cursor))
        if 'master_item' not in there:  # migrated back to nothing
            return
        for name, sql in selects():
            cursor.execute(f'create view {name} as {sql}')
