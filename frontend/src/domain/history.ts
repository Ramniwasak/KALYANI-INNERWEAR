import { label } from './masters'
import type { Change, State } from './types'

const LISTS = ['orders', 'inwards', 'rolls', 'issues', 'challans', 'plans', 'lots', 'packs'] as const
const KEEP = 3000

/** Ids of the records that differ between two states. Masters are written as "vendor/V001". */
export const changedIds = (before: State, after: State): string[] => {
  const diff = (a: { id: string }[], b: { id: string }[], name: (id: string) => string) => {
    const old = new Map(a.map(r => [r.id, JSON.stringify(r)]))
    return b.filter(r => old.get(r.id) !== JSON.stringify(r)).map(r => name(r.id))
  }
  return [
    ...LISTS.flatMap(k => diff(before[k], after[k], id => id)),
    ...Object.keys(after.masters).flatMap(k => diff(before.masters[k] ?? [], after.masters[k], id => `${k}/${id}`)),
  ]
}

export const addChange = (before: State, after: State, text: string, at: string) => {
  const ids = changedIds(before, after)
  if (ids.length) after.log = [...(after.log ?? []), { at, text, ids }].slice(-KEEP)
}

export const historyOf = (s: State, id: string): Change[] => (s.log ?? []).filter(c => c.ids.includes(id)).reverse()

export interface TraceStep { what: string; id: string; date: string; path: string }
/** Every step one lot went through, first step first. Dates that are not known are left empty. */
export const traceLot = (s: State, lotId: string): TraceStep[] => {
  const lot = s.lots.find(l => l.id === lotId)
  if (!lot) return []
  const plan = s.plans.find(p => p.id === lot.plan)
  const challan = s.challans.find(c => c.id === plan?.challan)
  const order = s.orders.find(o => o.type === 'stitch' && o.lines.some(l => l.ref === lotId))
  const line = order?.lines.findIndex(l => l.ref === lotId)
  const gate = s.inwards.filter(i => i.order === order?.id && i.line === line)
  const packs = s.packs.filter(p => p.lot === lotId)
  const place = { ready: 'Ready, waiting for Cutted 1', cutted1: `In Cutted 1${lot.rack ? `, rack ${lot.rack}` : ''}`, cutted2: 'In Cutted 2', vendor: '' }[lot.loc]
  const at = { unpack: 'In the unpack store', branding: 'In branding', wip: 'In WIP packing', packed: 'Packed', out: 'Scanned out to main godown' }
  const steps: TraceStep[] = [
    ...(challan ? [{ what: 'Fabric challan', id: challan.id, date: challan.date, path: '/challan' }] : []),
    ...(challan?.issuedOn ? [{ what: 'Fabric scanned to cutting', id: challan.id, date: challan.issuedOn, path: '/challan' }] : []),
    ...(plan ? [{ what: 'Cut plan', id: plan.id, date: plan.date, path: '/cut-plan' }] : []),
    { what: 'LOT made', id: lot.id, date: lot.date, path: '/lots' },
    ...(place ? [{ what: place, id: lot.id, date: lot.since, path: '/lots' }] : []),
    ...(order ? [{ what: `Sent to ${label(s, 'vendor', order.vendor)}`, id: order.id, date: order.date, path: '/stitching' }] : []),
    ...gate.map(i => ({ what: 'Gate entry', id: i.id, date: i.date, path: '/gate' })),
    ...packs.map(p => ({ what: at[p.loc], id: p.id, date: p.since, path: '/wip-stock' })),
  ]
  // A lot can come back in parts, so a later gate entry may stand after the first unpack.
  return steps.sort((a, b) => a.date.localeCompare(b.date))
}
