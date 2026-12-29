"""Runs the software on this computer only, for testing. Started by "Start Kalyani.bat".

The data is in the MySQL of this computer, in its own database. The MySQL root password is asked once, to make
the database and a MySQL user that can open only that database, and is not kept. That user's random password is
in the file mysql.json in the folder data.
"""
import getpass
import json
import os
import secrets
import sys
import threading
import traceback
import urllib.request
import webbrowser
from pathlib import Path

APP = Path(__file__).resolve().parent
DATA = Path(os.environ['KALYANI_DATA'])
URL = 'http://127.0.0.1:8770'
WEB_PAGE = 'https://ramniwasak.github.io/KALYANI-INNERWEAR/'
WEB_ORIGIN = 'https://ramniwasak.github.io'  # only this web address may use the software on this computer
VERSION = (APP / 'version.txt').read_text().strip()
DATABASE, DB_USER = 'kalyani', 'kalyani_app'
OLD_DATABASE = 'kalyani_test'  # of versions 1 to 4. It is only read, once, and never changed
MYSQL = {'host': '127.0.0.1', 'port': 3306, 'connect_timeout': 10}


NO_ANSWER = 'MySQL does not answer on this computer (port 3306).\nIs MySQL installed and running? Then double-click Start Kalyani again.'


class Stop(Exception):
    """A problem that the person can understand from its text."""


def running():
    """The version that runs now, or None."""
    try:
        return json.loads(urllib.request.urlopen(URL + '/health', timeout=2).read()).get('version', 'old')
    except (OSError, ValueError):
        return None


def database_login():
    """The password of our own MySQL user. The first time, makes the database and that user."""
    import pymysql
    saved = DATA / 'mysql.json'
    if saved.exists():
        password = json.loads(saved.read_text())['password']
        try:
            pymysql.connect(**MYSQL, user=DB_USER, password=password, database=DATABASE).close()
            return password
        except pymysql.OperationalError as error:
            if error.args[0] not in (1044, 1045, 1049):  # not a refusal: MySQL is off or not reachable
                raise Stop(NO_ANSWER) from error
        print(f'\nThis version needs the database "{DATABASE}". To make it, it must connect to MySQL once more.')
    print('\nType the MySQL root password that you chose when you installed MySQL.')
    print('Nothing shows while you type. It is used only now and is not saved.\n')
    while True:
        try:
            root = pymysql.connect(**MYSQL, user='root', password=getpass.getpass('MySQL root password: '))
            break
        except pymysql.OperationalError as error:
            if error.args[0] != 1045:
                raise Stop(NO_ANSWER) from error
            print('MySQL says this password is wrong. Try again.')
    password = secrets.token_hex(24) + '-Aa1'  # all kinds of letters, in case MySQL checks passwords
    with root, root.cursor() as sql:
        sql.execute("select count(*), sum(table_name = 'users') from information_schema.tables where table_schema = %s", (DATABASE,))
        tables, ours = sql.fetchone()
        if tables and not ours:
            raise Stop(f'MySQL already has another database named {DATABASE}. Nothing was changed. Tell Claude about it.')
        sql.execute(f'create database if not exists {DATABASE} character set utf8mb4')
        for host in ('localhost', '127.0.0.1'):
            sql.execute(f"create user if not exists '{DB_USER}'@'{host}' identified by %s", (password,))
            sql.execute(f"alter user '{DB_USER}'@'{host}' identified by %s", (password,))
            sql.execute(f"grant all on {DATABASE}.* to '{DB_USER}'@'{host}'")
            if sql.execute('show databases like %s', (OLD_DATABASE,)):
                sql.execute(f"grant select on {OLD_DATABASE}.* to '{DB_USER}'@'{host}'")
    saved.write_text(json.dumps({'password': password}))
    return password


def prepare():
    DATA.mkdir(exist_ok=True)
    key = DATA / 'secret-key.txt'
    if not key.exists():
        key.write_text(secrets.token_urlsafe(50))
    import pymysql
    password = database_login()
    print(f'Connected to MySQL, database {DATABASE}.')
    pymysql.version_info = (2, 2, 1, 'final', 0)  # Django asks for this version of mysqlclient; PyMySQL stands in for it
    pymysql.install_as_MySQLdb()
    os.environ.update(
        LAPTOP='1', APP_VERSION=VERSION, WEB_ORIGIN=WEB_ORIGIN, SECRET_KEY=key.read_text(), DJANGO_SETTINGS_MODULE='server.settings',
        DATABASE_URL=f"mysql://{DB_USER}:{password}@{MYSQL['host']}:{MYSQL['port']}/{DATABASE}")
    os.environ.pop('DEBUG', None)
    sys.path.insert(0, str(APP / 'backend'))
    import django
    django.setup()
    from django.core.management import call_command
    call_command('make_tables')
    call_command('carry_over', OLD_DATABASE)


def first_user():
    from django.contrib.auth import get_user_model
    from django.core.management import CommandError, call_command
    while not get_user_model().objects.exists():
        print('\nFirst time: make your admin login. It is for this software, not for MySQL.\n')
        name = input('User name: ')
        print('Password: 8 letters or more, not only numbers. Nothing shows while you type.')
        password = getpass.getpass('Password: ')
        if getpass.getpass('Same password again: ') != password:
            print('\nThe two passwords are not the same. Try again.')
            continue
        os.environ.update(ADMIN_USER=name, ADMIN_PASSWORD=password)
        try:
            call_command('setup_admin')
        except CommandError as error:
            print(f'\n{error}')
        finally:
            del os.environ['ADMIN_USER'], os.environ['ADMIN_PASSWORD']


def main():
    now = running()
    if now and now != VERSION:
        raise Stop('An older Kalyani window is still open. Close that window, then double-click Start Kalyani again.')
    if now:
        webbrowser.open(URL)
        return
    prepare()
    first_user()
    from waitress import serve
    from server.wsgi import application
    print(f'\nKalyani is running: {URL}\nFrom the web, on this laptop: {WEB_PAGE}\nKeep this window open. Close it to stop the software.')
    threading.Timer(1.5, webbrowser.open, [URL]).start()
    serve(application, host='127.0.0.1', port=8770)


try:
    main()
except KeyboardInterrupt:
    pass
except Exception as error:
    DATA.mkdir(exist_ok=True)
    (DATA / 'error.txt').write_text(traceback.format_exc(), encoding='utf-8')
    print(f'\n{error}')
    sys.exit(1)
