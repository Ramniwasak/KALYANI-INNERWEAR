"""The documents of a vendor, one file each. The files are in a folder beside the database, the columns of `vendors` have their names."""
import base64
import binascii
import re
import secrets
from contextlib import suppress
from pathlib import Path

from django.conf import settings

from accounts.base import Refused

#: Field of a vendor -> what the file is. DOCUMENTS in frontend/src/domain/vendor.ts is the same list
DOCUMENTS = {'gstFile': 'GST certificate', 'msmeFile': 'MSME certificate', 'panFile': 'PAN card', 'photoFile': 'Photo', 'bankFile': 'Bank document'}
BIGGEST = 5 * 1024 * 1024
KINDS = {'.pdf': (b'%PDF-', 'application/pdf'), '.jpg': (b'\xff\xd8\xff', 'image/jpeg'), '.png': (b'\x89PNG\r\n\x1a\n', 'image/png')}


def check(field, given):
    """The bytes and the kind of a file that came from a screen. What is inside decides the kind, not its name."""
    try:
        data = base64.b64decode(str(given), validate=True)
    except (binascii.Error, ValueError):
        data = b''
    kind = next((k for k, (start, _) in KINDS.items() if data.startswith(start)), None)
    if not kind:
        raise Refused(f'{DOCUMENTS[field]} must be a PDF, JPG or PNG file.')
    if len(data) > BIGGEST:
        raise Refused(f'{DOCUMENTS[field]} is too big. It can have 5 MB at most.')
    return data, kind


def path_of(name):
    return settings.VENDOR_FILES / Path(name).name


def keep(code, field, data, kind):
    """Always a new name, so the old file stays until the row is saved."""
    settings.VENDOR_FILES.mkdir(parents=True, exist_ok=True)
    name = f'{re.sub("[^A-Za-z0-9_-]", "_", code)} {DOCUMENTS[field]} {secrets.token_hex(4)}{kind}'
    path_of(name).write_bytes(data)
    return name


def remove(name):
    if name:
        with suppress(OSError):  # such as a file that is open in another program
            path_of(name).unlink()


def read(name):
    try:
        data = path_of(name).read_bytes() if name else b''
    except OSError:
        data = b''
    if not data:
        raise Refused('The file is not on this computer. Attach it again.')
    return {'type': KINDS[Path(name).suffix][1], 'data': base64.b64encode(data).decode()}
