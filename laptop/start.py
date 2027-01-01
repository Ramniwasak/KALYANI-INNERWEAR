"""Runs the software on this computer only, for testing. Started by "Start Kalyani.bat".

The data is in the MySQL of this computer, in its own database. The MySQL root password is asked once, to make
the database and a MySQL user that can open only that database, and is not kept. That user's random password is
in the file mysql.json in the folder data.
"""
import getpass
import hashlib
import io
import json
import os
import secrets
import shutil
import subprocess
import sys
import threading
import traceback
import urllib.request
import webbrowser
import zipfile
from pathlib import Path

APP = Path(__file__).resolve().parent
DATA = Path(os.environ['KALYANI_DATA'])
URL = 'http://127.0.0.1:8770'
WEB_PAGE = 'https://ramniwasak.github.io/KALYANI-INNERWEAR/'
UPDATES = WEB_PAGE + 'laptop/update/'
WEB_ORIGIN = 'https://ramniwasak.github.io'  # only this web address may use the software on this computer
VERSION = (APP / 'version.txt').read_text().strip()
DATABASE, DB_USER = 'kalyani_test', 'kalyani_app'
SECOND_DATABASE = 'kalyani'  # of version 5 only. Its rows are brought over, then it is taken away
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


def newest():
    """The folder of the newest version. It looks for a newer one on our web page, and gets it only after a yes."""
    def number(folder):
        return int((folder / 'version.txt').read_text())

    def fits(folder):
        """Libraries come only with the zip file, so an update that needs others must wait for it."""
        return (folder / 'needs.txt').read_text() == (APP / 'needs.txt').read_text()

    best = max([APP, *(f for f in APP.parent.glob('update-*') if f.name[7:].isdigit() and fits(f))], key=number)
    try:
        with urllib.request.urlopen(UPDATES + 'newest.json', timeout=8) as page:
            news = json.loads(page.read())
        version = int(news['version'])
        if version <= number(best):
            return best
        answer = input(f'A new version {version} is ready on {WEB_PAGE}\nGet it now? Type y for yes, or only press Enter for later: ')
        if answer.strip().lower() not in ('y', 'yes'):
            return best
        print(f'Getting the new version {version}...')
        with urllib.request.urlopen(f'{UPDATES}update-{version}.zip', timeout=30) as page:
            packed = page.read()
        if hashlib.sha256(packed).hexdigest() != news['sha256']:
            raise ValueError('the file is not complete')
        folder, part = APP.parent / f'update-{version}', APP.parent / f'part-{version}'
        shutil.rmtree(part, ignore_errors=True)
        zipfile.ZipFile(io.BytesIO(packed)).extractall(part)
        if not fits(part):
            print('The new version needs a new zip file. Ask Claude for it. The version you have starts now.')
            return best
        shutil.rmtree(folder, ignore_errors=True)
        part.rename(folder)
        return folder
    except Exception as error:  # an update must never keep the software from starting
        print(f'Could not look for a new version ({error}). The version you have starts now.')
        return best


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
        print(f'\nThe software may not open the database {DATABASE} yet, so it must connect to MySQL once more.')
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
        sql.execute("select count(*), sum(table_name in ('users', 'auth_user')) from information_schema.tables where table_schema = %s", (DATABASE,))
        tables, ours = sql.fetchone()
        if tables and not ours:
            raise Stop(f'MySQL already has another database named {DATABASE}. Nothing was changed. Tell Claude about it.')
        sql.execute(f'create database if not exists {DATABASE} character set utf8mb4')
        for host in ('localhost', '127.0.0.1'):
            sql.execute(f"create user if not exists '{DB_USER}'@'{host}' identified by %s", (password,))
            sql.execute(f"alter user '{DB_USER}'@'{host}' identified by %s", (password,))
            sql.execute(f"grant all on {DATABASE}.* to '{DB_USER}'@'{host}'")
            if sql.execute('show databases like %s', (SECOND_DATABASE,)):
                sql.execute(f"grant all on {SECOND_DATABASE}.* to '{DB_USER}'@'{host}'")
    saved.write_text(json.dumps({'password': password}))
    return password


