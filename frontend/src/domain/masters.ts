import { sizeKey } from './formats'
import type { Row, Sku, State } from './types'
import { VENDOR_DETAILS, vendorProblems } from './vendor'

export interface FieldDef {
  key: string
  label: string
  kind?: 'text' | 'number' | 'ref' | 'refs' | 'choice' | 'date'
  /** master the value points to (ref, refs) */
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

/** M1 to M26, with the same numbers as the workflow diagram. */
export const MASTERS: MasterDef[] = [
  simple('category', 'M1', 'Category', 'Production'),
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
  { key: 'item', no: 'M24', name: 'Item (raw material)', group: 'Main masters', unique: ['name'],
    note: 'The Item Code comes by itself. The fields are the ones of your Item Master.',
    fields: [{ key: 'name', label: 'Item Name' }, text('technicalName', 'Technical Name'), text('refCode', 'Ref Code'), text('hsnCode', 'HSN Code'),
      { key: 'kind', label: 'Fabric or material', kind: 'choice', choices: ['Fabric', 'Material'] },
      ref('category', 'Category', 'category'), text('subCategory1', 'Sub Category 1', true), text('subCategory2', 'Sub Category 2', true),
      ref('colour', 'Colour Name', 'colour', true), ref('unit', 'Unit', 'unit'), text('attributeType', 'Attribute Type', true), text('itemType', 'Item Type', true),
      text('gsm', 'GSM'), text('width', 'Width'), { ...num('issuePrice', 'M_Issue_Price'), optional: true }, { ...num('gst', 'Gst(%)'), optional: true },
      ref('warehouse', 'Warehouse', 'warehouse', true), { ...num('minStock', 'Min Stock'), optional: true }, { ...num('reorderQty', 'Reorder Qty'), optional: true },
      { key: 'lifoFifo', label: 'Lifo/Fifo', kind: 'choice', choices: ['LIFO', 'FIFO'], optional: true }, { key: 'qcReq', label: 'QC Req.', kind: 'choice', choices: ['Yes', 'No'], optional: true },
      { key: 'active', label: 'Active/Deactive', kind: 'choice', choices: ['Active', 'Deactive'], optional: true, start: 'Active' }, text('remarks', 'Remarks')] },
  { key: 'article', no: 'M25', name: 'Article', group: 'Main masters', unique: ['name', 'colour', 'cup', 'type', 'size'],
    note: 'Every colour and cup of an article has its own Item Code. Every size of it has its own line, with prices and a barcode: article code, cup code, colour code and size.',
    fields: [ref('brand', 'Brand', 'brand', true), ref('fgCategory', 'Article Category', 'fgCategory'), text('barcode', 'Barcode'), { key: 'name', label: 'Article Name' },
      ref('cup', 'Cup', 'cup', true), ref('colour', 'Colour', 'colour'), { key: 'size', label: 'Size', kind: 'choice', choices: [...SIZES.Bra, ...SIZES.Panty] },
      { ...num('mrp', 'MRP'), optional: true }, { ...num('wsp', 'WSP'), optional: true }, { ...num('boxMrp', 'Box MRP'), optional: true }, { ...num('packingQty', 'Packing Qty'), optional: true },
      { key: 'type', label: 'Type', kind: 'choice', choices: ['Finished Good', 'Production'] }, text('hsnCode', 'HSN Code', true), text('packingType', 'Packing Type', true),
      { key: 'active', label: 'Active/Deactive', kind: 'choice', choices: ['Active', 'Deactive'], optional: true, start: 'Active' }, text('remarks', 'Remarks')] },
  { key: 'vendor', no: 'M26', name: 'Vendor', group: 'Main masters', unique: ['name'],
    note: 'A new vendor gets a vendor ID by itself. The software makes a strong first password and sends it to the vendor\'s Gmail. The vendor logs in with the phone number, that password and an OTP that comes by Gmail. Coordinators, bank and owner have their own pages inside the vendor.',
    fields: [name, { key: 'type', label: 'Work', kind: 'choice', choices: ['Raw material', 'Job work', 'Stitching', 'Finished goods'] },
      { key: 'phone', label: 'Phone', check: 'mobile' }, { key: 'email', label: 'Gmail', check: 'mail' }, ...VENDOR_DETAILS] },
]

export const masterDef = (key: string): MasterDef => {
  const def = MASTERS.find(m => m.key === key)
  if (!def) throw new Error(`Unknown master ${key}`)
  return def
}

export const find = (s: State, master: string, id: string | undefined): Row | undefined => s.masters[master]?.find(r => r.id === id)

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
  if (!errors.length && others.some(o => o.id !== row.id && keyOf(o) === keyOf(row))) errors.push({ text: 'Already in this master' })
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
  r.existing ? { ...find(s, key, r.existing), ...Object.fromEntries(Object.entries(r.row).filter(([, v]) => v)) } : r.row)

/** Compares the rows of an Excel sheet with a master. Nothing is saved here. */
export const checkUpload = (s: State, key: string, sheet: unknown[][]): UploadRow[] => {
  const def = masterDef(key)
  const norm = (v: unknown) => String(v ?? '').trim()
  const head = (sheet[0] ?? []).map(h => norm(h).toLowerCase())
  const missing = def.fields.filter(f => !f.optional && !head.includes(f.label.toLowerCase()))
  if (missing.length) throw new Error(`The sheet has no column named: ${missing.map(f => f.label).join(', ')}`)
  const seen = new Set<string>()
  const out: UploadRow[] = []
  sheet.slice(1).forEach((line, i) => {
    if (!line.some(c => norm(c))) return
    const cells: Record<string, string> = {}
    const row: Record<string, string> = {}
    const errors: string[] = []
    for (const f of def.fields) {
      const at = head.indexOf(f.label.toLowerCase())
      const raw = at < 0 ? '' : f.kind === 'date' ? dateOf(line[at]) : norm(line[at])
      // Excel drops the zeros in front of a number, and the last digits of a long one.
      if (f.check === 'account' && typeof line[at] === 'number') errors.push(`${f.label} must be kept as text in Excel, or its zeros are lost`)
      cells[f.key] = raw
      row[f.key] = raw
      if (!raw) continue
      const lookup = (text: string) => s.masters[f.to!].find(r => r.name.toLowerCase() === text.toLowerCase() || r.id.toLowerCase() === text.toLowerCase()
        || (f.to === 'size' && sizeKey(r.name) === sizeKey(text)))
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
    const keyOf = (r: Record<string, string>) => def.unique.map(k => (r[k] ?? '').toLowerCase()).join('|')
    const existing = s.masters[key].find(r => keyOf(r) === keyOf(row))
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
