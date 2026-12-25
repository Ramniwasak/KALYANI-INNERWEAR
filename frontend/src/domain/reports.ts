import { today } from './actions'
import { format, type Cell, type Column, type DataRow, type FileKind } from './formats'
import { allGodown, cutInlineRows, DEFAULT_RULES } from './godown'
import { days, FLOW, lineName, lineUnit, round, stockOf, toReceive, total, unitOf, vendorMaterial } from './logic'
import { codeOf, fieldText, label, MASTERS } from './masters'
import { daysSince, softwareSources } from './sources'
import type { FlowType, Inward, State } from './types'

export type { Cell, Column }
export type ReportRow = DataRow
export interface Report {
  id: string
  name: string
  about: string
  /** triangle = report, circle = report joined from other reports (same shapes as the workflow diagram) */
  shape: 'triangle' | 'circle'
  group: 'Purchase and receiving' | 'Job work' | 'Fabric and cutting' | 'Stitching vendor' | 'Stock and godown'
  columns: Column[]
  rows: (s: State) => ReportRow[]
  /** The ERP file that can be shown in this report. */
  file?: FileKind
}

const t = (key: string, label: string): Column => ({ key, label })
const f = (key: string, label: string): Column => ({ key, label, filter: true })
const d = (key: string, label: string): Column => ({ key, label, date: true })
const n = (key: string, label: string): Column => ({ key, label, num: true, sum: true })
/** A number that must not be added up, such as days. */
const x = (key: string, label: string): Column => ({ key, label, num: true })
const DAYS: Column = { key: 'days', label: 'Days', num: true, added: true }
const wait = (since: string) => days(since, today())

const inwardBase = (s: State, i: Inward): ReportRow => {
  const l = s.orders.find(o => o.id === i.order)!.lines[i.line]
  return {
    id: i.id, type: FLOW[i.type], vendor: label(s, 'vendor', i.vendor), order: i.order, goods: lineName(s, i.type, l),
    qty: total(i.q), unit: lineUnit(s, i.type, l), date: i.date, since: i.since, waiting: wait(i.since),
  }
}

export const STEP_PENDING = { mr: 'MR pending', qc: 'QC pending', approval: 'Approval pending', stock: 'Stock in pending' } as const

const orderPending = (s: State, type: FlowType): ReportRow[] =>
  s.orders.filter(o => o.type === type && o.status === 'sent').flatMap(o => o.lines.map((l, i) => {
    const left = total(toReceive(s, o, i))
    return {
      id: o.id, vendor: label(s, 'vendor', o.vendor), goods: lineName(s, type, l), forArticle: label(s, 'article', l.article), qty: total(l.q),
      received: round(total(l.q) - left), left, unit: lineUnit(s, type, l), date: o.date, due: o.due, late: Math.max(0, wait(o.due)),
      status: { new: 'Not accepted yet', accepted: 'Accept', rejected: 'Reject', process: 'Process', done: 'Done' }[o.vendorStatus],
    }
  })).filter(r => r.left > 0)

export const withDays = (rows: DataRow[]): DataRow[] => rows.map(r => (r.date ? { ...r, days: daysSince(String(r.date)) } : r))

/** A report with the columns of an ERP file. Days is added by us, for goods that are waiting. */
const fromFile = (kind: FileKind, id: string, name: string, about: string, group: Report['group'], showDays = false): Report => ({
  id, name, about, group, shape: 'triangle', file: kind,
  columns: [...format(kind).columns, ...(showDays ? [DAYS] : [])],
  rows: s => withDays(softwareSources(s)[kind] ?? []),
})