def prepare():
    DATA.mkdir(exist_ok=True)
    key = DATA / 'secret-key.txt'
    if not key.exists():
        key.write_text(secrets.token_urlsafe(50))
    password = database_login()
    print(f'Connected to MySQL, database {DATABASE}.')
    os.environ.update(
        LAPTOP='1', APP_VERSION=VERSION, WEB_ORIGIN=WEB_ORIGIN, SECRET_KEY=key.read_text(), DJANGO_SETTINGS_MODULE='server.settings',
        DATABASE_URL=f"mysql://{DB_USER}:{password}@{MYSQL['host']}:{MYSQL['port']}/{DATABASE}")
    os.environ.pop('DEBUG', None)
    sys.path.insert(0, str(APP / 'backend'))
    import django
    django.setup()


def update_tables():
    from django.core.management import call_command
    call_command('articles_by_size', DATA / 'backup')
    call_command('item_levels', DATA / 'backup')
    call_command('one_database', SECOND_DATABASE, DATA / 'backup')
    call_command('remove_samples', DATA / 'backup')
    call_command('fill_codes', DATA / 'backup')


RESTORE = '''@echo off
title Put back a backup of Kalyani
set "KALYANI_DATA={data}"
set "KALYANI_VERSION_CHOSEN=1"
"{python}" -E -s "{start}" restore
pause
'''


def restore():
    """Puts back one of the daily backups (backend/server/backup.py). Started by "Put back a backup.bat" in data/backup."""
    if running():
        raise Stop('The software is still open. First close the black window of Start Kalyani, then try again.')
    prepare()
    from server import backup
    found = [f for folder in backup.folders() for f in backup.backups(folder)]
    if not found:
        raise Stop('There is no backup yet.')
    print('\nThese backups are there, the newest first:\n')
    for n, file in enumerate(found, 1):
        print(f'{n:3}  {file.stem[8:]}   {file.parent}')
    typed = input('\nType the number of the backup to put back, or only press Enter to stop: ').strip()
    if not typed.isdigit() or not 1 <= int(typed) <= len(found):
        raise Stop('Nothing was changed.')
    file = found[int(typed) - 1]
    print(f'\nAll data goes back to {file.stem[8:]}. What was typed after that is then only in a backup that is made now.')
    if input('Type YES to do it: ').strip() != 'YES':
        raise Stop('Nothing was changed.')
    kept = backup.restore(file)
    update_tables()
    print(f'\nDone. The data from before is in {kept}\nNow double-click Start Kalyani.')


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
    if sys.argv[1:] == ['restore']:
        return restore()
    if 'KALYANI_VERSION_CHOSEN' not in os.environ:
        folder = newest()
        if folder != APP:
            sys.exit(subprocess.call([sys.executable, '-E', '-s', str(folder / 'start.py')], env=os.environ | {'KALYANI_VERSION_CHOSEN': '1'}))
    now = running()
    if now and now != VERSION:
        raise Stop('An older Kalyani window is still open. Close that window, then double-click Start Kalyani again.')
    if now:
        webbrowser.open(URL)
        return
    prepare()
    update_tables()
    first_user()
    from server.wsgi import application
    print(f'\nKalyani is running: {URL}\nFrom the web, on this laptop: {WEB_PAGE}\nKeep this window open. Close it to stop the software.')
    from accounts.outside import tunnel
    from chat.live import serve
    from server.run import OPTIONS, begin
    begin()
    (DATA / 'backup').mkdir(exist_ok=True)
    (DATA / 'backup' / 'Put back a backup.bat').write_text(RESTORE.format(data=DATA, python=sys.executable, start=APP / 'start.py'), encoding='mbcs' if os.name == 'nt' else 'utf-8')
    link = tunnel.resume()
    if link:
        print(f'For others, in a moment: https://{link}')
    threading.Timer(1.5, webbrowser.open, [URL]).start()
    # The link for other devices (accounts/outside.py) comes from this computer too. It says that it was https outside, and
    # from which address, so that wrong passwords can be counted for each place
    serve(application, host='127.0.0.1', port=8770, trusted_proxy='127.0.0.1', **OPTIONS).run()


try:
    main()
except KeyboardInterrupt:
    pass
except Exception as error:
    DATA.mkdir(exist_ok=True)
    (DATA / 'error.txt').write_text(traceback.format_exc(), encoding='utf-8')
    print(f'\n{error}')
    sys.exit(1)
