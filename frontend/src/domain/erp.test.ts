import { describe, expect, it } from 'vitest'
import { parseCsv, readSheet } from './files'
import { FORMATS, sizeKey, type DataRow, type FileKind } from './formats'
import { allGodown, cascade, DEFAULT_RULES, type Sources } from './godown'

const base = (x: DataRow = {}): DataRow => ({ brand: 'B1', category: 'C', code: 'X1', name: 'N', colour: 'BLACK', cup: 'B', size: '32', dispatchMsl: 40, dispatch: 20, pending: 10, dispatchShort: 0, mainMsl: 40, main: 15, wip: 0, unpackMsl: 40, unpack: 5, inlineMsl: 60, inline: 50, cutted: 7, cutInline: 9, ...x })
const run = (src: Sources, rules = {}) => allGodown(src, { ...DEFAULT_RULES, ...rules })

describe('all godown report', () => {
  it('uses the shortage formulas of the Excel sheet', () => {
    expect(run({ shortage: [base()] }).rows[0]).toMatchObject({ dispatchShort: 30, mainToDispatch: 15, mainShort: 25, unpackShort: 35, inlineShort: 10, inline: 50, cutted: 7, cutInline: 9 })
    expect(run({ shortage: [base({ dispatchMsl: null, dispatchShort: null })] }).rows[0].dispatchShort).toBeNull()
  })

  it('works out a column only when all its files are there', () => {
    const line = { brand: 'B1', code: 'x1', cup: 'B', s32: 12, qty: 12 }
    expect(run({ shortage: [base()], 'cutted-1': [line] }).rows[0].cutted).toBe(7)
    expect(run({ shortage: [base()], 'cutted-1': [line], 'cutted-2': [line] }).rows[0].cutted).toBe(24)
  })

  it('follows the rules for brand, lining and EntryNo', () => {
    const src: Sources = {
      shortage: [base()], 'fabric-issue': [], 'lot-making': [],
      'cut-plan': [{ brand: 'B1', code: 'X1', fabricType: 'MAIN', s32: 10, qty: 10 }, { brand: 'B1', code: 'X1', fabricType: 'ASTER', s32: 10, qty: 10 }],
      'vendor-inline': [{ brand: 'B1', code: 'X1', s32: 5, qty: 5 }, { brand: 'B1', code: 'X1', s32: 3, qty: 3, entryNo: 'G1' }, { brand: 'Other', code: 'Z9', s32: 100, qty: 100 }],
    }
    const a = run(src)
    expect(a.rows).toHaveLength(1)
    expect(a.rows[0]).toMatchObject({ cutInline: 10, inline: 8 })
    expect(a.leftOut).toEqual([{ brand: 'Other', pcs: 100 }])
    expect(a.match.map(m => m.column)).toEqual(['Cutting_Inline', 'Inline_Stock'])
    expect(run(src, { countLining: true }).rows[0].cutInline).toBe(20)
    expect(run(src, { countEntered: false }).rows[0].inline).toBe(5)
    expect(run(src, { onlyReportBrands: false }).rows).toHaveLength(2)
  })

  it('counts stock once when a size is written in two ways', () => {
    const rows = run({ shortage: [base({ size: 'XXL', cup: null }), base({ size: '2XL', cup: null })], 'vendor-inline': [{ brand: 'B1', code: 'X1', s40: 30, qty: 30 }] }).rows
    expect(rows.map(r => r.inline)).toEqual([30, 0])
  })

  it('proposed calculation takes from the nearest stage and covers the full need', () => {
    // Dispatch needs 30: main gives 15, WIP gives 15. Main then needs 40: WIP has 5 left.
    expect(cascade(base({ wip: 20 }))).toEqual({ directToDispatch: 15, toMain: 5, wipShort: 35, fromUnpack: 5, urgent: 30, fromCutted: 7, cutNow: 64 })
    // Needs of dispatch, main, unpack and inline = stock of all stages + Cut_Now
    expect(30 + 40 + 40 + 60).toBe(15 + 20 + 5 + 50 + 7 + 9 + 64)
    expect(cascade(base({ dispatch: 500, main: 500, unpack: 500, inline: 500 })).cutNow).toBe(0)
    expect(cascade(base({ main: -10, wip: -5 })).toMain).toBe(0)
  })
})

describe('ERP files', () => {
  const sheet = (kind: FileKind, rows: Record<string, unknown>[]) => {
    const { columns } = FORMATS.find(x => x.kind === kind)!
    return [['', ...columns.map(c => c.label)], ...rows.map(r => ['', ...columns.map(c => r[c.key] ?? null)])]
  }

  it('knows every report by its column names', () => {
    for (const x of FORMATS) expect(readSheet('a.xlsx', sheet(x.kind, [{ code: 'X1', no: 'N1', name: 'N', size: '32' }]), '2026-01-01').kind).toBe(x.kind)
    expect(() => readSheet('a.xlsx', [['Name', 'Phone'], ['A', 1]], '2026-01-01')).toThrow(/column names/)
  })

  it('reads sizes and dates, and finds problems', () => {
    const got = readSheet('v.csv', sheet('vendor-inline', [
      { code: 1234, brand: 'B1', no: 'N-1', date: '05-01-2026', s32: '1,200', qty: '1200' },
      { code: 'X1', brand: 'B1', no: 'N-1', date: new Date('2026-06-20'), s36: 5, qty: 6, entryNo: 'G1' },
      { date: 'Total Qty', s32: 1200, s36: 0, qty: 1206 },
    ]), '2026-07-31')
    expect(got.rows).toHaveLength(2)
    expect(got.rows[0]).toMatchObject({ code: '1234', date: '2026-01-05', s32: 1200, qty: 1200 })
    expect(got.rows[1].date).toBe('2026-06-20')
    expect(got.problems.join(' ')).toMatch(/says 0 for 36\/L.*add up to 5.*sizes do not add up.*repeated Bag No.*EntryNo.*180 days/)
  })

  it('reads CSV with quotes, and all spellings of a size', () => {
    expect(parseCsv('a,"b, ""c"""\r\n1,\r\n')).toEqual([['a', 'b, "c"'], ['1', '']])
    expect(['32/S', 'S', 'Size32', '32', '40/2XL', '2XL', 'XXL', '4X'].map(sizeKey)).toEqual(['s32', 's32', 's32', 's32', 's40', 's40', 's40', 's44'])
  })
})
