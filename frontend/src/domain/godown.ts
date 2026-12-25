/** The All godown report and Total cut inline. The same sums run on the software's own entries and on ERP files. */
import { isLining } from './files'
import { isSize, sizeKey, type DataRow, type FileKind } from './formats'

/** Report lines by kind, from the software or from files. A missing kind was not loaded. */
export type Sources = Partial<Record<FileKind, DataRow[]>>

/** Choices that are not finally decided, so each can be switched on the report itself. */
export interface Rules {
  /** Leave out brands that the shortage report does not have. */
  onlyReportBrands: boolean
  /** Count lining fabric (ASTER) in the cut plan as pieces. */
  countLining: boolean
  /** Bags with a gate EntryNo still count as Inline. */
  countEntered: boolean
  /** Fill the seven empty columns with the proposed calculation. */
  proposed: boolean
}
export const DEFAULT_RULES: Rules = { onlyReportBrands: true, countLining: false, countEntered: true, proposed: false }

/** The columns that are 0 in the ERP report. */
export const PROPOSED = ['directToDispatch', 'toMain', 'wipShort', 'fromUnpack', 'urgent', 'fromCutted', 'cutNow'] as const

const num = (v: unknown) => Number(v ?? 0)

/** Passes what one stage cannot give to the stage before it. What is short at the end is Cut_Now. Minus stock counts as 0. */
export const cascade = (r: DataRow): Record<(typeof PROPOSED)[number], number> => {
  const stock = (k: string) => Math.max(0, num(r[k]))
  const up = (n: number) => Math.max(0, n)
  const short = up(num(r.dispatchMsl) + num(r.pending) - num(r.dispatch))
  const given = Math.min(short, stock('main'))
  const direct = Math.min(short - given, stock('wip'))
  const mainNeed = up(num(r.mainMsl) - (stock('main') - given))
  const toMain = Math.min(mainNeed, stock('wip') - direct)
  const wipShort = short - given - direct + (mainNeed - toMain)
  const fromUnpack = Math.min(wipShort, stock('unpack'))
  const open = wipShort - fromUnpack
  const urgent = Math.min(open, stock('inline'))
  const unpackNeed = open + up(num(r.unpackMsl) - (stock('unpack') - fromUnpack))
  const inlineGives = Math.min(unpackNeed, stock('inline'))
  const inlineNeed = unpackNeed - inlineGives + up(num(r.inlineMsl) - (stock('inline') - inlineGives))
  const fromCutted = Math.min(inlineNeed, stock('cutted'))
  // Half pieces come from Inline MSL = 1.5 x MSL.
  const cutNow = Math.ceil(up(inlineNeed - fromCutted - stock('cutInline')))
  return { directToDispatch: direct, toMain, wipShort, fromUnpack, urgent, fromCutted, cutNow }
}

const CUTTING: [FileKind, string][] = [['fabric-issue', 'Fabric issue'], ['cut-plan', 'Cut plan'], ['lot-making', 'Lot making']]

export const cutInlineRows = (src: Sources, rules: Rules): DataRow[] =>
  CUTTING.flatMap(([kind, stage]) => (src[kind] ?? []).filter(r => rules.countLining || !isLining(r)).map(r => ({ ...r, stage })))

export interface Match { column: string; file: number; worked: number; lines: number; same: number }
export interface GodownResult {
  rows: DataRow[]
  /** Brands left out by the rule, with their pieces. */
  leftOut: { brand: string; pcs: number }[]
  /** Item codes that have stock but are not in the shortage report. */
  extraCodes: number
  /** Against the ERP's own columns, only for the kinds that are loaded. */
  match: Match[]
}

const PARTS: { key: 'cutInline' | 'cutted' | 'inline'; label: string; kinds: FileKind[] }[] = [
  { key: 'cutInline', label: 'Cutting_Inline', kinds: ['fabric-issue', 'cut-plan', 'lot-making'] },
  { key: 'cutted', label: 'Cutted_1+2', kinds: ['cutted-1', 'cutted-2'] },
  { key: 'inline', label: 'Inline_Stock', kinds: ['vendor-inline'] },
]
export const GODOWN_KINDS = PARTS.flatMap(p => p.kinds)

