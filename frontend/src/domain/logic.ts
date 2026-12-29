import { sizeKey } from './formats'
import { find, label } from './masters'
import { NO_SIZE, type FlowType, type Order, type OrderLine, type Pack, type Qty, type Sku, type SkuQty, type State } from './types'

export const total = (q: Qty | undefined): number => round(Object.values(q ?? {}).reduce((a, b) => a + b, 0))
export const round = (n: number): number => Math.round(n * 100) / 100
export const loose = (n: number): Qty => ({ [NO_SIZE]: n })

export const combine = (a: Qty, b: Qty, sign: 1 | -1 = 1): Qty => {
  const out: Qty = { ...a }
  for (const k of Object.keys(b)) out[k] = round((out[k] ?? 0) + sign * b[k])
  return out
}
export const clean = (q: Qty): Qty => Object.fromEntries(Object.entries(q).filter(([, n]) => n > 0))
/** true if every size of `part` is available in `whole` */
export const fits = (part: Qty, whole: Qty): boolean => Object.entries(part).every(([k, n]) => n <= round(whole[k] ?? 0))

export const FLOW: Record<FlowType, string> = {
  raw: 'Raw material', job: 'Job work', stitch: 'Stitching', fg: 'Finished goods purchase',
}
export const ORDER_NAME: Record<FlowType, string> = {
  raw: 'P.O.', job: 'Subcontracting order', stitch: 'Stitching order', fg: 'FG purchase',
}

export const days = (from: string, to: string): number => Math.round((Date.parse(to) - Date.parse(from)) / 86400000)

export const unitOf = (s: State, item: string): string => label(s, 'unit', find(s, 'item', item)?.unit)

/** What an order line is for, in words. */
export const lineName = (s: State, type: FlowType, l: OrderLine): string => {
  if (type === 'raw' || type === 'job') return label(s, 'item', l.ref)
  if (type === 'fg') return skuName(s, { article: l.ref, colour: l.colour ?? '', cup: l.cup ?? '' })
  const lot = s.lots.find(x => x.id === l.ref)
  return lot ? `${lot.id} · ${skuName(s, lot)}` : l.ref
}
export const lineUnit = (s: State, type: FlowType, l: OrderLine): string => (type === 'raw' || type === 'job' ? unitOf(s, l.ref) : 'pcs')

export const skuName = (s: State, x: Sku): string =>
  [label(s, 'article', x.article), label(s, 'fgColour', x.colour), x.cup && `cup ${label(s, 'cup', x.cup)}`].filter(Boolean).join(', ')

/** Quantity the vendor has not yet dispatched. */
export const toDispatch = (o: Order, line: number): Qty =>
  o.dispatches.filter(d => d.line === line).reduce((q, d) => combine(q, d.q, -1), o.lines[line].q)

/** Quantity that is still to come to us. Goods sent back on a debit note count as still to come. */
export const toReceive = (s: State, o: Order, line: number): Qty =>
  s.inwards.filter(i => i.order === o.id && i.line === line && i.decision !== 'debit').reduce((q, i) => combine(q, i.q, -1), o.lines[line].q)

export interface Need { item: string; qty: number; stock: number; bins: string }

export const stockOf = (s: State, item: string): number => round(s.rolls.filter(r => r.item === item).reduce((n, r) => n + r.bal, 0))

const withStock = (s: State, need: Map<string, number>): Need[] =>
  [...need].map(([item, qty]) => ({
    item, qty: round(qty), stock: stockOf(s, item),
    bins: [...new Set(s.rolls.filter(r => r.item === item && r.bal > 0).map(r => `${label(s, 'warehouse', r.warehouse)} / ${label(s, 'bin', r.bin)}`))].join(', '),
  }))

/** Material needed for some lots, from the BOM for material issue (M10). */
export const materialForLots = (s: State, lotIds: string[]): Need[] => {
  const need = new Map<string, number>()
  for (const lot of s.lots.filter(l => lotIds.includes(l.id)))
    for (const b of s.masters.bomMaterial.filter(r => r.article === lot.article))
      need.set(b.item, (need.get(b.item) ?? 0) + Number(b.perPc) * total(lot.q))
  return withStock(s, need)
}

/** Material to send for job work, from the subcontracting BOM (M12). */
export const materialForJob = (s: State, output: string, qty: number): Need[] =>
  withStock(s, new Map(s.masters.bomJob.filter(r => r.output === output).map(r => [r.input, Number(r.perUnit) * qty])))

/** Pieces of each article that the main fabric is enough for, when every article gets the same pieces (M9). */
export const piecesFromFabric = (s: State, articles: string[], rolls: { item: string; qty: number }[]): number => {
  const need = new Map<string, number>()
  for (const a of articles) for (const b of s.masters.bomFabric) if (b.article === a && b.type === 'MAIN') need.set(b.item, (need.get(b.item) ?? 0) + Number(b.perPc))
  const each = [...need].filter(([, n]) => n > 0).map(([item, n]) => Math.floor(round(rolls.filter(r => r.item === item).reduce((x, r) => x + r.qty, 0) / n)))
  return each.length ? Math.min(...each) : 0
}
export const linesTotal = (lines: SkuQty[]): number => lines.reduce((n, l) => n + total(l.q), 0)

/** Quantity with the size keys used in the reports: { s32: 40 }. */
export const bySize = (s: State, q: Qty): Qty => Object.fromEntries(Object.entries(q).map(([id, n]) => [sizeKey(label(s, 'size', id)), n]))

/** Splits pieces over the sizes of an article by the ratio in the fabric cut plan master (M11). */
export const splitBySize = (s: State, article: string, pcs: number): Qty => {
  const ratios = s.masters.cutRatio.filter(r => r.article === article && Number(r.ratio) > 0)
  const sum = ratios.reduce((n, r) => n + Number(r.ratio), 0)
  if (!sum) return {}
  const parts = ratios.map(r => ({ size: r.size, exact: (pcs * Number(r.ratio)) / sum }))
  const out: Qty = Object.fromEntries(parts.map(p => [p.size, Math.floor(p.exact)]))
  let left = pcs - total(out)
  for (const p of [...parts].sort((a, b) => (b.exact % 1) - (a.exact % 1))) if (left-- > 0) out[p.size]++
  return out
}

/** Material lying with vendors: sent, minus what the goods they gave back have used. */
export const vendorMaterial = (s: State) => {
  const rows = new Map<string, { vendor: string; item: string; sent: number; used: number }>()
  const at = (vendor: string, item: string) => {
    const k = `${vendor}|${item}`
    if (!rows.has(k)) rows.set(k, { vendor, item, sent: 0, used: 0 })
    return rows.get(k)!
  }
  for (const i of s.issues) if (i.vendor) at(i.vendor, i.item).sent += i.qty
  for (const i of s.inwards) {
    if (i.stage === 'mr') continue
    const line = s.orders.find(o => o.id === i.order)?.lines[i.line]
    if (!line) continue
    if (i.type === 'job') for (const b of s.masters.bomJob.filter(r => r.output === line.ref)) at(i.vendor, b.input).used += Number(b.perUnit) * total(i.q)
    if (i.type === 'stitch') {
      const lot = s.lots.find(l => l.id === line.ref)
      for (const b of s.masters.bomMaterial.filter(r => r.article === lot?.article)) at(i.vendor, b.item).used += Number(b.perPc) * total(i.q)
    }
  }
  return [...rows.values()].map(r => ({ ...r, sent: round(r.sent), used: round(r.used), balance: round(r.sent - r.used) }))
}

export const packGap = (p: Pack): number | null => (p.received ? total(p.q) - total(p.received) : null)
