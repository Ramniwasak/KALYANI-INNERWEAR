import { useData } from '../api/store'
import { linesTotal, skuName, total } from '../domain/logic'
import { codeOf, label } from '../domain/masters'
import type { Lot, Pack, Sku, SkuQty, State } from '../domain/types'
import type { Col } from './DataTable'
import { showDate, showNum, type LabelData } from './kit'

/** Cells and columns used on more than one page. */
export const lotLabel = (s: State, l: Lot): LabelData => ({ code: l.id, lines: [`${codeOf(s, l)} ${skuName(s, l)}`, `${showNum(total(l.q))} pcs`] })
export const Code = ({ x }: { x: Sku }) => { const s = useData(); return <><b>{codeOf(s, x)}</b><small className="wrap">{skuName(s, x)}</small></> }
export const Codes = ({ lines }: { lines: SkuQty[] }) => lines.map((l, i) => <div key={i}><Code x={l} /></div>)
export const codesText = (s: State, lines: Sku[]) => lines.map(l => `${codeOf(s, l)} ${skuName(s, l)}`).join(', ')

/** Item code, article, colour and cup, each in its own column so each can be filtered and sorted. */
export const skuCols = <T extends Sku>(s: State): Col<T>[] => [
  { label: 'Item Code', val: x => codeOf(s, x) },
  { label: 'Article', val: x => label(s, 'article', x.article), filter: true },
  { label: 'Colour', val: x => label(s, 'fgColour', x.colour), filter: true },
  { label: 'Cup', val: x => label(s, 'cup', x.cup), filter: true },
]
/** One column for each size that any line has. */
export const sizeCols = <T extends { q: Record<string, number> }>(s: State, rows: T[]): Col<T>[] => [
  ...s.masters.size.filter(z => rows.some(r => r.q[z.id])).map((z): Col<T> => ({ label: z.name, num: true, sum: true, val: r => r.q[z.id] || null })),
  { label: 'Total', num: true, sum: true, val: r => total(r.q), cell: r => <b>{showNum(total(r.q))}</b> },
]
export const LOT_PLACE = { ready: 'Waiting for Cutted 1', cutted1: 'Cutted 1', cutted2: 'Cutted 2', vendor: 'Sent to vendor' } as const
export const PACK_PLACE = { unpack: 'Unpack store', branding: 'Branding', wip: 'WIP packing', packed: 'Packed', out: 'Main godown' } as const

export const lotCols = (s: State, rows: Lot[], extra: Col<Lot>[] = []): Col<Lot>[] => [
  { label: 'LOT', val: l => l.id }, { label: 'Date', val: l => l.since, date: true }, ...skuCols<Lot>(s), ...sizeCols(s, rows),
  { label: 'Shade', val: l => l.shade }, { label: 'Master code', val: l => l.person, filter: true }, { label: 'Table', val: l => label(s, 'table', l.table), filter: true }, ...extra,
]
export const packCols = (s: State, rows: Pack[]): Col<Pack>[] => [
  { label: 'Goods ID', val: p => p.id }, { label: 'Since', val: p => p.since, date: true }, { label: 'LOT', val: p => p.lot }, ...skuCols<Pack>(s), ...sizeCols(s, rows),
  { label: 'Vendor', val: p => label(s, 'vendor', p.vendor), filter: true }, { label: 'Type', val: p => (p.kind === 'fg' ? 'Imported' : 'Own'), filter: true },
]
export const linesPcs = (lines: SkuQty[]) => <>{showNum(linesTotal(lines))}</>
export const when = (iso?: string) => (iso ? showDate(iso) : '')
