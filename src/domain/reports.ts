import { today } from './actions'
import { allStages, days, expectedPcs, FLOW, lineName, lineUnit, round, shortages, stockOf, toReceive, total, unitOf, vendorMaterial } from './logic'
import { fieldText, find, label, MASTERS } from './masters'
import type { FlowType, Inward, State } from './types'

export interface Column { key: string; label: string; num?: boolean; filter?: boolean; date?: boolean; sum?: boolean }
export type Cell = string | number | null
export type ReportRow = Record<string, Cell>
export interface Report {
  id: string
  name: string
  about: string
  /** triangle = report, circle = report joined from other reports (same shapes as the workflow diagram) */
  shape: 'triangle' | 'circle'
  group: 'Purchase and receiving' | 'Job work' | 'Fabric and cutting' | 'Stitching vendor' | 'Stock and godown'
  columns: Column[]
  rows: (s: State) => ReportRow[]
}

const t = (key: string, label: string): Column => ({ key, label })
const f = (key: string, label: string): Column => ({ key, label, filter: true })
const d = (key: string, label: string): Column => ({ key, label, date: true })
const n = (key: string, label: string): Column => ({ key, label, num: true, sum: true })
/** A number that must not be added up, such as days. */
const x = (key: string, label: string): Column => ({ key, label, num: true })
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
      received: round(total(l.q) - left), left, unit: lineUnit(s, type, l), date: o.date, due: o.due, late: Math.max(0, wait(o.due)), days: wait(o.date),
      status: { new: 'Not accepted yet', accepted: 'Accept', rejected: 'Reject', process: 'Process', done: 'Done' }[o.vendorStatus],
    }
  })).filter(r => r.left > 0)

