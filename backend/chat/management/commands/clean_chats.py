"""Deletes the chats whose day has come. Start Kalyani does it by itself; a server in the cloud can call this once a day."""
from django.core.management.base import BaseCommand

from chat.cleanup import run


class Command(BaseCommand):
    help = __doc__

    def handle(self, *args, **options):
        self.stdout.write(str(run()))
