"""The details of a vendor beyond the first page: up to 3 coordinators, bank and business, and the owner.

They are columns of the table `vendors`. The screens have the same rules in frontend/src/domain/vendor.ts.
"""
import re
from datetime import date

from accounts.base import Refused, mobile

from .vendor_files import DOCUMENTS

COORDINATORS = ('c1', 'c2', 'c3')  # the first one is compulsory
PERSON = {'Name': 'Name', 'Phone': 'Mobile', 'Email': 'Gmail', 'Role': 'Designation', 'Dob': 'Date of Birth'}
LABELS = {f'{c}{key}': f'Coordinator {c[1]} {name}' for c in COORDINATORS for key, name in PERSON.items()} | {
    'firmType': 'Type of Firm', 'gstNo': 'GST No', 'panNo': 'PAN No', 'msmeNo': 'MSME (Udyam) No', 'pin': 'Pin Code',
    'accountName': 'Account Holder Name', 'bankName': 'Bank Name', 'accountNo': 'Account No', 'ifsc': 'IFSC Code',
    'branch': 'Branch', 'accountType': 'Account Type', 'ownerName': 'Owner Name', 'organisation': 'Organisation',
    'ownerPhone': 'Owner Mobile', 'ownerEmail': 'Owner Gmail', 'ownerDob': 'Owner Date of Birth', 'ownerAddress': 'Owner Address'}
CHOICES = {
    ('vendor', 'firmType'): ['Proprietorship', 'Partnership', 'LLP', 'Private Limited', 'Public Limited', 'Other'],
    ('vendor', 'accountType'): ['Current', 'Savings'],
}
OWNER = ('ownerName', 'organisation', 'ownerPhone', 'ownerEmail', 'ownerDob', 'ownerAddress')
#: Only somebody who may update the vendors gets these. For others they do not leave the server.
PRIVATE = (*DOCUMENTS, 'gstNo', 'panNo', 'msmeNo', 'accountName', 'bankName', 'accountNo', 'ifsc', 'branch', 'accountType',
           *OWNER, *(f'{c}Dob' for c in COORDINATORS))

SIGNS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'


def right_gst(text):
    """The last sign of a GST number is worked out from the others, so a typing mistake shows."""
    if not re.fullmatch(r'[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z][A-Z][0-9A-Z]', text):
        return False
    products = [SIGNS.index(sign) * (1 + i % 2) for i, sign in enumerate(text[:14])]
    return SIGNS[-sum(p // 36 + p % 36 for p in products) % 36] == text[14]


#: Field -> what a right value looks like, and an example for the message.
FORMS = {
    'gstNo': (right_gst, 'is not a right GST number. Check all 15 letters and numbers'),
    'panNo': (re.compile('[A-Z]{5}[0-9]{4}[A-Z]').fullmatch, 'must be like ABCDE1234F'),
    'msmeNo': (re.compile('UDYAM-[A-Z]{2}-[0-9]{2}-[0-9]{7}').fullmatch, 'must be like UDYAM-RJ-01-0001234'),
    'ifsc': (re.compile('[A-Z]{4}0[A-Z0-9]{6}').fullmatch, 'must have 11 letters and numbers, and the 5th is a zero, like ABCD0123456'),
    'accountNo': (re.compile('[0-9]{8,18}').fullmatch, 'must have 8 to 18 digits'),
    'pin': (re.compile('[1-9][0-9]{5}').fullmatch, 'must have 6 digits'),
}


def check(name, label, text):
    """One typed value of these pages, in the way it is kept."""
    if name in FORMS:
        right, words = FORMS[name]
        text = re.sub(r'\s', '', text).upper()
        if not right(text):
            raise Refused(f'{label} {words}')
    if name.endswith('Phone'):
        text = mobile(text)
        if not text:
            raise Refused(f'{label} must be a mobile number with 10 digits, such as 9876543210')
    return text


def birthday(label, text):
    try:
        day = date.fromisoformat(text)
    except ValueError:
        raise Refused(f'{label} is not a date')
    if not 1900 <= day.year or day >= date.today():
        raise Refused(f'{label} cannot be right. Check the year')
    return day


def new_people(row, before):
    """Columns with the password of somebody whose mobile number changed: a new person must not have the old login."""
    return [name + 'Password' for name in (*COORDINATORS, 'owner') if getattr(row, name + 'Password') and getattr(row, name + 'Phone') != before[name + 'Phone']]


def settle(row, copied=False):
    """The rules between the fields. Gives the names of fields that it filled by itself."""
    def want(names):
        for name in names:
            if not getattr(row, name):
                raise Refused(f'{LABELS[name]} is blank')

    if not copied:
        want(['c1Name', 'c1Phone', 'c1Role'])
    for c in COORDINATORS[1:]:
        if any(getattr(row, c + key) for key in PERSON):
            want([c + 'Name', c + 'Phone'])
    if any(getattr(row, name) for name in OWNER):
        want(['ownerName'])
    if row.accountNo or row.ifsc:
        want(['accountName', 'accountNo', 'ifsc'])
    if row.gstNo:
        pan = row.gstNo[2:12]  # every GST number has the PAN inside
        if row.panNo and row.panNo != pan:
            raise Refused(f'PAN No and GST No do not fit. The GST number has the PAN {pan}')
        if not row.panNo:
            row.panNo = pan
            return ['panNo']
    return []
