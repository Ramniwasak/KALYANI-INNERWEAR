# Kalyani Production

Screens of the production software, from masters and purchase order to WIP packing and scan out, with reports and the vendor login. It works on phones and computers.

**This is the frontend only.** There is no server yet. All data is made-up sample data and is saved only in the browser you use, so two people do not see each other's entries.

## Run it

Needs Node.js 22 or newer.

```
npm install
npm run dev      # open the address it prints
npm test         # checks the workflow rules
npm run build    # makes the web page: index.html, icon.svg and assets/
```

## Web page

GitHub Pages shows the files in the top folder of this branch and does not build them. So after every change run `npm run build` and commit `index.html` and `assets/` too, or the web page stays old. Do not edit those by hand; the page to edit is `app/index.html`.

Vendor login (sample): `V001` material, `V003` job work, `V004` stitching. Password `demo`.

## Real figures from the present ERP

Menu **Your ERP files** opens the Excel and CSV reports of the present ERP: fabric issue, cut plan summary, lot making, Cutted 1, Cutted 2, vendor inline, stock report and all godown shortage. The software knows each file by its column names. The files stay in the browser (IndexedDB) and are never sent anywhere. **Never commit such a file or its figures here.**

The software's own reports use the same column names and size columns, and both go through the same calculation.

## Where things are

| Folder | What is in it |
| --- | --- |
| `src/domain/types.ts` | Shape of all data |
| `src/domain/actions.ts` | Every change to the data, with its rules |
| `src/domain/logic.ts` | Calculations: BOM, balances, stock at each stage, shortages |
| `src/domain/masters.ts` | Masters M1 to M26 and the Excel upload check |
| `src/domain/formats.ts` | Column names and size columns of the ERP reports |
| `src/domain/files.ts` | Reads the ERP files and lists their problems |
| `src/domain/sources.ts` | Turns the software's entries into lines with the same columns |
| `src/domain/godown.ts` | All godown report, its rules, and the proposed Cut_Now |
| `src/domain/reports.ts` | All reports |
| `src/domain/sample.ts` | Sample data |
| `src/nav.ts` | Order of the steps, their counts and their reports |
| `src/store.ts` | Saves data in the browser. The backend will replace this file |
| `src/pages`, `src/ui` | Screens and shared parts |

To add a report, add one entry in `reports.ts` and put its id at its step in `nav.ts`.

## Before real use

- The vendor login is a sample. Passwords are kept in the browser and are not safe. The server must check them.
- There is no login or role for office users yet.
- Do not put real vendors, articles or stock figures in this repository.

## Not decided yet

The screens show the present choice; change it when the rule is decided.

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
