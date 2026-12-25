/** Reads the ERP's Excel and CSV reports. Nothing here sends data anywhere. */
import { FORMATS, isDate, isSize, type Column, type DataRow, type FileFormat, type FileKind } from './formats'

export interface LoadedFile {
  kind: FileKind
  fileName: string
  loadedAt: string
  rows: DataRow[]
  problems: string[]
}
export type Files = Partial<Record<FileKind, LoadedFile>>

export const parseCsv = (text: string): string[][] => {
  const rows: string[][] = []
  let row: string[] = [], cell = '', quoted = false
  const src = text.replace(/^\uFEFF/, '')
  for (let i = 0; i < src.length; i++) {
    const c = src[i]
    if (quoted) {
      if (c !== '"') cell += c
      else if (src[i + 1] === '"') { cell += '"'; i++ } else quoted = false
    } else if (c === '"') quoted = true
    else if (c === ',') { row.push(cell); cell = '' }
    else if (c === '\n') { row.push(cell.replace(/\r$/, '')); rows.push(row); row = []; cell = '' }
    else cell += c
  }
  if (cell || row.length) { row.push(cell.replace(/\r$/, '')); rows.push(row) }
  return rows
}

const text = (v: unknown): string => (v === null || v === undefined ? '' : v instanceof Date ? v.toISOString().slice(0, 10) : String(v).trim())
const squash = (v: unknown) => text(v).toLowerCase().replace(/\s+/g, ' ')

const day = (v: unknown): string | null => {
  const t = text(v)
  if (!t) return null
  const m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/.exec(t)
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : t
}
const number = (v: unknown): number | null => {
  const t = text(v).replace(/,/g, '')
  return t === '' || Number.isNaN(Number(t)) ? null : Number(t)
}

/** Finds which report a sheet is, by its column names. */
export const recognise = (sheet: unknown[][]): { format: FileFormat; header: number; at: Map<string, number> } | undefined => {
  let best: { format: FileFormat; header: number; at: Map<string, number> } | undefined
  sheet.slice(0, 10).forEach((line, header) => {
    const head = line.map(squash)
    for (const format of FORMATS) {
      const at = new Map<string, number>()
      for (const c of format.columns) {
        const i = head.indexOf(squash(c.label))
        if (i >= 0) at.set(c.key, i)
      }
      // Some reports hold all columns of another one, so the one with the most known columns wins.
      if (at.size / format.columns.length >= 0.8 && (!best || at.size > best.at.size)) best = { format, header, at }
    }
  })
  return best
}

const n = (x: number) => x.toLocaleString('en-IN', { maximumFractionDigits: 2 })
const pcs = (rows: DataRow[]) => rows.reduce((a, r) => a + Number(r.qty ?? 0), 0)

const repeats = (rows: DataRow[], key: string) => {
  const seen = new Map<string, number>()
  for (const r of rows) if (r[key]) seen.set(String(r[key]), (seen.get(String(r[key])) ?? 0) + 1)
  return rows.filter(r => (seen.get(String(r[key])) ?? 0) > 1).length
}

const findProblems = (f: FileFormat, rows: DataRow[], totalLine: DataRow | undefined, today: string): string[] => {
  const out: string[] = []
  const sizeCols = f.columns.filter(c => isSize(c.key))
  if (totalLine) {
    const wrong = f.columns.filter(c => c.sum && totalLine[c.key] !== null && Number(totalLine[c.key]) !== rows.reduce((a, r) => a + Number(r[c.key] ?? 0), 0))
    for (const c of wrong) out.push(`The total line says ${n(Number(totalLine[c.key]))} for ${c.label}, but the lines add up to ${n(rows.reduce((a, r) => a + Number(r[c.key] ?? 0), 0))}.`)
  }
  if (sizeCols.length) {
    const wrong = rows.filter(r => sizeCols.reduce((a, c) => a + Number(r[c.key] ?? 0), 0) !== Number(r.qty ?? 0)).length
    if (wrong) out.push(`${n(wrong)} lines where the sizes do not add up to the total.`)
  }
  if (f.kind === 'lot-making' || f.kind === 'cutted-1' || f.kind === 'vendor-inline' || f.kind === 'stock') {
    const again = repeats(rows, 'no')
    if (again) out.push(`${n(again)} lines have a repeated ${f.columns.find(c => c.key === 'no')!.label}.`)
  }
  if (f.kind === 'stock') {
    const minus = rows.filter(r => Number(r.qty) < 0).length
    if (minus) out.push(`${n(minus)} lines have minus quantity.`)
    const units = [...new Set(rows.map(r => String(r.unit ?? '')).filter(Boolean))].sort()
    const base = (u: string) => u.toUpperCase().replace(/S$/, '')
    const twice = units.filter(u => units.some(v => v !== u && base(v) === base(u)))
    if (twice.length) out.push(`The same unit is written in different ways: ${twice.join(', ')}.`)
  }
  if (f.kind === 'cut-plan') {
    const lining = rows.filter(isLining)
    if (lining.length) out.push(`${n(lining.length)} lines (${n(pcs(lining))} pcs) are not MAIN fabric. They are not counted as pieces, unless you change the rule.`)
  }
  if (f.kind === 'vendor-inline') {
    const back = rows.filter(r => r.entryNo)
    if (back.length) out.push(`${n(back.length)} bags (${n(pcs(back))} pcs) have a gate EntryNo but still show with the vendor.`)
    const old = new Map<string, DataRow[]>()
    for (const r of rows) if (r.date && (Date.parse(today) - Date.parse(String(r.date))) / 86400000 > 180) old.set(String(r.brand), [...(old.get(String(r.brand)) ?? []), r])
    for (const [brand, list] of old) out.push(`${brand}: ${n(list.length)} bags (${n(pcs(list))} pcs) are with vendors for more than 180 days.`)
  }
  if (f.kind === 'shortage') {
    const blank = rows.filter(r => r.dispatchMsl === null).length
    if (blank) out.push(`${n(blank)} lines have no MSL.`)
    for (const [key, name] of [['dispatch', 'Dispatch Stock'], ['main', 'Main_Godown_Stock'], ['wip', 'WIP_Stock']]) {
      const minus = rows.filter(r => Number(r[key]) < 0).length
      if (minus) out.push(`${n(minus)} lines have minus ${name}.`)
    }
  }
  return out
}

/** Lining (ASTER) and any other fabric that is not the main one. */
export const isLining = (r: DataRow) => !!r.fabricType && String(r.fabricType).toUpperCase() !== 'MAIN'

export const readSheet = (fileName: string, sheet: unknown[][], today: string): LoadedFile => {
  const hit = recognise(sheet)
  if (!hit) throw new Error(`${fileName}: the column names do not match any of the ${FORMATS.length} reports.`)
  const { format: f, header, at } = hit
  const convert = (line: unknown[]): DataRow => Object.fromEntries(f.columns.map((c: Column) => {
    const v = at.has(c.key) ? line[at.get(c.key)!] : null
    return [c.key, c.num ? number(v) : isDate(c.key) ? day(v) : text(v) || null]
  }))
  const rows: DataRow[] = []
  let totalLine: DataRow | undefined
  for (const line of sheet.slice(header + 1)) {
    if (!line.some(v => text(v))) continue
    if (line.some(v => /^total ?qty$/i.test(text(v)))) totalLine = convert(line)
    else rows.push(convert(line))
  }
  if (!rows.length) throw new Error(`${fileName}: there are no lines in this file.`)
  return { kind: f.kind, fileName, loadedAt: new Date().toISOString(), rows, problems: findProblems(f, rows, totalLine, today) }
}
