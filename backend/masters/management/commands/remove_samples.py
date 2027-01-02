"""Takes the made-up rows of the first versions (sample_rows.json) out of the database, after a backup.

A row that somebody changed stays, and so does a sample row that a kept row uses. Other rows never match, because the
software gives them other codes. When nothing is left to take away, this does nothing.
"""
import json
from pathlib import Path

from django.contrib.auth.hashers import check_password
from django.core.management.base import BaseCommand
from django.db import connection, models, transaction
from django.utils import timezone

from masters.models import MASTERS
from masters.views import to_json

from .one_database import write_backup

SAMPLES = Path(__file__).resolve().parents[2] / 'sample_rows.json'


def find():
    """Master -> codes to take away, and master -> names of sample rows that stay."""
    samples = json.loads(SAMPLES.read_text(encoding='utf-8'))
    away, stay, used = {}, {}, {}
    for master, model in reversed(MASTERS.items()):  # rows that point to others come first
        made_up = {r['id']: r for r in samples.get(master, [])}  # the article masters never had samples
        rows = list(model.objects.all())
        links = [f for f in model._meta.local_fields if isinstance(f, models.ForeignKey)]
        away[master] = []
        for row, now in zip(rows, to_json(rows, model)):
            was = made_up.get(row.code)
            # A field that is not in the sample was blank then
            start = {'active': 'Active'} | (was or {}) | {'password': ''}
            same = was and all(now[k] == start.get(k, '') for k in now if k not in ('savedBy', 'savedOn', 'logins', 'measures', 'converts'))  # the last two are filled by the software
            if same and master == 'vendor':
                same = check_password(was['password'], row.password)
            if same and row.name.lower() not in used.get(model, ()):
                away[master].append(row.code)
                continue
            if was:
                stay.setdefault(master, []).append(row.name)
            for f in links:
                if value := getattr(row, f.attname):
                    used.setdefault(f.related_model, set()).add(value.lower())
    return away, stay


class Command(BaseCommand):
    help = __doc__

    def add_arguments(self, parser):
        parser.add_argument('backups', type=Path)

    def handle(self, *args, backups, **options):
        away, stay = find()
        count = sum(map(len, away.values()))
        if not count:
            return
        backups.mkdir(parents=True, exist_ok=True)
        here = connection.settings_dict['NAME']
        with connection.cursor() as cursor:
            write_backup(cursor, here, backups / f'{here} {timezone.localtime():%Y-%m-%d %H-%M-%S} with sample rows.sql')
        with transaction.atomic():
            for master, codes in away.items():
                MASTERS[master].objects.filter(code__in=codes).delete()
        self.stdout.write(f'Sample rows removed: {count}. A backup from before is in the folder {backups}')
        if stay:
            self.stdout.write('These sample rows stay, because you changed them or your own rows use them:')
            for master, names in stay.items():
                self.stdout.write(f'  {master}: {", ".join(names)}')
