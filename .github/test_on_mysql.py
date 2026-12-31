"""Runs the tests of backend/ on MySQL, with the same MySQL library as on the laptop (see prepare in laptop/start.py).

Set DATABASE_URL to a MySQL user that may make databases. The tests use databases of their own (test_...) and remove them.
"""
import os
import sys
from pathlib import Path

import pymysql

pymysql.version_info = (2, 2, 1, 'final', 0)  # as in laptop/start.py
pymysql.install_as_MySQLdb()
backend = Path(__file__).resolve().parent.parent / 'backend'
os.chdir(backend)
sys.path.insert(0, str(backend))
os.environ['DJANGO_SETTINGS_MODULE'] = 'server.settings'
if not os.environ.get('DATABASE_URL', '').startswith('mysql://'):
    sys.exit('Set DATABASE_URL to a MySQL address.')

from django.core.management import execute_from_command_line  # noqa: E402

execute_from_command_line(['manage.py', 'test', *sys.argv[1:]])
