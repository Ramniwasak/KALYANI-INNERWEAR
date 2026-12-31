import { sizeKey } from './formats'
import type { Row, Sku, State } from './types'
import { VENDOR_DETAILS, vendorProblems } from './vendor'

export interface FieldDef {
  key: string
  label: string
  kind?: 'text' | 'number' | 'ref' | 'refs' | 'choice' | 'date' | 'name'
  /** master the value points to (ref, refs), or whose name it has (name) */
  to?: string
  choices?: string[]
  optional?: boolean
  /** The server checks the same (read in backend/masters/views.py). */
  check?: 'mobile' | 'mail' | keyof typeof FORMS
  /** A master with many fields shows them on pages, each in parts. `short` is the label there. */
  page?: string
  part?: string
  short?: string
  /** Offers what other rows already have, but anything can be typed. */
  suggest?: boolean
  /** The field of the level above. Only what stands under its value can be chosen. */
  under?: string
  /** An earlier name of this column in Excel sheets. */
  was?: string
  /** The value of a new row. */
  start?: string
}

/** What a value must look like, and the message when it does not. The server checks the last sign of a GST number too. */
const FORMS = {
  gst: [/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z][A-Z][0-9A-Z]$/, 'must have 15 letters and numbers, like 08ABCDE1234F1Z5'],
  pan: [/^[A-Z]{5}\d{4}[A-Z]$/, 'must be like ABCDE1234F'],
  msme: [/^UDYAM-[A-Z]{2}-\d{2}-\d{7}$/, 'must be like UDYAM-RJ-01-0001234'],
  ifsc: [/^[A-Z]{4}0[A-Z0-9]{6}$/, 'must have 11 letters and numbers, and the 5th is a zero, like ABCD0123456'],
  account: [/^\d{8,18}$/, 'must have 8 to 18 digits'],
  pin: [/^[1-9]\d{5}$/, 'must have 6 digits'],
} as const

/** Something that stops a save, and the page where it is. */
export interface Problem { page?: string; text: string }

/** Bra or panty -> its sizes. The server has the same lists (SIZES in backend/masters/models.py). */
export const SIZES: Record<string, string[]> = {
  Bra: '28 30 32 34 36 38 40 42 44 46 48 50 52'.split(' '),
  Panty: 'XS S M L XL 2XL 3XL 4XL 5XL'.split(' '),
}
/** The number of a panty size: XS = 30, S = 32 ... 5XL = 46. */
export const sizeNumber = (size: string): number => (SIZES.Panty.includes(size) ? 30 + 2 * SIZES.Panty.indexOf(size) : Number(size))

export interface MasterDef {
  key: string
  no: string
  name: string
  group: 'Production' | 'Finished goods' | 'Article details' | 'Main masters'
  fields: FieldDef[]
  /** Fields that together must not repeat. Also used to match rows in an Excel upload. */
  unique: string[]
  note?: string
  readOnly?: boolean
}

const name: FieldDef = { key: 'name', label: 'Name' }
const simple = (key: string, no: string, label: string, group: MasterDef['group'], extra: FieldDef[] = []): MasterDef => ({
  key, no, name: label, group, fields: [name, ...extra], unique: ['name'],
})
const ref = (key: string, label: string, to: string, optional = false): FieldDef => ({ key, label, kind: 'ref', to, optional })
/** Text that may stay blank. */
const text = (key: string, label: string, suggest = false): FieldDef => ({ key, label, optional: true, suggest })
const num = (key: string, label: string): FieldDef => ({ key, label, kind: 'number' })

