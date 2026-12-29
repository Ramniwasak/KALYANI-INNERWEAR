"""Makes the first user (the admin) from ADMIN_USER and ADMIN_PASSWORD. Does nothing when a user already exists."""
import os

from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.core.management.base import BaseCommand, CommandError

from accounts.views import clean_name


class Command(BaseCommand):
    help = __doc__

    def handle(self, *args, **options):
        users = get_user_model().objects
        if users.exists():
            self.stdout.write('Users are already there.')
            return
        name, password = clean_name(os.environ.get('ADMIN_USER')), os.environ.get('ADMIN_PASSWORD')
        if not name or not password:
            raise CommandError('No user yet. Set ADMIN_USER and ADMIN_PASSWORD, then run again.')
        try:
            validate_password(password)
        except ValidationError as error:
            raise CommandError('ADMIN_PASSWORD: ' + ' '.join(error.messages))
        users.create_superuser(name, password=password)
        self.stdout.write('Admin is ready.')
