"""A backup of everything, each day by itself: the database as SQL, and the files of documents and vendors.

It is in data/backup/daily, or also in a second folder that somebody names in data/backup/second-folder.txt, such as one on a USB
disk or in Google Drive. Only a second place helps when the laptop itself is lost. `restore` puts one back (see laptop/start.py).
"""
import json
import logging
import os
import re
import shutil
import tempfile
import threading
import time
import zipfile
from datetime import datetime, timedelta
from pathlib import Path

from django.conf import settings
from django.db import close_old_connections, connection
from django.utils import timezone

log = logging.getLogger(__name__)
SOON, AGAIN = 3 * 60, 60 * 60  # seconds after the start, and between two looks whether it is time
EVERY = timedelta(hours=20)
DAYS, MONTHS = 14, 12  # the newest ones of so many days, and the first one of so many months
NAME = re.compile(r'Kalyani (\d{4}-\d\d-\d\d \d\d-\d\d-\d\d)\.zip')
FREE = 1024 ** 3  # so much of the disk stays free for the database
last = {}  # of the newest run, for the speed report


def home():
    return settings.MAIL_FILE.parent / 'backup'


def folders():
    """Where backups go: always the laptop, and the second folder when one is named."""
    out = [home() / 'daily']
    try:
        second = (home() / 'second-folder.txt').read_text(encoding='utf-8-sig').strip().strip('"')
    except OSError:
        second = ''
    if second:
        out.append(Path(second) / 'Kalyani backup')
    return out


def day_of(file):
    found = NAME.fullmatch(file.name)
    return datetime.strptime(found[1], '%Y-%m-%d %H-%M-%S') if found else None


def backups(folder):
    """The newest first."""
    return sorted((f for f in folder.glob('Kalyani *.zip') if day_of(f)), key=day_of, reverse=True) if folder.exists() else []


def files():
    """Name in the backup -> folder with files that never change, because a changed file gets a new name."""
    return {'documents': settings.DOCUMENT_FILES, 'vendor-files': settings.VENDOR_FILES}


def write(file):
    """The database at one moment, while people go on working."""
    from masters.management.commands.one_database import write_backup
    with tempfile.TemporaryDirectory(dir=file.parent) as folder:
        sql = Path(folder) / 'database.sql'
        connection.ensure_connection()
        with connection.cursor() as cursor:
            cursor.execute('set session transaction isolation level repeatable read')
            cursor.execute('start transaction with consistent snapshot')
            try:
                write_backup(cursor, connection.settings_dict['NAME'], sql)
            finally:
                cursor.execute('commit')
                connection.close()  # the next one has the usual settings again
        part = Path(folder) / 'part.zip'
        with zipfile.ZipFile(part, 'w', zipfile.ZIP_DEFLATED) as out:
            out.write(sql, 'database.sql')
            if settings.CHAT_SETTINGS.exists():
                out.write(settings.CHAT_SETTINGS, 'chat.json')
            out.writestr('about.json', json.dumps({'version': settings.APP_VERSION, 'made': timezone.localtime().isoformat()}))
        with zipfile.ZipFile(part) as made:
            if made.testzip() or not made.read('database.sql').endswith(b'-- End of the backup\n'):
                raise OSError('the backup is not complete')
        os.replace(part, file)


def copy_new(source, to):
    """Only files that are not there yet, so this takes long only once."""
    count = 0
    for file in source.rglob('*') if source.exists() else ():
        there = to / file.relative_to(source)
        if not file.is_file() or file.suffix == '.part' or there.exists() and there.stat().st_size == file.stat().st_size:
            continue
        there.parent.mkdir(parents=True, exist_ok=True)
        part = there.with_name(there.name + '.part')
        shutil.copyfile(file, part)
        os.replace(part, there)
        count += 1
    return count