/** M1 to M26 have the same numbers as the workflow diagram. M27 and M28 came later. */
export const MASTERS: MasterDef[] = [
  { ...simple('itemType', 'M27', 'Item Type', 'Production'), note: 'Level 1 of 3. The top level, such as Fabric.' },
  { ...simple('category', 'M1', 'Category', 'Production'), fields: [ref('itemType', 'Item Type', 'itemType'), name], note: 'Level 2 of 3. Every category stands under one Item Type.' },
  { ...simple('subCategory', 'M28', 'Sub Category', 'Production'), fields: [ref('category', 'Category', 'category'), name], unique: ['name', 'category'], note: 'Level 3 of 3. Every sub category stands under one Category.' },
  simple('colour', 'M2', 'Colour', 'Production'),
  simple('unit', 'M3', 'Unit', 'Production'),
  simple('terms', 'M4', 'Terms and conditions', 'Production'),
  simple('warehouse', 'M5', 'Warehouse', 'Production'),
  { ...simple('bin', 'M6', 'Bin', 'Production', [ref('warehouse', 'Warehouse', 'warehouse')]), unique: ['name', 'warehouse'] },
  simple('table', 'M7', 'Table', 'Production'),
  { key: 'vendorRate', no: 'M8', name: 'Vendor rate', group: 'Production', unique: ['vendor', 'item'],
    fields: [ref('vendor', 'Vendor', 'vendor'), ref('item', 'Item', 'item'), num('rate', 'Rate')] },
  { key: 'bomFabric', no: 'M9', name: 'BOM for fabric', group: 'Production', unique: ['article', 'item'],
    fields: [ref('article', 'Article', 'article'), ref('item', 'Fabric', 'item'), num('perPc', 'Qty for 1 piece'), { key: 'type', label: 'Fabric type', kind: 'choice', choices: ['MAIN', 'ASTER'] }] },
  { key: 'bomMaterial', no: 'M10', name: 'BOM for material issue', group: 'Production', unique: ['article', 'item'],
    fields: [ref('article', 'Article', 'article'), ref('item', 'Material', 'item'), num('perPc', 'Qty for 1 piece')] },
  { key: 'cutRatio', no: 'M11', name: 'Fabric cut plan', group: 'Production', unique: ['article', 'size'],
    note: 'Size ratio of an article. The cut plan screen uses it to split the expected pieces.',
    fields: [ref('article', 'Article', 'article'), ref('size', 'Size', 'size'), num('ratio', 'Ratio')] },
  { key: 'bomJob', no: 'M12', name: 'Subcontracting BOM', group: 'Production', unique: ['output', 'input'],
    fields: [ref('output', 'Item we get back', 'item'), ref('input', 'Item we send', 'item'), num('perUnit', 'Sent for 1 unit back')] },
  { key: 'jobRate', no: 'M13', name: 'Subcontracting rate', group: 'Production', unique: ['vendor', 'item'],
    fields: [ref('vendor', 'Vendor', 'vendor'), ref('item', 'Item we get back', 'item'), num('rate', 'Rate')] },
  simple('season', 'M14', 'Season', 'Finished goods'),
  { key: 'stitchRate', no: 'M15', name: 'Vendor stitching rate', group: 'Finished goods', unique: ['vendor', 'article'],
    fields: [ref('vendor', 'Vendor', 'vendor'), ref('article', 'Article', 'article'), num('rate', 'Rate for 1 piece')] },
  { key: 'msl', no: 'M16', name: 'MSL', group: 'Finished goods', unique: ['code', 'size'],
    note: 'Minimum stock level. You enter it yourself, one by one or from Excel. The All godown report uses it.',
    fields: [ref('code', 'Item Code', 'itemCode'), ref('size', 'Size', 'size'), num('msl', 'MSL')] },
  { key: 'restriction', no: 'M17', name: 'Article restriction', group: 'Finished goods', unique: ['article'],
    note: 'Only a list for now. No step uses it until its rule is decided.',
    fields: [ref('article', 'Article', 'article'), { key: 'note', label: 'Restriction' }] },
  { key: 'barcode', no: 'M18', name: 'Barcode printing', group: 'Finished goods', unique: ['name'],
    fields: [{ key: 'name', label: 'Label name' }, num('width', 'Width (mm)'), num('height', 'Height (mm)')] },
  simple('cup', 'M19', 'Cup', 'Article details'),
  simple('fgColour', 'M20', 'Article colour', 'Article details'),
  simple('brand', 'M21', 'Brand', 'Article details'),
  simple('fgCategory', 'M22', 'Article category', 'Article details'),
  simple('size', 'M23', 'Size', 'Article details'),
  { key: 'item', no: 'M24', name: 'Item (raw material)', group: 'Main masters', unique: ['name', 'colour'],
    note: 'Every colour of an item has its own line and its own Item Code, which comes by itself. In Add new, tick all colours at once.',
    fields: [{ key: 'name', label: 'Item Name' }, ref('colour', 'Colour Name', 'colour', true),
      ref('itemType', 'Item Type', 'itemType', true), { ...ref('category', 'Category', 'category'), under: 'itemType' },
      { key: 'subCategory1', label: 'Sub Category', kind: 'name', to: 'subCategory', under: 'category', optional: true, was: 'Sub Category 1' },
      text('technicalName', 'Technical Name'), text('refCode', 'Ref Code'), text('hsnCode', 'HSN Code'), ref('unit', 'Unit', 'unit'),
      text('gsm', 'GSM'), text('width', 'Width'), { ...num('issuePrice', 'M_Issue_Price'), optional: true }, { ...num('gst', 'Gst(%)'), optional: true },
      ref('warehouse', 'Warehouse', 'warehouse', true),
      { key: 'lifoFifo', label: 'Lifo/Fifo', kind: 'choice', choices: ['LIFO', 'FIFO'], optional: true }, { key: 'qcReq', label: 'QC Req.', kind: 'choice', choices: ['Yes', 'No'], optional: true },
      text('remarks', 'Remarks')] },
  { key: 'article', no: 'M25', name: 'Article', group: 'Main masters', unique: ['name', 'colour', 'cup', 'type', 'size'],
    note: 'Every colour and cup of an article has its own Item Code. Every size of it has its own line, with prices and a barcode: article code, cup code, colour code and size.',
    fields: [ref('brand', 'Brand', 'brand', true), ref('fgCategory', 'Article Category', 'fgCategory'), text('barcode', 'Barcode'), { key: 'name', label: 'Article Name' },
      ref('cup', 'Cup', 'cup', true), ref('colour', 'Colour', 'colour'), { key: 'size', label: 'Size', kind: 'choice', choices: [...SIZES.Bra, ...SIZES.Panty] },
      { ...num('mrp', 'MRP'), optional: true }, { ...num('wsp', 'WSP'), optional: true }, { ...num('boxMrp', 'Box MRP'), optional: true }, { ...num('packingQty', 'Packing Qty'), optional: true },
      { key: 'type', label: 'Type', kind: 'choice', choices: ['Finished Good', 'Production'] }, text('hsnCode', 'HSN Code', true), text('packingType', 'Packing Type', true),
      { key: 'active', label: 'Active/Deactive', kind: 'choice', choices: ['Active', 'Deactive'], optional: true, start: 'Active' }, text('remarks', 'Remarks')] },
  { key: 'vendor', no: 'M26', name: 'Vendor', group: 'Main masters', unique: ['name'],
    note: 'A new vendor gets a vendor ID by itself. Coordinators, bank and owner have their own pages inside the vendor. The vendor, each coordinator and the owner can log in: with their own mobile number, a password that the software makes, and an OTP that comes by Gmail.',
    fields: [name, { key: 'type', label: 'Work', kind: 'choice', choices: ['Raw material', 'Job work', 'Stitching', 'Finished goods'] },
      { key: 'phone', label: 'Phone', check: 'mobile' }, { key: 'email', label: 'Gmail', check: 'mail' }, ...VENDOR_DETAILS] },
]