export const allGodown = (src: Sources, rules: Rules): GodownResult => {
  const base = src.shortage ?? []
  const keyOf = (code: unknown, size: string) => `${String(code).toUpperCase()}|${size}`
  // Two lines can be the same size (XXL and 2XL). Stock goes on the first one only, so it is not counted twice.
  const at = new Map<string, DataRow>()
  const rows = base.map(r => {
    const row = { ...r }
    const k = keyOf(r.code, sizeKey(String(r.size ?? '')))
    if (!at.has(k)) at.set(k, row)
    return row
  })
  const brands = new Set(base.map(r => r.brand))
  const codes = new Set(base.map(r => String(r.code).toUpperCase()))
  const codesLetters = new Set(base.filter(r => /[A-Z]/i.test(String(r.size))).map(r => String(r.code).toUpperCase()))
  const leftOut = new Map<string, number>()
  const extra = new Set<string>()
  const match: Match[] = []

  for (const part of PARTS) {
    const loaded = part.kinds.filter(k => src[k])
    // Without all its files a column cannot be worked out, so the value of the shortage report stays.
    if (loaded.length < part.kinds.length) continue
    const old = rows.map(r => num(r[part.key]))
    for (const r of rows) r[part.key] = 0
    for (const line of part.kinds.flatMap(k => src[k]!)) {
      if (!rules.countLining && isLining(line)) continue
      if (!rules.countEntered && part.key === 'inline' && line.entryNo) continue
      const code = String(line.code).toUpperCase()
      if (base.length && rules.onlyReportBrands && !brands.has(line.brand) && !codes.has(code)) {
        leftOut.set(String(line.brand), (leftOut.get(String(line.brand)) ?? 0) + num(line.qty))
        continue
      }
      if (!codes.has(code)) extra.add(code)
      for (const [size, v] of Object.entries(line)) {
        if (!isSize(size) || !v) continue
        const k = keyOf(code, size)
        let row = at.get(k)
        if (!row) {
          row = blankRow(line, size, codesLetters.has(code) || !line.cup)
          at.set(k, row); rows.push(row); old.push(0)
        }
        row[part.key] = num(row[part.key]) + num(v)
      }
    }
    if (base.length) match.push({
      column: part.label, file: old.reduce((a, b) => a + b, 0), worked: rows.reduce((a, r) => a + num(r[part.key]), 0),
      lines: rows.filter((r, i) => old[i] || num(r[part.key])).length, same: rows.filter((r, i) => old[i] && old[i] === num(r[part.key])).length,
    })
  }
  for (const r of rows) {
    const msl = num(r.dispatchMsl)
    if (r.dispatchMsl !== null) {
      r.dispatchShort = msl + num(r.pending) - num(r.dispatch)
      r.mainToDispatch = Math.max(0, Math.min(num(r.dispatchShort), num(r.main)))
    }
    r.mainShort = num(r.mainMsl) - num(r.main)
    r.unpackShort = num(r.unpackMsl) - num(r.unpack)
    r.inlineShort = num(r.inlineMsl) - num(r.inline)
    if (rules.proposed) Object.assign(r, cascade(r))
  }
  return { rows, leftOut: [...leftOut].map(([brand, pcs]) => ({ brand, pcs })), extraCodes: extra.size, match }
}

const LETTERS: Record<string, string> = { s32: 'S', s34: 'M', s36: 'L', s38: 'XL', s40: 'XXL', s42: '3XL', s44: '4XL', s46: '5XL' }
/** Articles with a cup are sold by number, others by letter. */
export const sizeName = (size: string, letters: boolean) => (letters && LETTERS[size]) || size.slice(1)

const blankRow = (line: DataRow, size: string, letters: boolean): DataRow => ({
  brand: line.brand, category: line.category, code: line.code, name: line.name, colour: line.colour, cup: line.cup, size: sizeName(size, letters),
  dispatchMsl: null, dispatch: 0, pending: 0, dispatchShort: null, mainToDispatch: 0, mainMsl: 0, main: 0, mainShort: 0, directToDispatch: 0, toMain: 0, wip: 0, wipShort: 0,
  fromUnpack: 0, unpackMsl: 0, unpack: 0, unpackShort: 0, urgent: 0, inlineMsl: 0, inline: 0, inlineShort: 0, fromCutted: 0, cutted: 0, cutInline: 0, cutNow: 0,
})
export { blankRow }

/** Lots that are in more than one report at the same time. */
export const lotsInTwoPlaces = (src: Sources): string[] => {
  const seen = new Map<string, Set<FileKind>>()
  for (const kind of ['lot-making', 'cutted-1', 'vendor-inline'] as const)
    for (const r of src[kind] ?? []) if (r.no) seen.set(String(r.no), (seen.get(String(r.no)) ?? new Set()).add(kind))
  return [...seen].filter(([, k]) => k.size > 1).map(([lot]) => lot)
}
