"""A backup now: `manage.py backup`. Put one back: `manage.py backup FILE`, with the software stopped. See server/backup.py."""
from django.core.management.base import BaseCommand, CommandError

from server import backup


class Command(BaseCommand):
    help = __doc__

    def add_arguments(self, parser):
        parser.add_argument('file', nargs='?')

    def handle(self, file, **options):
        if file:
            print(f'Done. The data from before is in {backup.restore(file)}')
        elif backup.run():
            print('Done:', *backup.backups(backup.home() / 'daily')[:1])
        else:
            raise CommandError('The backup did not work')
