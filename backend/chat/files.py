"""The files of documents: checking what comes, keeping each file once, and looking for a virus.

They are in the folder data/documents on the laptop, outside the database. `store` and `path_of` are the only places that know
it, so a private storage in the cloud can take their place when the server moves there.
"""
import base64
import binascii
import hashlib
import io
import logging
import os
import re
import shutil
import subprocess
import threading
import zipfile
from datetime import timedelta
from pathlib import Path

from django.conf import settings
from django.db import close_old_connections, transaction
from django.db.models import Sum
from django.utils import timezone

from accounts.base import Refused

from .live import hub
from .models import BLOCKED, READY, REMOVED, SCANNING, Document, Member, Message

log = logging.getLogger(__name__)
BIGGEST = 10 * 1024 * 1024
MOST_A_DAY = 300 * 1024 * 1024  # of one person
FREE = 1024 ** 3  # so much of the disk stays free for the database
TYPES = {
    '.pdf': 'application/pdf', '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp',
    '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '.xls': 'application/vnd.ms-excel',
}
ONE_FILE = threading.Lock()  # a file is not taken away while the same one comes again
ONE_SCAN = threading.Lock()


def kind_of(data):
    """What is inside decides, not the name. Office files with macros are refused, because a macro is a program."""
    if data.startswith(b'%PDF-'):
        return '.pdf'
    if data.startswith(b'\xff\xd8\xff'):
        return '.jpg'
    if data.startswith(b'\x89PNG\r\n\x1a\n'):
        return '.png'
    if data[:4] == b'RIFF' and data[8:12] == b'WEBP':
        return '.webp'
    macro = Refused('This file has macros. Save it without macros (.xlsx or .docx), then send it.')
    if data.startswith(b'PK\x03\x04'):
        try:
            names = zipfile.ZipFile(io.BytesIO(data)).namelist()
        except (zipfile.BadZipFile, ValueError, NotImplementedError):
            names = []
        if any('vbaproject' in n.lower() for n in names):
            raise macro
        if 'xl/workbook.xml' in names:
            return '.xlsx'
        if 'word/document.xml' in names:
            return '.docx'
    if data.startswith(b'\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1') and 'Workbook'.encode('utf-16-le') in data:
        if '_VBA_PROJECT'.encode('utf-16-le') in data:
            raise macro
        return '.xls'
    raise Refused('Only PDF, Excel, Word (.docx), JPG, PNG and WebP files can be sent.')


def check(given):
    try:
        data = base64.b64decode(str(given or ''), validate=True)
    except (binascii.Error, ValueError):
        data = b''
    if not data:
        raise Refused('The file did not arrive. Try again.')
    if len(data) > BIGGEST:
        raise Refused(f'The file is too big. It can have {BIGGEST // 1024 ** 2} MB at most.')
    return data, kind_of(data)


def clean_name(name, kind):
    """A name that every computer can save, with the ending of what is really inside."""
    stem = re.sub(r'[\x00-\x1f\x7f<>:"/\\|?*\u200e\u200f\u202a-\u202e\u2066-\u2069]', ' ', str(name or ''))
    stem = re.sub(r'\.(pdf|jpe?g|png|webp|xlsx?|docx)$', '', stem.strip(), flags=re.I)
    return (' '.join(stem.split()).strip('. ')[:150] or 'Document') + kind


def path_of(name):
    return settings.DOCUMENT_FILES / name[:2] / name


def enough_room(person, size):
    today = Document.objects.filter(by=person, on__gte=timezone.now() - timedelta(days=1)).aggregate(n=Sum('size'))['n'] or 0
    if today + size > MOST_A_DAY:
        raise Refused('You sent very many files today. Send the rest tomorrow.')
    settings.DOCUMENT_FILES.mkdir(parents=True, exist_ok=True)
    if shutil.disk_usage(settings.DOCUMENT_FILES).free < FREE + size:
        raise Refused('The disk of the laptop is nearly full. Tell the admin.')


def store(data):
    """Keeps the file, if it is not there already, and gives its name."""
    name = hashlib.sha256(data).hexdigest()
    path = path_of(name)
    if not (path.exists() and path.stat().st_size == len(data)):
        path.parent.mkdir(parents=True, exist_ok=True)
        part = path.with_suffix('.part')
        part.write_bytes(data)
        part.replace(path)
    return name


def sweep():
    """Takes away what is marked as removed. What does not work, such as a file that is open, is tried again the next day."""
    gone = 0
    for d in Document.objects.filter(status=REMOVED)[:1000]:
        with ONE_FILE:
            if not Document.objects.filter(file=d.file).exclude(pk=d.pk).exclude(status=REMOVED).exists():
                try:
                    path_of(d.file).unlink(missing_ok=True)
                except OSError as error:
                    log.warning('The file of document %s could not be removed: %s', d.pk, error)
                    continue
            d.delete()
            gone += 1
    return gone


# Virus check

def scanner():
    """Microsoft Defender, which comes with Windows."""
    if os.name != 'nt':
        return None
    newest = sorted(Path(os.environ.get('ProgramData', 'C:/ProgramData')).glob('Microsoft/Windows Defender/Platform/*/MpCmdRun.exe'))
    usual = Path(os.environ.get('ProgramFiles', 'C:/Program Files')) / 'Windows Defender/MpCmdRun.exe'
    return newest[-1] if newest else usual if usual.exists() else None


def scan(path):
    """True: clean. False: a virus. None: it could not be checked, such as when another antivirus is in use."""
    program = scanner()
    if not program:
        return None
    try:
        done = subprocess.run([str(program), '-Scan', '-ScanType', '3', '-File', str(path), '-DisableRemediation'], capture_output=True, text=True, errors='replace', timeout=120,
                              creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
    except (OSError, subprocess.SubprocessError) as error:
        log.warning('The virus check did not run: %s', error)
        return None
    if done.returncode == 0:
        return True
    # 2 stands for a virus and also for a check that failed, so the words decide
    return False if done.returncode == 2 and re.search(r'found [1-9]\d* threat|LIST OF DETECTED THREATS', done.stdout, re.I) else None


def scan_one(pk):
    with ONE_SCAN:
        d = Document.objects.filter(pk=pk, status=SCANNING).first()
        if d is None:
            return
        clean = scan(path_of(d.file))
        Document.objects.filter(pk=pk, status=SCANNING).update(status=BLOCKED if clean is False else READY, scanned=clean is not None)
    # Only who is connected is asked about: the others read it when they open the chat
    people = {d.by, *Member.objects.filter(chat__in=Message.objects.filter(document=pk).values('chat')).values_list('person', flat=True)}
    hub.publish(people, {'type': 'document', 'id': pk, 'status': BLOCKED if clean is False else READY, 'scanned': clean is not None})


def scan_soon(pk):
    """In the background, because a check takes some seconds. Without a scanner there is nothing to wait for."""
    if not scanner():
        Document.objects.filter(pk=pk).update(status=READY)
        return READY

    def run():
        try:
            scan_one(pk)
        except Exception:  # it is tried again at the next start
            log.exception('The virus check of document %s failed', pk)
        finally:
            close_old_connections()
    transaction.on_commit(lambda: threading.Thread(target=run, daemon=True).start())
    return SCANNING
