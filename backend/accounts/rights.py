"""Who may do what. Every page has five rights: view, add, update, delete and admin.

The main admin may do everything. Everybody else may do only what stands in the table user_rights, so a new user and a
new page start with nothing. Somebody with the right "admin" on a page may do everything there, and may give view, add,
update and delete on that page to others. Only the main admin makes such an admin.
"""
from .models import UserRight

#: Page -> main tab, sub tab, sheet. The same as in frontend/src/navigation/modules.ts (a test checks it). A page that
#: is not here can be used only by the main admin.
PAGES = {f'/masters/{key}': ('Masters', sub_tab, name) for sub_tab, sheets in {
    'General': {'item': 'Item (raw material)', 'vendor': 'Vendor', 'itemType': 'Item Type', 'category': 'Category',
                'subCategory': 'Sub Category', 'colour': 'Colour', 'unit': 'Unit',
                'warehouse': 'Warehouse', 'bin': 'Bin', 'table': 'Table', 'cup': 'Cup', 'brand': 'Brand'},
    'Finished goods': {'article': 'Article', 'fgCategory': 'Article category'},
}.items() for key, name in sheets.items()}
PAGES['/po'] = ('Purchase', 'Orders', 'Purchase order')  # its admin is also the one who approves
PAGES['/vendor-price'] = ('Purchase', 'Orders', 'Vendor prices')  # update: say yes or no to a price of a vendor
for key, sub_tab, name in (('gate', 'Receiving', 'Gate entry'), ('mr', 'Receiving', 'Material receipt (MR)'), ('qc', 'Receiving', 'QC check'), ('rejected', 'Receiving', 'QC rejected'),
                           ('stock', 'Stock', 'Stock'), ('ledger', 'Stock', 'Stock ledger'),
                           ('issue', 'Issue', 'Material issue'), ('scan', 'Issue', 'Scan at cutting'), ('return', 'Issue', 'Production return')):
    PAGES[f'/store/{key}'] = ('Store', sub_tab, name)  # admin: approves and undoes. Delete: cancels a document, nothing is deleted

COLUMNS = {'view': 'can_view', 'add': 'can_add', 'update': 'can_update', 'delete': 'can_delete', 'admin': 'is_admin'}
ALL = list(COLUMNS)


def complete(given):
    """In the order of ALL. An admin may do all, and nobody can change what he cannot see."""
    given = set(given)
    if 'admin' in given:
        return ALL
    return [r for r in ALL if r in given or (r == 'view' and given)]


def rights_of(names):
    """User name -> page -> list of rights, for users who are not the main admin."""
    out = {}
    for line in UserRight.objects.filter(user__in=names, page__in=PAGES):
        has = complete(r for r, column in COLUMNS.items() if getattr(line, column))
        if has:
            out.setdefault(line.user, {})[line.page] = has
    return out


def my_rights(user):
    if user.is_superuser:
        return {page: ALL for page in PAGES}
    return rights_of([user.get_username()]).get(user.get_username(), {})
