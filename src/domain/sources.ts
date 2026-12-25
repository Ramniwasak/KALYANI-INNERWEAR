/** Turns the software's own entries into lines with the same columns as the ERP reports. */
import { today } from './actions'
import { sizeName, type Sources } from './godown'
import { sizeKey, type DataRow } from './formats'
import { bySize, toReceive, total, unitOf } from './logic'
import { codeOf, find, label, sizesOf } from './masters'
import type { Lot, Pack, Qty, Sku, State } from './types'

const skuCells = (s: State, x: Sku): DataRow => {
  const a = find(s, 'article', x.article)
  return {
    brand: label(s, 'brand', a?.brand), category: label(s, 'fgCategory', a?.category), code: codeOf(s, x), name: label(s, 'article', x.article),
    colour: label(s, 'fgColour', x.colour), cup: label(s, 'cup', x.cup) || null,
  }
}
const qtyCells = (s: State, q: Qty): DataRow => ({ ...bySize(s, q), qty: total(q) })

/** A cut plan is open until its lots are made. Lining stays with the main fabric of the same challan. */
export const openLines = (s: State) => s.plans.flatMap(p => {
  const main = p.type === 'MAIN' || s.plans.some(m => m.challan === p.challan && m.type === 'MAIN' && m.lines.some(l => !l.lots))
  return main ? p.lines.map((line, i) => ({ p, line, i })).filter(x => !x.line.lots) : []
})

const inlineRows = (s: State): DataRow[] => s.orders.filter(o => o.type === 'stitch').flatMap(o => o.lines.flatMap((l, i) => {
  const lot = s.lots.find(x => x.id === l.ref)!
  const row = (q: Qty, entry?: { id: string; date: string }): DataRow => ({
    ...skuCells(s, lot), shade: lot.shade || null, no: lot.id, vendor: label(s, 'vendor', o.vendor), issueNo: o.challanNo ?? o.id, date: o.date,
    ...qtyCells(s, q), entryNo: entry?.id ?? null, entryDate: entry?.date ?? null,
  })
  // Goods at gate, MR, QC or stock in have an EntryNo but are not in the unpack store yet.
  const entered = s.inwards.filter(x => x.order === o.id && x.line === i && ['mr', 'qc', 'stock'].includes(x.stage)).map(x => row(x.q, x))
  const left = toReceive(s, o, i)
  return total(left) > 0 ? [row(left), ...entered] : entered
}))

export const softwareSources = (s: State): Sources => {
  const challanOf = (lot: Lot) => s.challans.find(c => c.id === s.plans.find(p => p.id === lot.plan)?.challan)
  const at = (loc: Lot['loc']) => s.lots.filter(l => l.loc === loc)
  const cutted2 = new Map<string, { sku: Sku; q: Qty }>()
  for (const l of at('cutted2')) {
    const k = codeOf(s, l)
    const have = cutted2.get(k) ?? { sku: l, q: {} }
    for (const [size, n] of Object.entries(l.q)) have.q = { ...have.q, [size]: (have.q[size] ?? 0) + n }
    cutted2.set(k, have)
  }
  return {
    'fabric-issue': s.challans.filter(c => c.issuedOn && !c.plannedOn).flatMap(c => c.lines.map(l => ({ no: c.id, date: c.issuedOn!, ...skuCells(s, l), ...qtyCells(s, l.q) }))),
    'cut-plan': openLines(s).map(({ p, line }) => ({
      issueNo: p.challan, issueDate: s.challans.find(c => c.id === p.challan)!.issuedOn!, no: p.id, challanDate: p.date, date: p.date, fabric: label(s, 'item', p.fabric), layer: `Layer ${p.layer}`,
      ...skuCells(s, line), ...qtyCells(s, line.q), table: label(s, 'table', p.table), fabricType: p.type,
    })),
    'lot-making': at('ready').map(l => ({
      issueNo: challanOf(l)?.id ?? null, issueDate: challanOf(l)?.issuedOn ?? null, date: l.date, planNo: l.plan, challanDate: s.plans.find(p => p.id === l.plan)?.date ?? null, no: l.id, master: l.person,
      ...skuCells(s, l), ...qtyCells(s, l.q),
    })),
    'cutted-1': at('cutted1').map(l => ({ ...skuCells(s, l), issueNo: challanOf(l)?.id ?? null, date: l.date, master: l.person, shade: l.shade || null, no: l.id, ...qtyCells(s, l.q), rack: l.rack, dyeOrder: null, dyeDate: null })),
    'cutted-2': [...cutted2.values()].map(x => ({ ...skuCells(s, x.sku), ...qtyCells(s, x.q) })),
    'vendor-inline': inlineRows(s),
    stock: s.rolls.filter(r => r.bal > 0).map(r => {
      const item = find(s, 'item', r.item), i = s.inwards.find(x => x.id === r.inward)
      return {
        code: item?.id.toUpperCase() ?? null, name: item?.name ?? null, category: label(s, 'category', item?.category), colour: label(s, 'colour', item?.colour) || null, no: r.id, qty: r.bal, unit: unitOf(s, r.item),
        gsm: r.gsm || null, width: r.width || null, dyeShade: r.dyeShade || null, cutShade: r.cutShade || null, thread: null, reserve: r.reserve || null,
        reason: i?.decision === 'negotiated' ? (i.note ?? null) : null, warehouse: label(s, 'warehouse', r.warehouse), bin: label(s, 'bin', r.bin), remarks: r.remarks || null,
        qcNo: i?.qcNo ?? null, qcDate: i?.qcDate ?? null, mrNo: i?.mrNo ?? null, date: i?.mrDate ?? r.date, vendor: label(s, 'vendor', r.vendor), dyeRemarks: null,
      }
    }),
    shortage: baseRows(s),
  }
}

/** One line for every item code and size, with MSL and the stock from Unpack to Dispatch. */
const baseRows = (s: State): DataRow[] => {
  const packed = (sku: Sku, size: string, locs: Pack['loc'][]) => s.packs.filter(p => locs.includes(p.loc) && p.article === sku.article && p.colour === sku.colour && p.cup === sku.cup).reduce((n, p) => n + (p.q[size] ?? 0), 0)
  return s.masters.itemCode.flatMap(c => sizesOf(s, c.article).map((size): DataRow => {
    const sku = { article: c.article, colour: c.colour, cup: c.cup }
    const entry = s.masters.msl.find(m => m.code === c.id && m.size === size)
    const msl = entry ? Number(entry.msl) : 0
    const g = s.godown.find(x => x.code === c.id && x.size === size)
    return {
      ...skuCells(s, sku), size: sizeName(sizeKey(label(s, 'size', size)), !c.cup),
      dispatchMsl: entry ? msl : null, dispatch: g?.dispatch ?? 0, pending: g?.pendingOrder ?? 0, dispatchShort: null, mainToDispatch: 0, mainMsl: msl, main: g?.main ?? 0, mainShort: 0,
      directToDispatch: 0, toMain: 0, wip: packed(sku, size, ['wip', 'packed']), wipShort: 0, fromUnpack: 0, unpackMsl: msl, unpack: packed(sku, size, ['unpack', 'branding']), unpackShort: 0,
      urgent: 0, inlineMsl: msl * 1.5, inline: 0, inlineShort: 0, fromCutted: 0, cutted: 0, cutInline: 0, cutNow: 0,
    }
  }))
}

export const daysSince = (date: string): number => Math.round((Date.parse(today()) - Date.parse(date)) / 86400000)
