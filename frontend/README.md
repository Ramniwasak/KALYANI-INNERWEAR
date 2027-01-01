# Kalyani Production

Screens of the production software, from masters and purchase order to WIP packing and scan out, with reports and the vendor login. It works on phones and computers.

**The login comes from the server in `backend/`** (`src/login/`). The masters are saved in its database (`src/api/masters.ts`). All other data is made-up sample data and is saved only in the browser you use, so two people do not see each other's entries.

**Only the Masters are shown for now.** To bring a tab back, add its name to `SHOWN` in `src/navigation/modules.ts`.

## Run it

Needs Node.js 22 or newer. Run these inside `frontend/`.

```
npm install
npm run dev      # open the address it prints
npm test         # checks the workflow rules
npm run build    # makes the web page in the top folder of the repository
npm run build:server   # makes the same page in dist/, for the server in backend/
```

## Web page

GitHub Pages shows the files in the top folder of this branch and does not build them. So after every change run `npm run build` and commit the files it writes in the top folder too (`index.html`, `assets/`, icons, `manifest.webmanifest`, `sw.js`), or the web page stays old. Do not edit those by hand; the page to edit is `frontend/index.html`.

The page can be installed on a computer. It opens only when the server answers and the person is logged in.

Vendor login (sample): `V001` material, `V003` job work, `V004` stitching. Password `demo`.

## Real figures from the present ERP

**Reports > Your ERP files** opens the Excel and CSV reports of the present ERP: fabric issue, cut plan summary, lot making, Cutted 1, Cutted 2, vendor inline, stock report and all godown shortage. The software knows each file by its column names. The files stay in the browser (IndexedDB) and are never sent anywhere. **Never commit such a file or its figures here.**

The software's own reports use the same column names and size columns, and both go through the same calculation.

## Where things are

Everything is in `frontend/src`.

| Folder | What is in it |
| --- | --- |
| `navigation/modules.ts` | The three levels of tabs: main tab, sub-tab, page, with counts and reports |
| `app/pages.tsx` | Which screen opens for each page |
| `app/tokens.ts` | The design system: every colour, size and shadow, in one place |
| `app/theme.ts`, `app/styles.css` | The tokens given to Material UI, and the layout |
| `layout/` | Menu at the left, top bar, open pages, search, phone menu |
| `components/` | Shared parts: data table, forms, scan box, camera, records, Excel |
| `modules/` | Screens, one folder for each module |
| `domain/` | Rules without any screen: `actions.ts` (every change), `logic.ts` (BOM, balances, shortages), `reports.ts`, `godown.ts` (All godown report), `files.ts` (ERP files), `types.ts` (shape of the data) |
| `api/` | Saves data in the browser. The Django REST server will replace this folder |
| `sample/` | Made-up data |

To add a page, add it to `navigation/modules.ts` and give it a screen in `app/pages.tsx`. To add a report, add it to `domain/reports.ts` and put its id on its page in `navigation/modules.ts`.

## Before real use

- The vendor login is a sample. Passwords are kept in the browser and are not safe. The server must check them.
- There is no login or role for office users yet, so the history of a record shows what was done and when, but not by whom.
- The server (Django REST with SQL Server) is not started. The browser must never connect to SQL Server directly.
- Do not put real vendors, articles or stock figures in this repository.

## Not decided yet

The screens show the present choice; change it when the rule is decided.

- These pages are empty until their meaning is decided. They have `confirm` in `navigation/modules.ts`: Final quantity, Fabric average, Fabric consumption, Inline QC, Final QC, Delivery tracking.
- Main stock, dispatch stock and articles come from the FG software and are only shown here.
- Rejected job work, stitched goods and imported goods stay on hold. Only raw material has new price or debit note.
- Imported finished goods follow gate entry, MR and QC.
- Scan out is for one goods ID at a time, not for a piece, box or carton.
- Vendors do not see rates.
- The All godown report uses the formulas of the ERP's shortage report. These rules can be switched on the report itself:
  - Brands that are not in the shortage report are left out.
  - ASTER fabric is taken as lining, so it does not add pieces.
  - A bag with an EntryNo still counts as Inline.
  - The calculation of the seven empty columns up to Cut_Now is only a proposal and is off at the start.
- The master code (MChallanNo, M.code) is taken as the person who cuts.
- Article restriction (M17) is only a list.