export const masterDef = (key: string): MasterDef => {
  const def = MASTERS.find(m => m.key === key)
  if (!def) throw new Error(`Unknown master ${key}`)
  return def
}

/** Rows by something that they have, such as their id. Made once for each list, so that long lists stay fast: without it
 * every cell of a table looks through a whole master. A list with another number of rows is another list, because `run` in
 * api/store.ts adds rows to a list that is there. */
const indexes = new WeakMap<Row[], Map<string, { size: number; by: Map<string, Row> }>>()
const indexOf = (rows: Row[], name: string, keyOf: (r: Row) => string): Map<string, Row> => {
  const known = indexes.get(rows) ?? new Map<string, { size: number; by: Map<string, Row> }>()
  indexes.set(rows, known)
  const old = known.get(name)
  if (old?.size === rows.length) return old.by
  const by = new Map<string, Row>()
  for (const r of rows) { const k = keyOf(r); if (!by.has(k)) by.set(k, r) } // the first one counts, as in Array.find
  known.set(name, { size: rows.length, by })
  return by
}
export const find = (s: State, master: string, id: string | undefined): Row | undefined => {
  const rows = s.masters[master]
  return rows && id !== undefined ? indexOf(rows, 'id', r => r.id).get(id) : undefined
}

/** The ERP item code of an article in one colour and cup. */
export const codeOf = (s: State, x: Sku): string => s.masters.itemCode.find(c => c.article === x.article && c.colour === x.colour && c.cup === x.cup)?.id ?? ''
/** Ids of the sizes an article is made in. */
export const sizesOf = (s: State, article: string): string[] => (find(s, 'article', article)?.sizes ?? '').split(',').filter(Boolean)

