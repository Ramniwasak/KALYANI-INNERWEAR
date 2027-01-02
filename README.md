# Kalyani Production

Production software for Kalyani. A web app for phones and computers.

**Working now:** login, and after it the Masters, the Purchase order (PO), the Store (gate entry to production), and chat with documents. Nobody can open the software without a user name and password. The main admin adds people, gives new passwords, turns logins off and gives rights in the tab Manage users. The other tabs are ready in the code but not shown for now: see `SHOWN` in `frontend/src/navigation/modules.ts`.

**Live page:** https://ramniwasak.github.io/KALYANI-INNERWEAR/ . GitHub Pages only gives the screens. The login is checked by the server on the laptop (see below), so for now the page works only on that laptop, while the server runs there.

GitHub Pages shows the files in the top folder: `index.html`, `assets/`, the icons, `manifest.webmanifest`, `sw.js`, `privacy.html` (Google asks for it) and `.nojekyll`. `npm run build` in `frontend/` writes them. Do not move or delete them, or the live page stops.

This repository is public. Never put real business data, passwords, keys or a database address in it.

| Folder | What is in it |
| --- | --- |
| `frontend/` | Screens: React, TypeScript, Vite, Material UI. More in [its README](frontend/README.md) |
| `backend/` | Server: Django REST, PostgreSQL. It also hands out the built screens |
| `sql/tables.sql` | The 37 MySQL tables as SQL, only for reading. Make it again when a table changes |
| `android/` | The Android app, in its own section. More in [its README](android/README.md) |
| `laptop/` | Makes a folder that runs on one Windows computer for testing, with nothing to install |
| `Dockerfile`, `render.yaml` | For the cloud server |
| `docker-compose.yml`, `.env.example` | The same on one computer with Docker, see [Docker Compose](#docker-compose) |

## Run on your own computer

Needs Python 3.12 or newer and Node 22 or newer.

    cd frontend && npm install && npm run build:server
    cd ../backend && pip install -r requirements.txt
    export DEBUG=1 ADMIN_USER=me ADMIN_PASSWORD='eight letters or more'
    python manage.py make_tables && python manage.py setup_admin
    python manage.py runserver

Open http://127.0.0.1:8000. Without `DATABASE_URL` the data is in a small SQLite file. While changing screens, run `npm run dev` in `frontend/` too and open the address it prints.

Checks: `python manage.py test` in `backend/`, and `npm test` in `frontend/`.

GitHub runs these checks for every pull request and after every merge (`.github/workflows/test.yml`), the server also on MySQL as on the laptop. It fails too when the built page or `laptop/update/` was not made again after a change, or when `laptop/version.txt` was not raised (`.github/check_update.py`). It only checks: it does not merge or publish anything, and Start Kalyani still asks before an update. The branch in that file is the default branch; change it there if the default branch gets another name.

## Test on a Windows laptop

`sh laptop/build.sh OUT` makes `Start Kalyani.bat` and `kalyani-app.zip` in the folder OUT. Copy both to the laptop and double-click the first. It carries its own Python. The data goes to the MySQL on that laptop, in a new database `kalyani_test`. The first start asks for the MySQL root password once, makes the database and a MySQL user for it, and does not keep the root password. The passwords it needs later stay in the folder `data` beside the start file, never in this repository. Only that laptop can open the software, at http://127.0.0.1:8770 or on the live page. The server answers no other web address (`WEB_ORIGIN`, `backend/accounts/web.py`).

For testing with other people, the main admin can press Manage users > Open for others (`backend/accounts/outside.py`). It gives the fixed https domain of a free ngrok account, which opens this server only, never MySQL. ngrok's Python library is downloaded once and checked by its SHA-256. The token is typed once in the software and stays in `data/link/ngrok.json`. The link stays on until the admin turns it off, so after an update the same link opens again.

After a change, raise `laptop/version.txt`, build again and commit. The build also writes `laptop/update/`, which the live page serves: from version 6 on, Start Kalyani looks there first and offers a newer version. It gets it only when the person types y. So whoever can push to this repository decides what runs on the laptops. A change of Python or `laptop/requirements.txt` still needs the two files copied by hand.

The database has 37 tables and nothing else: the 11 of the [Store](#store), the 7 of [Chat and documents](#chat-and-documents), and `items`, `vendors`, `item_types`, `categories`, `sub_categories`, `colours`, `units`, `warehouses`, `bins`, `tables`, `cups`, `brands`, `articles`, `article_categories`, `users`, `user_rights`, `purchase_orders`, `purchase_order_items` and `vendor_prices`. One line of `articles` is one size, with its barcode, MRP, WSP and box MRP. All sizes of one article in one colour, cup and type have the same `item_code` and the same other details; `backend/masters/articles.py` keeps that true. A barcode left blank is made by the software: article code, cup code, colour code and size, such as 10010200432. The cup and colour codes are the `code` of `cups` and `colours`. How it looks is at the top of `articles.py`. Its `type` is Finished Good or Production. They show names in place of codes, and who saved a row last and when. The first start of version 6 writes a backup into `data/backup`, brings over the rows of versions 1 to 5 and takes their tables away (`one_database.py`). Version 8 also removes the made-up rows of the first versions, unless somebody changed them or uses them (`remove_samples.py`). Version 31 makes the masters Item Type and Sub Category from what the items had, also after a backup (`item_levels.py`).

Change data only in the software, not in Workbench, or its checks are skipped. The connection is one setting, `DATABASE_URL` (made in `laptop/start.py`), so another MySQL or PostgreSQL can take its place later.

## Design

One design for every page, so that a new screen looks like the others. Use these parts and do not style a page on its own.

- **Colours and sizes** are only in `frontend/src/app/tokens.ts`. Spaces are steps of 4 and 8, a button or box is 36 px high and a line of a list 42 px.
- **Around the page** (`layout/`): the menu at the left (248 px, or 64 px with only icons; always icons below 1100 px), the top bar with the path, search (Ctrl + K), favourites, last pages and Profile, and the open pages as tabs. Below 800 px the menu moves to a bar at the bottom.
- **Home on a phone** (`modules/start/`): one big button for every page the person may open. On a computer the first page opens in place of it.
- **A list** is always `components/DataTable.tsx`: search, sort, filter, columns, print, Excel, pages and a fixed head. `quick` gives buttons for one column above the list, `tick` lets the user choose lines to print or download. On a phone each line becomes a card, and a press anywhere on it opens the record.
- **A form** is `FormView` with `Section` and `Field` from `components/kit.tsx`. `need` puts the red star; a check that returns the `key` of a field shows its message under that field. Cancel and Save stand at the bottom right, and a master with few fields opens in a small box.
- **States**: `Status`, `Empty`, `Steps`, `LoadError` (with Try again, and above the old list when only the refresh failed) and the short message at the bottom, all in `kit.tsx`. No button may be there without work behind it.
- **Waiting**: no empty page and no "Loading" alone. `components/wait.tsx` has gray bars in the shape of what comes, and a `DataTable` whose `rows` are not there yet shows them by itself. A button that works gets `busy`. Nothing waits longer than the server needs.
- **Movement**: only the two times and the one curve in `tokens.ts` (150 and 200 ms), only to show what came, went or was chosen, and by opacity and transform where it can be. Who asks the computer for less movement gets none.
- **Guide** (Profile > Guide, and a button in the vendor login): what each page does, in Hinglish, in `frontend/src/modules/guide/`. `office.ts` is for the office and `vendor.ts` for the vendors, who must not read anything about the office. A page that changes needs its topic changed too; a new page without a topic fails a test. No passwords and no real names in it.

## Masters

`backend/masters/models.py` has the tables, `frontend/src/domain/masters.ts` the screens: a new field goes in both, and a new master also in `SHEETS` in `frontend/src/navigation/modules.ts`. A test checks that. `UNUSED` in a model names columns that are off the screens but stay in the table, with what was saved in them: in `items` these are fabric_or_material, sub_category_2, attribute_type, m_issue_price, min_stock, reorder_qty and status. `python manage.py make_tables` adds missing tables and columns; it is used in place of Django's `migrate`, which would add tables of its own. When the screens need something new from the server, raise `LEVEL` on both sides: the page then asks for the new laptop version instead of losing data.

Masters are typed in the software, one at a time. There is no upload from Excel, and the server refuses a list (`one_record` in `backend/masters/views.py`); only the colours, cups and sizes of one item or article are saved together. Excel can be downloaded.

Raw material has three levels, each with its own master: Item Type, Category, Sub Category. They are three tabs of one page (`tabs` in `modules.ts`), and each has its own rights. A category stands under one item type and a sub category under one category. `backend/masters/levels.py` keeps the levels of an item together: the item type follows from the category, and items follow a category or sub category that moves or gets another name. A category from before version 31 may have no item type; the next Update asks for it.

One line of `items` is one item in one colour, with its own item code. Name and colour together are there once. In Add new, all ticked colours are made at once. A PO line points to the item by its code and has the colour in a column.

Open logins are kept in Redis and in the memory of the server (see [Redis](#redis)), never in MySQL. On the laptop a restart of Start Kalyani ends both, so everybody logs in again.

## Speed and protection

- **Lists:** `api/masters` and `api/orders` send a `tag` with the list. The screens send it back as `?have=`, and get only `same` when nothing changed (`unless_same` in `backend/accounts/base.py`). MySQL adds up its tables for that, so a change in Workbench shows too. The packed list is kept in Redis until one of its tables changes, apart for each kind of rights, so it is made once for everybody and not for each person. A list that uses one more table needs that table in its call.
- **Lists stay in memory:** a page reads its list with `useLive` (`frontend/src/api/live.ts`). Opened again, it shows the list it had and asks the server in the background. When somebody saves something, the server tells which lists are old (`stale`, see [Live](#live)) and only those on the screen are read again. A page asks every 20 seconds only while it has no live line, and every 5 minutes with it. What a save gives back goes in with `put`. Nothing of it is written on the disk of the browser, and it is forgotten at logout.
- **Packed:** answers of the server go out as gzip. The files of the screens are packed once, in `laptop/build.sh` and the `Dockerfile`.
- **Screens in parts:** a page is loaded when it is opened the first time (`part` in `frontend/src/components/lazy.tsx`). A new page goes into `frontend/src/app/pages.tsx` the same way.
- **What the page may load:** only its own files, and it may send data only to its own server (`POLICY` in `frontend/vite.config.ts`). A library or picture from another address needs a line there.
- **Big requests:** only `api/masters` and `api/orders` take more than 64 KB (`SmallRequests` in `backend/accounts/web.py`).

## Redis

MySQL is the only place for data that must stay: every PO, stock, message, read mark and history. Redis is a fast memory beside it. `backend/server/fast.py` uses it for:

| What | How long |
|---|---|
| Open logins | 12 hours after the last use |
| Counted wrong tries, OTPs, and how much one person writes in the chat (240 calls a minute, `WRITES`) | 1 minute to 1 hour |
| Packed lists of masters, PO, store and vendor prices | until a table of them changes, 2 hours at most |
| Short notices for somebody who is away (the newest 10) | 3 days |
| Jobs in the background (`jobs.py`): the virus check of files, and notices. Tried again after 5, 30 and 120 seconds | until done |
| News between server processes (`Bus` in `chat/live.py`) | not kept |

The unread numbers of chats are in MySQL (`chat_members.unread`, one indexed line), because they must never be wrong.

**Without Redis everything works.** Each value is also in the memory of the server. When Redis stops in the middle of the work, nobody is logged out, and what changed meanwhile goes into it first when it is back. Only JSON and plain bytes go into it, never Python objects.

**On the laptop** nobody installs anything. Redis itself is not made for Windows, so `program.py` gets Garnet, Microsoft's free server (MIT licence) that speaks the language of Redis. It is downloaded once in the background (about 57 MB, into `data/redis`), and each file must have the SHA-256 that is written in `program.py`. It starts and stops with Start Kalyani, starts again when it breaks, answers only to `127.0.0.1` and a password that is new at each start, and holds 64 MB at most. To use another Redis, set `REDIS_URL`. Manage users > Chat settings shows whether it is on.

One server process is still the rule: the numbers of new records and the locks around them (`ONE` in `masters/views.py`) are in the memory of one process.

## Live

`backend/chat/live.py` keeps one line for each open screen, without a thread or a database connection of its own.

- **WebSocket** (`chat/socket.py`, on the same port as everything else). The page first asks `chat/ticket`, with its login. The ticket is good once, for 30 seconds, and only for our own page (Origin). The line closes with the login. When a network does not let a WebSocket through, the page takes server-sent events after two tries.
- **Events** of the chat go only to the people of that chat. `stale` has only names of lists, never data: the page then asks as always, so its rights are checked as always. `server/changes.py` says which call changes which lists; a new API that saves needs a line in `STALE`. Vendors hear only about their own orders and prices.
- **Notices** (`server/notices.py`) are the short message at the bottom: the purchaser reads about the vendor's answer, gate entry, MR, QC and rejected goods of the own PO, an admin of Purchase order about a PO to approve, and a vendor about a new order and an answer to prices. Nobody reads about the own work.
- **After a break** the page connects by itself, reads what it missed from MySQL and sends what waited. Each message has a `form` key, so none is there twice.

## Backup

`backend/server/backup.py` makes one each day while the software runs, without stopping anybody: `data/backup/daily/Kalyani DATE.zip` with the whole database, and beside it the folders `documents` and `vendor-files`, to which only new files are copied. The newest 14 days and the first one of 12 months stay. Manage users > Chat settings shows the last one.

This helps against mistakes, not against a lost or broken laptop. For that, make the text file `data/backup/second-folder.txt` with the path of a folder on a USB disk or in Google Drive in it: then each backup goes there too. A backup holds all business data, so that place must be private.

To put one back: close Start Kalyani and double-click `data/backup/Put back a backup.bat`. What is there now goes into `data/backup/before-restore` first. Elsewhere: `python manage.py backup` and `python manage.py backup FILE`.

## Rights

Every sheet has five rights: view, add, update, delete and admin. The table `user_rights` has one line for each user and sheet; no line means no right, so a new user and a new sheet start with nothing. The main admin (`users.is_admin`) may do everything. The admin of a sheet may do everything there and give view, add, update and delete on it to others; only the main admin makes such an admin. The server checks each call (`backend/accounts/rights.py`), the screens only hide what is not allowed. A missing right answers 400, because the screens read 403 as "log in again". Somebody who may see Article but not Colour gets only the names of the colours, for the lists.

A new page needs a line in `PAGES` in `rights.py` and in `modules.ts`, and its API must check the right.

A row that another master uses cannot be deleted. A deleted number can be given again, so an article with printed labels should be made Deactive instead.

## Purchase order

`backend/purchase/` has the server part, `frontend/src/modules/purchase/po*.tsx` the screens. `purchase_orders` has one line for each PO, `purchase_order_items` one for each item on it. Numbers look like DEC26/0001 and start again each month. Needs approval, Approved, Sent or Destroyed: a PO can be changed only while it needs approval, and only an admin of the page approves, destroys or takes back. An approved PO is in the vendor login at once. "Mark as sent" sends no mail. Vendor and item follow a new name in their master; the other details of the item are copied into the PO and stay as they were. Each step, each change with its old and new values, and each answer of the vendor goes into `store_history`. A vendor cannot reject a PO after its material came to the gate. The unit of an item stays as it is while a PO or a vendor price uses it, or 100 KG would become 100 PCS. Money is counted in whole paisa, the same way in `purchase/views.py` and `domain/po.ts`; both tests use the same numbers.

Items come into the form only through the Add items window (`item-picker.tsx`): search, filters and ticks, many at once, with the same search as the vendor's prices (`findItems`). It draws 50 rows and more on request, so a long item master stays quick. Rate and GST are text, not boxes: the rate is the accepted vendor price, else the one of the vendor's last PO, and only an item without a vendor price lets the person set it. GST is the one in the item master. The server still takes the rate and GST that the screen sends.

A PO has a delivery date for each item (`purchase_order_items.delivery_date`). The one of the whole PO is what an item without its own date gets, and the only one in POs from before version 49 (`due` in `backend/purchase/models.py`). There are two prints (`po-sheet.tsx`): the vendor copy has the technical name (the item name when there is none), rates and amounts, and is also the copy for Gmail and WhatsApp. The store copy has the item name and no rate, amount or terms.

An approved PO goes to the vendor by Gmail and on WhatsApp (`po-share.tsx`). Right after the approval the box opens and the mail goes by itself, from the Gmail set in Manage users, with the PO as a PDF. A mail that went out marks the PO as Sent. Later, Send to vendor opens the same box. WhatsApp is the one of the person who uses the software. A `wa.me` link opens the vendor's chat and can carry only text, so the copy goes along in another way: on a phone the share menu gets a PDF, on a computer a picture of the PO is copied, to paste with Ctrl + V. A PO longer than a page is saved as a PDF to attach. `po-copy.ts` draws both in the browser from the sheet that is also printed. The software cannot see whether it was sent.

### Prices of vendors

Vendors of raw material type their own prices in the vendor login (Your prices), so the office does not have to. `backend/purchase/prices.py` has the rules, and `vendor_prices` one line for each vendor and item. A new price waits as `new_price` until somebody with the right Update on Purchase > Vendor prices accepts or refuses it. Only the accepted `price` goes into a new PO line; without one, the rate of the last PO is used. A PO that is already made keeps its rate. The vendor sees all items of the item master, but only the fields named in `my_prices`, and never a price of another vendor.

The other pages of the tab Purchase still use sample data and are hidden: see `LATER` in `modules.ts`. Gate entry and MR of raw material are in the tab Store.

## Store

PO > Gate entry > MR > QC check > Stock > Material issue > Scan at cutting > Production return. `backend/store/` has the server part, `frontend/src/modules/store/` the screens. Each step takes what the step before saved, so nothing is typed twice.

| Table | What is in it |
|---|---|
| `gate_entries`, `gate_entry_items` | One delivery for one PO, with the quantity on the challan. One challan number only once for a PO |
| `material_receipts` | The counted MR. Its rolls come into `stock` when it is confirmed |
| `stock` | One line for each roll or lot. Its Roll ID is also the barcode: first letter of the item type, day of the MR and a number (F0101270001, see `stock_codes`). Where its quantity is: `qc_pending`, `available`, `hold`, `rejected` |
| `stock_ledger` | Every movement. Nothing in it is changed or deleted |
| `qc_checks` | One check of one roll. A hold gets a new line by itself, to be checked again |
| `supplier_returns` | Rejected material: a debit note, or kept at a new price |
| `material_issues`, `material_issue_items` | What went to cutting or to a vendor, and when cutting scanned it |
| `production_returns` | What came back, into the same roll |
| `store_history` | Who did what with a document, and the reason. The history of the POs is here too (`purchase/trail.py`) |

Rules for changes here:

- `Work.move` in `ledger.py` is the only way to change `stock`. It writes the ledger line in the same transaction and refuses a quantity below 0. The tests check after every test that the stock is what the ledger says.
- Only `available` can be issued. It comes from an approved QC, or from the MR itself for an item whose "QC Req." is No.
- Nothing is deleted. A cancelled document writes the opposite movements and needs a reason. It is refused when a later step already used the quantity.
- Received, pending, accepted, rejected and hold of a PO are worked out (`progress`), never saved. A debit note does not make the PO pending again.
- A form sends one `form` key, so a double click saves it once, also when the answer got lost on the way. A new PO does the same.
- The lists show one year and all that is not finished (`newest` in `ledger.py`). `?all=1`, the button Show older, gives the rest. With 30,000 rolls this keeps a page near one second.
- Nothing is given out or sent back with a date before its MR. `savedOn` refuses a change to a document that somebody else changed meanwhile.
- **Fabric in KG, MTR and YD:** see [Units of fabric](#units-of-fabric).
- Rights: Delete means cancel. Admin means approve, undo a QC approval, and receive more than the PO has pending.

Not built yet: a way to enter the stock that was in the godown before this software.

## Units of fabric

KG, MTR and YD of fabric go into each other, roll by roll, with the GSM and the full open width in inches that the QC measured. `backend/masters/units.py` has the only formula, `frontend/src/domain/units.ts` the same one for the screens, and both are tested with the same numbers. A new page or report with fabric uses these, never an own formula.

- Which items: those of an Item Type with Unit conversion Yes, whose unit measures KG, MTR or YD (`Units.of`). Everything else has one unit, as before.
- `stock` and `stock_ledger` stay in the unit of the item. What a person typed stands beside it: `entered_qty`, `entered_unit`, and in the ledger the GSM and width it was turned with.
- PO, gate entry, MR, QC quantities and debit notes stay in the unit of the PO line, so a conversion never changes received, pending or an amount.
- A roll takes GSM and width from the Item Master at the MR. The approval of its first QC puts the actual ones in and corrects the stock (`measure` in `quality.py`); undo takes that back. After that they stay, also when the item changes.
- The Stock page shows a roll in the unit it was bought in (`placeAs`, `boughtIn` in `frontend/src/domain/store.ts`) and beside it in the unit chosen in the head of the column. Only the tables count in the unit of the item.
- Rounded once, at the end, to 3 digits. Who types all that is shown takes exactly what is left (`Work.typed`), so no roll ends with a rest of 0.001.
- A vendor price keeps the unit it was given for (`vendor_prices.unit`).
- No factor between KG and length is saved or guessed. Without GSM and width the software refuses.

## Chat and documents

`backend/chat/` has the server part, `frontend/src/api/chat.ts` and `frontend/src/modules/chat/` the screens.

| Table | What is in it |
|---|---|
| `chats` | The chat of a PO with its vendor (`PO vendor`). Made with the first message. Until version 41 there were also chats between users and inside the office (`Private`, `PO team`): their rows stay, and nobody can open them |
| `chat_members` | One line for each person of a chat: the last message that reached a browser, the last one read, and the number of unread ones |
| `chat_messages` | The messages, with their reactions. `kept_by` is filled when somebody kept it as a decision. `first_message` has the words as they were sent, when a message was edited or deleted |
| `chat_people` | When somebody was last there, and the picture of a user or of a vendor's company |
| `documents`, `document_links` | What is known about a file, and every record it belongs to |
| `chat_history` | What happened to a chat or document. It stays when the chat is gone |

- **Who sees what** is decided only in `people.py`, for every request and for every event on a line. The office writes only to vendors: ram does not want chats between users. A vendor sees the chat of its own approved POs and only the documents it sent or that were shared with it. Users need View on Purchase order, and Add or Update to write.
- **New messages** come over one open line for each screen (see [Live](#live)), and nothing asks again and again. A message is saved first and sent then. Who is online and who types is only in memory, except when somebody was last there, which is saved after the last line closed.
- **Smooth** (`chat.ts`, `Room.tsx`): a message stands in the chat at once with a clock, under the `form` key it keeps after it is saved. The last 30 chats, drafts and photos that were seen stay in memory only and are gone at logout. Chat photos are made smaller in the browser (`photo.ts`); business documents never are. An answer keeps only the number of the message it answers (`reply_to_message_id`).
- **Changes to a message** (`change` in `views.py`): edit for 15 minutes and delete for 1 hour after sending, only by the sender, and never when it is a kept decision or the PO has a dispute or hold. The first words stay in `first_message`, which no screen gets, and go with the chat. Deleting takes a chat file away, but never a business document. Reactions, pins (5 in a chat) and edits need the right to write in the chat.
- **Forwarding**: only words that the office wrote may go to another vendor. Files and what a vendor wrote stay with the same vendor. The server checks it.
- **Without a connection** a message waits in the browser and goes by itself later, with the same `form`, so it is never there twice.
- **Light and dark** is only for the chat: `dark` in `tokens.ts`, `darkTheme` in `theme.ts`, kept on the device.
- **When a PO ends** (`lifecycle.py`): all material received, nothing open at the gate, in QC, on hold or rejected, no dispute, replacement or legal hold. Then `completed_on` and `chat_delete_on` are set and its chats can only be read. Work on the PO opens them again. Every step of the PO and the store calls `lifecycle.update`; a new step that changes a PO must do the same.
- **Deletion** (`cleanup.py`) runs at 3 at night and ten minutes after the start, in parts of 500 messages, and looks at each PO again before it deletes. It leaves kept decisions, every document whose type is not `Chat file`, and one line in `chat_history`. The main admin sets the days (normally 45) in Manage users > Chat settings; they are in `data/chat.json`. In the cloud: `python manage.py clean_chats` once a day.
- **Files** are in `data/documents`, outside MySQL, each one once under its SHA-256. The daily [backup](#backup) has that folder too. What is inside decides the type, not the name. Microsoft Defender checks each file when it is on the laptop; otherwise the file is shown as not virus checked. Only `files.py` knows the folder, so a private cloud storage can take its place.
- **Speed**: `report.py` counts the time and SQL statements of every call, shown in Chat settings.
- A chat never changes a PO, a price or the stock. There is no code for it in `backend/chat/`, and it must stay so.

Not built yet: a way to close a PO that came a little short. Such a PO never becomes Completed, so its chat stays open.

## Login rules

- Passwords are stored only as a hash. They need 8 letters or more and cannot be only numbers or a common password.
- 8 wrong tries on one user name stop that name for 15 minutes. 40 wrong tries from one internet address, with whatever names, stop that address for 15 minutes (`Guess` in `backend/accounts/vendors.py`).
- A login ends 12 hours after the last use. A new password or turning a user off ends that person's open logins at once.
- Every new API view needs a login by default. Only `me` and `login` are open.
- A user name that is a mobile number is always a vendor, see below.
- `ADMIN_USER` and `ADMIN_PASSWORD` make the first user only. If the admin password is lost: `python manage.py changepassword NAME`, with `DATABASE_URL` set.

## Vendor login

`backend/accounts/vendors.py`. A vendor is a row of the Vendor master, not a line in `users`. The phone number of the vendor is different for each vendor.

- A vendor has four pages in one form: Vendor (with the address), Coordinator (up to 3, the first one is compulsory), Bank (business and bank account) and Owner. All are columns of `vendors`. The rules are in `backend/masters/vendor_details.py` and `frontend/src/domain/vendor.ts`. The list shows what is still to fill, and an older vendor needs a coordinator at the next Update. GST, PAN, bank, owner and dates of birth are sent only to people who may update vendors (`PRIVATE`).
- The vendor, each coordinator and the owner have an own login: their mobile number, an own password (only its hash is kept, in `coordinator_1_password_hash` and so on) and an OTP to their own Gmail, or to the vendor's when they have none. All see the same vendor page, and `purchase_orders.vendor_status_by` says who did the last step. The same number two times in a vendor is one person. The same number with two vendors is told apart by the password. A new mobile number of a coordinator or the owner ends that login.
- The form of a new vendor and Send password have a tick for each person. Each one gets a mail and an own WhatsApp button (a `wa.me` link; the person of the office presses send there, and the software cannot see whether it was sent). Send password ticks the people without a login. Vendors from Excel get passwords only this way. The list shows who has none yet.
- The documents of a vendor (GST, MSME, PAN card, photo and bank document; PDF, JPG or PNG, 5 MB at most each) are files in `data/vendor-files` on the laptop, and `vendors.gst_certificate`, `msme_certificate`, `pan_card`, `photo` and `bank_document` have their names (`backend/masters/vendor_files.py`). A copy of the database alone does not have the files, the daily [backup](#backup) has them. Only people who may update vendors can open them.
- Login: phone number, password, then an OTP that comes by Gmail. An OTP is valid for 10 minutes, for 5 tries and for one login. At most 5 OTPs in an hour.
- The login of a vendor stands apart from users in the session, so every view for users refuses a vendor. A new view for vendors needs `IsVendor` and may show only what belongs to `request.vendor`.
- After the login a vendor sees the own POs that were approved (`backend/purchase/vendor.py`), with rates and amounts as on the PO copy, but without the article. The vendor sets Accept or Reject, then Process, Done, and Dispatch in parts. This is only information in `purchase_orders.vendor_status` and `purchase_order_items.vendor_dispatched_qty` and never changes stock. Take back clears it.
- The Gmail that sends the mails is set by the main admin in Manage users, Sending Gmail. There the admin presses Sign in with Google and chooses any Google account, a normal Gmail or one of a company (`accounts/google.py`). The software may then only send mails, over the Gmail API. This needs a client of the type Desktop app, made once in the Google Cloud Console; its JSON file is chosen on the same screen and kept as `data/google.json`, never in this repository. The other way is a Google app password. For that the software tries port 587 and then 465, and an error names the cause (`reason` in `mail.py`). `google-roots.pem` has the root certificates of Google, because Python on Windows does not always know them. The address and its key are in `data/mail.json` on the laptop (`mail.local` in this folder while programming, which git ignores), never in the database or this repository.
- The server is on one laptop, so vendors cannot reach the login from outside until it is hosted.

## Docker Compose

For a computer that has Docker. The laptops do not need it: Start Kalyani does the same with less memory. It makes MySQL, Redis and the server with its screens, and keeps their data in volumes.

    cp .env.example .env     # then fill it; git ignores .env
    docker compose up -d --build
    docker compose ps        # all three must be healthy

Open http://127.0.0.1:8770. `docker compose stop` stops it, `docker compose up -d --build` after `git pull` updates it, `docker compose logs app` shows problems. Each part starts again by itself. `docker compose down -v` deletes all data.

Only the server has a port, and only for this computer. MySQL and Redis have none, and never give them one. Others come in over https: put a reverse proxy or a tunnel before the port.

    docker compose exec app python manage.py backup                       # a backup now, also made each day
    docker compose cp app:/data/backup ./kalyani-backup                   # copy all backups out; never commit them
    docker compose stop app
    docker compose run --rm app python manage.py backup /data/backup/daily/FILE.zip   # put one back
    docker compose start app

This is a database of its own. To move the data of a laptop into it, copy a backup of that laptop into `/data/backup/daily` and put it back.

## Put it in the cloud

GitHub Pages cannot run the server. [Render](https://render.com) runs both the server and the database from `render.yaml`:

1. Open https://render.com/deploy?repo=https://github.com/Ramniwasak/KALYANI-INNERWEAR and log in.
2. Type `ADMIN_USER` and `ADMIN_PASSWORD` there only, and start it.

The free database stops 30 days after it is made, is deleted 14 days later, and has no backups. Move to a paid plan before real data goes in. To use another PostgreSQL, change `DATABASE_URL` in `render.yaml`.
