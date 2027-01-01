"""Sample data for the test on the emulator: a PO, two receipts, a QC and the main admin `boss`. Never for a real database."""
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'backend'))
os.environ['DJANGO_SETTINGS_MODULE'] = 'server.settings'
if 'kalyani-android-test' not in os.environ.get('DATABASE_URL', ''):
    sys.exit('Only for the test database.')
import django  # noqa: E402

django.setup()
from django.conf import settings  # noqa: E402
from django.contrib.auth import get_user_model  # noqa: E402
from django.test import Client  # noqa: E402

settings.ALLOWED_HOSTS = ['*']
from store.tests import StoreCase  # noqa: E402


class Sample(StoreCase):
    def runTest(self):
        pass


s = Sample()
s.client = Client()
s.setUp()
s.receive('300', '300', '250')
s.check(('300', '0', '0'), ('280', '20', '0'))
s.receive('40')
boss = get_user_model().objects.get(username='boss')
boss.set_password('only-for-tests')
boss.save()