def old(found):
    """Of backups with the newest first, those that are not needed any more."""
    keep, days, months = set(), [], []
    for f in found:
        day = day_of(f).date()
        if day not in days:
            days.append(day)
            if len(days) <= DAYS:
                keep.add(f)
    for f in reversed(found):  # the first one of a month
        month = f'{day_of(f):%Y-%m}'
        if month not in months:
            months.append(month)
            keep.add(f)
    first = sorted(months)[-MONTHS:][0] if months else ''
    return [f for f in found if f not in keep or f'{day_of(f):%Y-%m}' < first and day_of(f).date() not in days[:DAYS]]


def run():
    started, problems, made = time.monotonic(), [], None
    for folder in folders():
        try:
            folder.mkdir(parents=True, exist_ok=True)
            size = made.stat().st_size if made else max((f.stat().st_size for f in backups(folder)[:1]), default=0)
            if shutil.disk_usage(folder).free < FREE + 3 * size:
                raise OSError('the disk is nearly full')
            if made is None:
                made = folder / f'Kalyani {timezone.localtime():%Y-%m-%d %H-%M-%S}.zip'
                write(made)
            else:
                part = folder / 'part'
                shutil.copyfile(made, part)
                os.replace(part, folder / made.name)
            for name, source in files().items():
                copy_new(source, folder / name)
            for f in old(backups(folder)):
                f.unlink()
        except Exception as error:  # the other folder is still tried
            log.exception('The backup into %s failed', folder)
            problems.append(f'{folder}: {error}')
            if made is not None and not made.exists():
                made = None
    last.clear()
    last.update({'on': timezone.now().isoformat(), 'ms': round((time.monotonic() - started) * 1000), 'problems': problems})
    if problems:
        print('\nThe backup did not work: ' + '; '.join(problems))
    return not problems


def needed():
    """Any of the folders has no backup of the last 20 hours."""
    now = datetime.now()
    for folder in folders():
        found = backups(folder)
        if not found or not timedelta(0) <= now - day_of(found[0]) < EVERY:
            return True
    return False


def forever():
    time.sleep(SOON)
    while True:
        try:
            if needed():
                run()
        except Exception:
            log.exception('The backup failed')
        close_old_connections()
        time.sleep(AGAIN)


def begin():
    """Only with MySQL. A cloud database has backups of its own."""
    if connection.vendor == 'mysql':
        threading.Thread(target=forever, daemon=True).start()


def statements(text):
    """The statements of our own backup file. A semicolon at the end of a line ends one, unless it stands inside a text."""
    start, inside, i = 0, False, 0
    for m in re.finditer(r"\\.|'|;\n", text, re.S):
        if m[0] == "'":
            inside = not inside
        elif m[0] == ';\n' and not inside:
            yield text[start:m.start()].strip()
            start = m.end()


def restore(file):
    """Puts a backup back. What is there now goes into a backup first, and the tables are changed only when the file is complete."""
    with zipfile.ZipFile(file) as z:
        text = z.read('database.sql').decode()
        days = z.read('chat.json') if 'chat.json' in z.namelist() else None
    if not text.endswith('-- End of the backup\n'):
        raise OSError('this backup is not complete')
    ours = re.findall(r'^CREATE TABLE `(\w+)`', text, re.M)
    if 'users' not in ours:
        raise OSError('this is not a backup of the Kalyani software')
    before = home() / 'before-restore' / f'Kalyani {timezone.localtime():%Y-%m-%d %H-%M-%S}.zip'
    before.parent.mkdir(parents=True, exist_ok=True)
    write(before)
    with connection.cursor() as cursor:
        cursor.execute('set foreign_key_checks = 0')
        try:
            for table in ours:
                cursor.execute(f'drop table if exists `{table}`')
            for statement in statements(text):
                cursor.execute(statement)
        finally:
            cursor.execute('set foreign_key_checks = 1')
    connection.commit()
    for name, to in files().items():
        copy_new(Path(file).parent / name, to)
    if days:
        settings.CHAT_SETTINGS.write_bytes(days)
    return before