const cutReports: Record<'issued' | 'plan' | 'ready', (s: State) => ReportRow[]> = {
  issued: s => s.challans.filter(c => c.issuedOn && !c.plan).map(c => ({
    stage: 'Fabric issued, no cut plan', id: c.id, article: label(s, 'article', c.article), colour: label(s, 'fgColour', c.colour), cup: label(s, 'cup', c.cup),
    fabric: c.rolls.map(r => `${r.id}: ${r.qty} ${unitOf(s, r.item)}`).join(', '), pcs: expectedPcs(s, c), since: c.issuedOn!, waiting: wait(c.issuedOn!),
  })),
  plan: s => s.plans.flatMap(p => p.rows.filter(r => !r.lot).map(r => ({
    stage: 'Cut plan made, no lot', id: p.id, article: label(s, 'article', p.article), colour: label(s, 'fgColour', p.colour), cup: label(s, 'cup', p.cup),
    person: r.person, table: label(s, 'table', r.table), pcs: total(r.q), since: p.date, waiting: wait(p.date),
  }))),
  ready: s => s.lots.filter(l => l.loc === 'ready').map(l => ({
    stage: 'Lot made, not in Cutted 1', id: l.id, article: label(s, 'article', l.article), colour: label(s, 'fgColour', l.colour), cup: label(s, 'cup', l.cup),
    person: l.person, table: label(s, 'table', l.table), pcs: total(l.q), since: l.since, waiting: wait(l.since),
  })),
}
const sku = [f('article', 'Article'), f('colour', 'Colour'), f('cup', 'Cup')]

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
  { id: 'stock', name: 'Stock report', about: 'Raw material in, out and in hand, item by item.', shape: 'triangle', group: 'Stock and godown',
    columns: [f('item', 'Item'), f('kind', 'Type'), f('category', 'Category'), f('colour', 'Colour'), n('in', 'In'), n('out', 'Out'), n('balance', 'In hand'), t('unit', 'Unit')],
    rows: s => s.masters.item.map(i => {
      const inQty = round(s.rolls.filter(r => r.item === i.id).reduce((a, r) => a + r.qty, 0))
      return { item: i.name, kind: i.kind, category: label(s, 'category', i.category), colour: label(s, 'colour', i.colour), in: inQty, out: round(inQty - stockOf(s, i.id)), balance: stockOf(s, i.id), unit: unitOf(s, i.id) }
    }) },
  { id: 'article-fabric-issue', name: 'Article fabric issue', about: 'Fabric is issued to cutting but the cut plan is not made. Pieces are expected pieces from the BOM.', shape: 'triangle', group: 'Fabric and cutting',
    columns: [t('id', 'Challan'), ...sku, t('fabric', 'Fabric'), n('pcs', 'Expected pcs'), d('since', 'Issued on'), x('waiting', 'Days waiting')], rows: cutReports.issued },
  { id: 'cut-plan', name: 'Cut plan report', about: 'Cut plan is made but the lot is not made.', shape: 'triangle', group: 'Fabric and cutting',
    columns: [t('id', 'Cut plan'), ...sku, f('person', 'Person'), f('table', 'Table'), n('pcs', 'Pcs'), d('since', 'Plan date'), x('waiting', 'Days waiting')], rows: cutReports.plan },
  { id: 'ready-lot', name: 'Ready lot report', about: 'Lot is made but Cutted 1 has not received it.', shape: 'triangle', group: 'Fabric and cutting',
    columns: [t('id', 'Lot'), ...sku, f('person', 'Person'), f('table', 'Table'), n('pcs', 'Pcs'), d('since', 'Lot date'), x('waiting', 'Days waiting')], rows: cutReports.ready },
  { id: 'cut-inline', name: 'Total cut inline', about: 'Sum of Article fabric issue, Cut plan and Ready lot.', shape: 'circle', group: 'Fabric and cutting',
    columns: [f('stage', 'Stage'), t('id', 'Number'), ...sku, n('pcs', 'Pcs'), d('since', 'Since'), x('waiting', 'Days waiting')],
    rows: s => [...cutReports.issued(s), ...cutReports.plan(s), ...cutReports.ready(s)] },
  { id: 'stitching-pending', name: 'Stitching pending', about: 'Lots lying with stitching vendors, with days waiting.', shape: 'triangle', group: 'Stitching vendor',
    columns: [t('id', 'Order'), f('vendor', 'Vendor'), t('goods', 'Lot'), n('qty', 'Sent'), n('received', 'Returned'), n('left', 'Pcs left'), d('due', 'Due date'), x('days', 'Days with vendor'), f('status', 'Vendor status')],
    rows: s => orderPending(s, 'stitch') },
  { id: 'vendor-material', name: 'Vendor material balance', about: 'Material sent to each vendor, minus what the goods they returned have used by BOM.', shape: 'triangle', group: 'Stitching vendor',
    columns: [f('vendor', 'Vendor'), f('item', 'Item'), n('sent', 'Sent'), n('used', 'Used'), n('balance', 'Balance with vendor'), t('unit', 'Unit')],
    rows: s => vendorMaterial(s).map(r => ({ ...r, vendor: label(s, 'vendor', r.vendor), item: label(s, 'item', r.item), unit: unitOf(s, r.item) })) },
  { id: 'wip-godown', name: 'WIP to godown', about: 'Scanned out from WIP, received by the main godown, and the gap.', shape: 'triangle', group: 'Stock and godown',
    columns: [t('id', 'Goods ID'), t('lot', 'Lot'), ...sku, n('out', 'Scanned out'), n('received', 'Received'), n('gap', 'Gap'), f('status', 'Status'), d('date', 'Out date')],
    rows: s => s.packs.filter(p => p.loc === 'out').map(p => {
      const got = p.received ? total(p.received) : null
      const gap = got === null ? null : total(p.q) - got
      return { id: p.id, lot: p.lot, article: label(s, 'article', p.article), colour: label(s, 'fgColour', p.colour), cup: label(s, 'cup', p.cup), out: total(p.q), received: got, gap, status: gap === null ? 'Not received yet' : gap ? 'Difference' : 'Matched', date: p.since }
    }) },
  { id: 'all-godown', name: 'All godown report', about: 'Stock of every stage in one window, against MSL. Main godown, dispatch and pending order come from the FG software.', shape: 'circle', group: 'Stock and godown',
    columns: [f('brand', 'Brand'), f('category', 'Category'), ...sku, f('size', 'Size'), n('msl', 'MSL'), n('pendingOrder', 'Pending order'), n('dispatch', 'Dispatch stock'), n('dispatchShort', 'Dispatch shortage'), n('mainToDispatch', 'Issue main to dispatch'), n('main', 'Main godown'), n('mainShort', 'Main shortage'), n('wip', 'WIP'), n('unpack', 'Unpack'), n('unpackShort', 'Unpack shortage'), n('inline', 'Inline (stitching)'), n('inlineShort', 'Inline shortage'), n('cutted', 'Cutted 1 + 2'), n('cutInline', 'Cutting inline')],
    rows: s => allStages(s).map(r => {
      const a = find(s, 'article', r.article)
      return { ...r, ...shortages(r), article: label(s, 'article', r.article), brand: label(s, 'brand', a?.brand), category: label(s, 'fgCategory', a?.category), colour: label(s, 'fgColour', r.colour), cup: label(s, 'cup', r.cup), size: label(s, 'size', r.size) }
    }) },
  { id: 'msl-check', name: 'MSL check report', about: 'Articles that have no MSL, or an MSL of 0.', shape: 'triangle', group: 'Stock and godown',
    columns: [...sku, f('size', 'Size'), x('msl', 'MSL'), f('problem', 'Problem')],
    rows: s => {
      const have = new Map(s.masters.msl.map(m => [[m.article, m.colour, m.cup, m.size].join('|'), Number(m.msl)]))
      return s.masters.article.flatMap(a => a.colours.split(',').flatMap(c => a.cups.split(',').flatMap(cup => a.sizes.split(',').flatMap(size => {
        const msl = have.get([a.id, c, cup, size].join('|'))
        return msl ? [] : [{ article: a.name, colour: label(s, 'fgColour', c), cup: label(s, 'cup', cup), size: label(s, 'size', size), msl: msl ?? null, problem: msl === undefined ? 'Blank' : 'Zero' }]
      }))))
    } },
]

export const report = (id: string): Report | undefined => REPORTS.find(r => r.id === id)

/** Rows of a master as text, for its Excel download. */
export const masterSheet = (s: State, key: string): { columns: Column[]; rows: ReportRow[] } => {
  const def = MASTERS.find(m => m.key === key)!
  // Passwords never go into a file.
  const fields = def.fields.filter(x => x.key !== 'password')
  return {
    columns: fields.map(x => ({ key: x.key, label: x.label, num: x.kind === 'number' })),
    rows: s.masters[key].map(r => Object.fromEntries(fields.map(x => [x.key, x.kind === 'number' && r[x.key] ? Number(r[x.key]) : fieldText(s, x, r)]))),
  }
}