/** Name to show for a stored id. */
export const label = (s: State, master: string, id: string | undefined): string => (id ? (find(s, master, id)?.name ?? id) : '')

export const fieldText = (s: State, f: FieldDef, row: Row): string => {
  const v = row[f.key] ?? ''
  if (f.kind === 'ref') return label(s, f.to!, v)
  if (f.kind === 'refs') return v.split(',').filter(Boolean).map(id => label(s, f.to!, id)).join(', ')
  return v
}

/** What can be chosen in a field of a row: all of its master, or only what stands under the level above. */
export const optionsOf = (s: State, f: FieldDef, row: Record<string, string>): Row[] => {
  const all = s.masters[f.to!] ?? [], above = f.under && row[f.under]
  if (!f.under) return all
  if (!above) return f.kind === 'name' ? [] : all
  // A category from before version 31 may have no item type yet
  return all.filter(r => r[f.under!] === above || (f.kind === 'ref' && (!r[f.under!] || r.id === row[f.key])))
}
/** An item after a change of one level: the level above follows, and a level below that does not fit any more is cleared. */
export const withLevel = (s: State, item: Record<string, string>, key: string, value: string): Record<string, string> => {
  const next = { ...item, [key]: value }
  const category = find(s, 'category', next.category)
  if (key === 'itemType' && value && category?.itemType && category.itemType !== value) next.category = ''
  if (key === 'category' && category?.itemType) next.itemType = category.itemType
  if (next.category !== item.category && !s.masters.subCategory.some(r => r.category === next.category && r.name === next.subCategory1)) next.subCategory1 = ''
  return next
}
/** Levels of an item that do not fit together. The server checks the same (backend/masters/levels.py). */
const levelErrors = (s: State, item: Record<string, string>): string[] => {
  const category = find(s, 'category', item.category), sub = (item.subCategory1 ?? '').toLowerCase()
  return [
    ...(item.itemType && category?.itemType && category.itemType !== item.itemType ? [`Category "${category.name}" is under the Item Type "${label(s, 'itemType', category.itemType)}"`] : []),
    ...(sub && category && !s.masters.subCategory.some(r => r.category === category.id && r.name.toLowerCase() === sub) ? [`Sub Category "${item.subCategory1}" is not under the Category "${category.name}"`] : []),
  ]
}
/** One item in every ticked colour. Without a tick it is one line without a colour. */
export const itemLines = (same: Record<string, string>, colours: string[]): Record<string, string>[] => (colours.length ? colours : ['']).map(colour => ({ ...same, colour }))

