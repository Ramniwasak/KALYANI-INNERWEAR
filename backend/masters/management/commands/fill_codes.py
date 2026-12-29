"""Gives the codes of version 12 to what earlier versions saved: numbers for cups and colours, and from them the item
codes and barcodes of the articles. A barcode that a person typed stays. A backup is made first, if there is work to do.
"""
from pathlib import Path

from django.core.management.base import BaseCommand
from django.db import connection
from django.utils import timezone

from masters.articles import fill, to_fill

from .articles_by_size import order_columns
from .one_database import write_backup


class Command(BaseCommand):
    help = __doc__

    def add_arguments(self, parser):
        parser.add_argument('backups', type=Path)

    def handle(self, *args, backups, **options):
        if not to_fill():
            return
        if connection.vendor == 'mysql':
            backups.mkdir(parents=True, exist_ok=True)
            here = connection.settings_dict['NAME']
            with connection.cursor() as cursor:
                write_backup(cursor, here, backups / f'{here} {timezone.localtime():%Y-%m-%d %H-%M-%S} before codes.sql')
                order_columns(cursor)
        fill()
        self.stdout.write(f'Cups, colours and articles have their new codes. A backup from before is in the folder {backups}')