export const REPORTS: Report[] = [
  { id: 'po-pending', name: 'PO pending', about: 'Material ordered but not received yet, with days late.', shape: 'triangle', group: 'Purchase and receiving',
    columns: [t('id', 'P.O.'), f('vendor', 'Vendor'), f('goods', 'Material'), f('forArticle', 'For article'), n('qty', 'Ordered'), n('received', 'Received'), n('left', 'Qty left'), t('unit', 'Unit'), d('due', 'Due date'), x('late', 'Days late'), f('status', 'Vendor status')],
    rows: s => orderPending(s, 'raw') },
  { id: 'step-pending', name: 'Step pending', about: 'Goods waiting after gate entry, MR, QC and approval. One report for raw material, job work and stitching.', shape: 'triangle', group: 'Purchase and receiving',
    columns: [f('step', 'Step'), f('type', 'Type'), t('id', 'Gate entry'), f('vendor', 'Vendor'), t('order', 'Order'), t('goods', 'Goods'), n('qty', 'Qty'), t('unit', 'Unit'), d('since', 'Waiting since'), x('waiting', 'Days waiting')],
    rows: s => s.inwards.filter(i => i.stage in STEP_PENDING).map(i => ({ ...inwardBase(s, i), step: STEP_PENDING[i.stage as keyof typeof STEP_PENDING] })) },
  { id: 'qc-reject', name: 'QC reject', about: 'Rejected quantity, the reason, and what was decided.', shape: 'triangle', group: 'Purchase and receiving',
    columns: [t('id', 'Gate entry'), f('type', 'Type'), f('vendor', 'Vendor'), t('order', 'Order'), t('goods', 'Goods'), n('qty', 'Rejected qty'), t('unit', 'Unit'), t('reason', 'Reason'), f('decision', 'Decision'), t('debitNo', 'Debit note'), d('date', 'Gate date')],
    rows: s => s.inwards.filter(i => i.stage === 'reject' || i.decision).map(i => ({
      ...inwardBase(s, i), reason: i.note ?? '', debitNo: i.debitNo ?? '',
      decision: i.decision === 'negotiated' ? 'Price negotiated' : i.decision === 'debit' ? (i.returned ? 'Debit note, returned' : 'Debit note, to return') : 'Not decided',
    })) },
  { id: 'job-pending', name: 'Job work pending', about: 'Sent for job work, how much came back and how much is left.', shape: 'triangle', group: 'Job work',
    columns: [t('id', 'Order'), f('vendor', 'Vendor'), f('goods', 'Item to come back'), n('qty', 'Ordered'), n('received', 'Returned'), n('left', 'Qty left'), t('unit', 'Unit'), d('due', 'Due date'), x('late', 'Days late'), f('status', 'Vendor status')],
    rows: s => orderPending(s, 'job') },
  { id: 'stock-in', name: 'Stock in report', about: 'Every roll and pack put in stock, with its roll ID. Job work goods come with a new roll ID.', shape: 'triangle', group: 'Stock and godown',
    columns: [t('id', 'Roll ID'), f('item', 'Item'), f('source', 'From'), f('vendor', 'Vendor'), n('qty', 'Qty in'), t('unit', 'Unit'), f('warehouse', 'Warehouse'), t('bin', 'Bin'), t('inward', 'Gate entry'), d('date', 'Date')],
    rows: s => s.rolls.map(r => ({ id: r.id, item: label(s, 'item', r.item), source: r.source === 'job' ? 'Job work' : 'Purchase', vendor: label(s, 'vendor', r.vendor), qty: r.qty, unit: unitOf(s, r.item), warehouse: label(s, 'warehouse', r.warehouse), bin: label(s, 'bin', r.bin), inward: r.inward, date: r.date })) },
  fromFile('stock', 'stock', 'Stock report', 'Raw material in hand, roll by roll.', 'Stock and godown'),
  { id: 'stock-item', name: 'Stock by item', about: 'Raw material in, out and in hand, item by item.', shape: 'triangle', group: 'Stock and godown',
    columns: [f('item', 'Item'), f('kind', 'Type'), f('category', 'Category'), f('colour', 'Colour'), n('in', 'In'), n('out', 'Out'), n('balance', 'In hand'), t('unit', 'Unit')],
    rows: s => s.masters.item.map(i => {
      const inQty = round(s.rolls.filter(r => r.item === i.id).reduce((a, r) => a + r.qty, 0))
      return { item: i.name, kind: i.kind, category: label(s, 'category', i.category), colour: label(s, 'colour', i.colour), in: inQty, out: round(inQty - stockOf(s, i.id)), balance: stockOf(s, i.id), unit: unitOf(s, i.id) }
    }) },
  fromFile('fabric-issue', 'article-fabric-issue', 'Article fabric issue', 'Fabric is issued to cutting but the cut plan is not made.', 'Fabric and cutting', true),
  fromFile('cut-plan', 'cut-plan', 'Cut plan report', 'Cut plan is made but the lots are not made. MAIN fabric gives the pieces, ASTER is lining for the same pieces.', 'Fabric and cutting', true),
  fromFile('lot-making', 'ready-lot', 'Ready lot report', 'Lot is made but Cutted 1 has not received it.', 'Fabric and cutting', true),
  { id: 'cut-inline', name: 'Total cut inline', about: 'Sum of Article fabric issue, Cut plan and Ready lot.', shape: 'circle', group: 'Fabric and cutting',
    columns: [f('stage', 'Stage'), t('no', 'Number'), ...format('fabric-issue').columns.filter(c => c.key !== 'no' && c.key !== 'date'), d('date', 'Date'), DAYS],
    rows: s => withDays(cutInlineRows(softwareSources(s), DEFAULT_RULES)) },
  fromFile('cutted-1', 'cutted-1', 'Cutted 1 report', 'Lots in the Cutted 1 store, with rack number.', 'Fabric and cutting', true),
  fromFile('cutted-2', 'cutted-2', 'Cutted 2 report', 'Pieces in Cutted 2, by item code.', 'Fabric and cutting'),
  fromFile('vendor-inline', 'stitching-pending', 'Stitching pending', 'Vendor inline: bags with stitching vendors. A bag with EntryNo is back at our gate but not in the unpack store.', 'Stitching vendor', true),
  { id: 'vendor-material', name: 'Vendor material balance', about: 'Material sent to each vendor, minus what the goods they returned have used by BOM.', shape: 'triangle', group: 'Stitching vendor',
    columns: [f('vendor', 'Vendor'), f('item', 'Item'), n('sent', 'Sent'), n('used', 'Used'), n('balance', 'Balance with vendor'), t('unit', 'Unit')],
    rows: s => vendorMaterial(s).map(r => ({ ...r, vendor: label(s, 'vendor', r.vendor), item: label(s, 'item', r.item), unit: unitOf(s, r.item) })) },
  { id: 'wip-godown', name: 'WIP to godown', about: 'Scanned out from WIP, received by the main godown, and the gap.', shape: 'triangle', group: 'Stock and godown',
    columns: [t('id', 'Goods ID'), t('lot', 'Lot'), t('code', 'Item Code'), f('article', 'Article'), f('colour', 'Colour'), f('cup', 'Cup'), n('out', 'Scanned out'), n('received', 'Received'), n('gap', 'Gap'), f('status', 'Status'), d('date', 'Out date')],
    rows: s => s.packs.filter(p => p.loc === 'out').map(p => {
      const got = p.received ? total(p.received) : null
      const gap = got === null ? null : total(p.q) - got
      return { id: p.id, lot: p.lot, code: codeOf(s, p), article: label(s, 'article', p.article), colour: label(s, 'fgColour', p.colour), cup: label(s, 'cup', p.cup), out: total(p.q), received: got, gap, status: gap === null ? 'Not received yet' : gap ? 'Difference' : 'Matched', date: p.since }
    }) },
  { id: 'all-godown', name: 'All godown report', about: 'Stock of every stage in one window, against MSL. Main godown, dispatch and pending order come from the FG software.', shape: 'circle', group: 'Stock and godown',
    columns: format('shortage').columns, rows: s => allGodown(softwareSources(s), DEFAULT_RULES).rows },
  { id: 'msl-check', name: 'MSL check report', about: 'Item codes and sizes that have no MSL, or an MSL of 0.', shape: 'triangle', group: 'Stock and godown',
    columns: [t('code', 'Item Code'), f('name', 'Item Name'), f('colour', 'Colour'), f('cup', 'Cup'), f('size', 'Size'), x('dispatchMsl', 'MSL'), f('problem', 'Problem')],
    rows: s => (softwareSources(s).shortage ?? []).filter(r => !r.dispatchMsl).map(r => ({ ...r, problem: r.dispatchMsl === null ? 'Blank' : 'Zero' })) },
]

export const report = (id: string): Report | undefined => REPORTS.find(r => r.id === id)

/** Rows of a master as text, for its Excel download. */
export const masterSheet = (s: State, key: string): { columns: Column[]; rows: ReportRow[] } => {
  const def = MASTERS.find(m => m.key === key)!
  // Passwords never go into a file.
  const fields = def.fields.filter(c => c.key !== 'password')
  return {
    columns: fields.map(c => ({ key: c.key, label: c.label, num: c.kind === 'number' })),
    rows: s.masters[key].map(r => Object.fromEntries(fields.map(c => [c.key, c.kind === 'number' && r[c.key] ? Number(r[c.key]) : fieldText(s, c, r)]))),
  }
}