/** The details of an article that only one size has. All other details are the same on all sizes of an item code. */
export const PRICES = ['mrp', 'wsp', 'boxMrp']
/** The lines of a new article: every colour in every cup in every size. No cup is one line without a cup. */
export const articleLines = (same: Record<string, string>, colours: string[], cups: string[], sizes: string[], prices: Record<string, Record<string, string>>): Record<string, string>[] =>
  colours.flatMap(colour => (cups.length ? cups : ['']).flatMap(cup => sizes.map(size => ({ ...same, colour, cup, size, ...prices[size] }))))

/** Problems that stop a row from being saved. `others` are the rows it must not repeat. */
export const rowProblems = (def: MasterDef, row: Record<string, string>, others: Row[]): Problem[] => {
  const errors: Problem[] = []
  for (const f of def.fields) {
    const v = (row[f.key] ?? '').trim()
    const bad = (text: string) => errors.push({ page: f.page, text: `${f.label} ${text}` })
    if (!v) {
      if (!f.optional) bad('is blank')
    } else if (f.kind === 'number' && !(Number(v) >= 0)) bad('must be a number, 0 or more')
    else if (f.kind === 'date' && !(/^\d{4}-\d\d-\d\d$/.test(v) && !Number.isNaN(Date.parse(v)))) bad('must be a date, like 25-12-1990')
    else if (f.check === 'mobile' && !/^(0|91|0091)?[6-9]\d{9}$/.test(v.replace(/[\s().+-]/g, ''))) bad('must be a mobile number with 10 digits')
    else if (f.check === 'mail' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) bad('is not a full mail address')
    else if (f.check && f.check in FORMS && !FORMS[f.check as keyof typeof FORMS][0].test(v.replace(/\s/g, '').toUpperCase())) bad(FORMS[f.check as keyof typeof FORMS][1])
    else if (f.key === 'gst' && Number(v) > 100) bad('cannot be more than 100')
  }
  if (def.key === 'vendor') errors.push(...vendorProblems(row))
  const keyOf = (r: Record<string, string>) => def.unique.map(k => (r[k] ?? '').trim().toLowerCase()).join('|')
  if (!errors.length) {
    const same = indexOf(others, 'problem', keyOf).get(keyOf(row))
    // Only when the row found is this row itself, another one can still stand behind it
    if (same && (same.id !== row.id || others.some(o => o.id !== row.id && keyOf(o) === keyOf(row)))) errors.push({ text: 'Already in this master' })
  }
  return errors
}
export const rowErrors = (...given: Parameters<typeof rowProblems>): string[] => rowProblems(...given).map(p => p.text)

/** A date from Excel, as a real date or typed as 25-12-1990, in the way it is kept: 1990-12-25. */
const dateOf = (raw: unknown): string => {
  if (raw instanceof Date) return raw.toISOString().slice(0, 10)
  const text = String(raw ?? '').trim(), m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(text)
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : text
}

export interface UploadRow {
  line: number
  cells: Record<string, string>
  row: Record<string, string>
  result: 'New' | 'Changed' | 'Same' | 'Wrong'
  message: string
  existing?: string
}

/** The rows of a checked sheet that are to be saved. */
export const uploadRows = (s: State, key: string, rows: UploadRow[]): Record<string, string>[] => rows.filter(r => r.result === 'New' || r.result === 'Changed').map(r =>
  // An optional cell left blank keeps the old value.
  r.existing ? merged(s, key, r.existing, r.row) : r.row)

const merged = (s: State, key: string, id: string, row: Record<string, string>): Record<string, string> => {
  const old = find(s, key, id)!
  // The levels of an item go together: with another category, its old item type and sub category do not stay.
  const start = key === 'item' && row.category && row.category !== old.category ? { ...old, itemType: '', subCategory1: '' } : old
  return { ...start, ...Object.fromEntries(Object.entries(row).filter(([, v]) => v)) }
}

