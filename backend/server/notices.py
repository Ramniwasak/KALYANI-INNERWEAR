"""Short notices: what somebody else did that this person waits for. They are shown at the bottom of the screen for some seconds
and are in no table. Everything they tell stands in the lists and the history too."""
from django.db import transaction

from . import jobs

#: Step of the store -> what the purchaser of the PO reads
STORE = {('gate', 'save'): 'material is at the gate', ('mr', 'save'): 'material was received', ('qc', 'approve'): 'QC is approved', ('rejected', 'approve'): 'the rejected material is settled'}
#: Step of a vendor, or of the office -> the words
VENDOR = {'accept': 'accepted it', 'reject': 'rejected it', 'process': 'started the work', 'done': 'finished the work', 'dispatch': 'sent material'}
OFFICE = {'approve': 'is approved', 'destroy': 'was destroyed', 'takeBack': 'was taken back'}


def later(kind, by, *given):
    """Called inside the save. It goes out after it, and nobody waits for it."""
    transaction.on_commit(lambda: jobs.later('notice', kind, by, *given))


def may(page, right):
    """Names of the users with this right, and the main admins."""
    from accounts.models import User, UserRight
    from accounts.rights import COLUMNS
    column = COLUMNS[right]
    names = UserRight.objects.filter(page=page, **{column: True}).values_list('user', flat=True)
    active = User.objects.filter(is_active=True)
    return set(active.filter(username__in=list(names)).values_list('username', flat=True)) | set(active.filter(is_superuser=True).values_list('username', flat=True))


def send(kind, by, *given):
    from accounts.vendors import people
    from chat.live import hub
    from masters.models import Vendor
    from purchase.models import APPROVED, SENT, PurchaseOrder

    def office(names, text):
        hub.notice({f'u:{n}' for n in names if n and n != by}, text)

    def vendor(name, text):
        found = Vendor.objects.filter(name=name).first()
        if found:
            hub.notice({f'v:{found.code}:{key}' for key in people(found)}, text)

    if kind == 'prices sent':
        name, count = given
        return office(may('/vendor-price', 'update'), f'{name} sent {count} new price{"s" if count != 1 else ""}')
    if kind == 'prices answered':
        name, step = given
        return vendor(name, 'Kalyani accepted your new prices' if step == 'accept' else 'Kalyani did not accept some prices. Look at Your prices')
    code, step = given[0], given[-1]
    order = PurchaseOrder.objects.filter(code=code).first()
    if order is None:
        return
    buyers = {order.made_by, order.approved_by} & may('/po', 'view')
    if kind == 'new':
        office(may('/po', 'admin'), f'PO {code} of {by} needs approval')
    elif kind == 'office':
        office(buyers, f'PO {code} {OFFICE[step]}')
        if step == 'approve' and order.status in (APPROVED, SENT):
            vendor(order.vendor_id, f'New order {code} from Kalyani')
    elif kind == 'vendor':
        office(buyers, f'PO {code}: {order.vendor_id} {VENDOR[step]}')
    elif kind == 'store':
        office(buyers, f'PO {code}: {STORE[tuple(given[1])]}')