/** Compares the rows of an Excel sheet with a master. Nothing is saved here. */
export const checkUpload = (s: State, key: string, sheet: unknown[][]): UploadRow[] => {
  const def = masterDef(key)
  const norm = (v: unknown) => String(v ?? '').trim()
  const head = (sheet[0] ?? []).map(h => norm(h).toLowerCase())
  const missing = def.fields.filter(f => !f.optional && !head.includes(f.label.toLowerCase()))
  if (missing.length) throw new Error(`The sheet has no column named: ${missing.map(f => f.label).join(', ')}`)
  const seen = new Set<string>()
  const keyOf = (r: Record<string, string>) => def.unique.map(k => (r[k] ?? '').toLowerCase()).join('|')
  // Everything that is looked up for each line of the sheet
  const there = indexOf(s.masters[key], 'upload', keyOf)
  const names = new Map(def.fields.filter(f => f.kind === 'ref' || f.kind === 'refs').map(f => [f.to!, new Map<string, Row>()]))
  for (const [to, by] of names) for (const r of s.masters[to]) for (const k of [r.name.toLowerCase(), r.id.toLowerCase()]) if (!by.has(k)) by.set(k, r)
  const out: UploadRow[] = []
  sheet.slice(1).forEach((line, i) => {
    if (!line.some(c => norm(c))) return
    const cells: Record<string, string> = {}
    const row: Record<string, string> = {}
    const errors: string[] = []
    for (const f of def.fields) {
      let at = head.indexOf(f.label.toLowerCase())
      if (at < 0 && f.was) at = head.indexOf(f.was.toLowerCase())
      const raw = at < 0 ? '' : f.kind === 'date' ? dateOf(line[at]) : norm(line[at])
      // Excel drops the zeros in front of a number, and the last digits of a long one.
      if (f.check === 'account' && typeof line[at] === 'number') errors.push(`${f.label} must be kept as text in Excel, or its zeros are lost`)
      cells[f.key] = raw
      row[f.key] = raw
      if (!raw) continue
      const lookup = (text: string) => names.get(f.to!)!.get(text.toLowerCase()) ?? (f.to === 'size' ? s.masters.size.find(r => sizeKey(r.name) === sizeKey(text)) : undefined)
      if (f.kind === 'ref' || f.kind === 'refs') {
        const hits = (f.kind === 'refs' ? raw.split(',') : [raw]).map(t => t.trim()).filter(Boolean).map(t => ({ t, hit: lookup(t) }))
        hits.filter(h => !h.hit).forEach(h => errors.push(`${f.label} "${h.t}" is not in the master`))
        row[f.key] = hits.map(h => h.hit?.id ?? '').join(',')
      } else if (f.kind === 'choice') {
        const hit = f.choices!.find(c => c.toLowerCase() === raw.toLowerCase())
        if (hit) row[f.key] = hit
        else errors.push(`${f.label} must be ${f.choices!.join(' or ')}`)
      }
    }
    let existing = there.get(keyOf(row))
    if (key === 'item' && !row.colour && !existing && !errors.length) {
      // No colour in the sheet: fine as long as the item is there in one colour only
      const alike = s.masters.item.filter(r => r.name.toLowerCase() === row.name.toLowerCase())
      if (alike.length > 1) errors.push(`Colour Name is blank, and this item is there in ${alike.length} colours`)
      if (alike.length === 1) { existing = alike[0]; row.colour = existing.colour }
    }
    if (key === 'item') errors.push(...levelErrors(s, existing ? merged(s, key, existing.id, row) : row))
    if (!errors.length) errors.push(...rowErrors(def, { ...row, id: existing?.id ?? '' }, []))
    if (!errors.length && seen.has(keyOf(row))) errors.push('Same row is two times in the sheet')
    seen.add(keyOf(row))
    // An optional cell left blank keeps the old value.
    const changes = existing ? def.fields.filter(f => row[f.key] && row[f.key] !== existing[f.key] && !(f.kind === 'number' && Number(row[f.key]) === Number(existing[f.key]))) : []
    out.push({
      line: i + 2, cells, row, existing: existing?.id,
      result: errors.length ? 'Wrong' : !existing ? 'New' : changes.length ? 'Changed' : 'Same',
      message: errors.length ? errors.join('. ') : changes.map(f => `${f.label}: ${fieldText(s, f, existing!)} → ${cells[f.key]}`).join(', '),
    })
  })
  return out
}
