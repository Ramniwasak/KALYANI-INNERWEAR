import { withColour } from './po'
import { inUnit, kindOf, unitName, type Kind, type Measured } from './units'

/** The store: gate entry, MR, QC, stock, issue and return. The server works out every quantity; this only helps to type and to read. */
/** `unit` is the one of the quantity beside it, `stockUnit` the one the stock is counted in, and `kind` says what that is for fabric. */
export interface ItemInfo extends Measured { item: string; name: string; colour: string; technicalName: string; itemType: string; category: string; unit: string; issueUnit: Kind | '' }
export interface Line extends ItemInfo { line: number; qty: string }

export type GateStatus = 'At gate' | 'Received' | 'Completed' | 'Cancelled'
export interface Gate { id: string; date: string; order: string; vendor: string; challanNo: string; challanDate: string; vehicleNo: string; packages: string; remarks: string; status: GateStatus; mr: string; madeBy: string; savedOn: string; lines: Line[] }
export interface OpenPo { id: string; date: string; vendor: string; lines: (ItemInfo & { line: number; ordered: string; received: string; pending: string; onTheWay: string })[] }

export type MrStatus = 'Draft' | 'QC pending' | 'Partly checked' | 'Completed' | 'Cancelled'
export interface TypedRoll { line: number; qty: string; vendorRoll: string; bin: string }
export interface Receipt { id: string; date: string; entry: string; challanNo: string; order: string; vendor: string; remarks: string; status: MrStatus; madeBy: string; savedOn: string; draft: TypedRoll[]; lines: Line[]
  rolls: (ItemInfo & { id: string; line: number; vendorRoll: string; qty: string; bin: string; binName: string; warehouse: string })[] }

export type CheckStatus = 'Pending' | 'Submitted' | 'Approved' | 'Reversed'
export interface Check extends ItemInfo { id: number; code: string; source: string; stock: string; vendorRoll: string; measuredBy: string; /** Here the GSM and width of this roll are measured. */ toMeasure: boolean; actualGsm: string; actualWidth: string; vendor: string; order: string; mr: string; from: 'qc' | 'hold'; round: number; qty: string
  accepted: string; rejected: string; hold: string; reason: string; status: CheckStatus; checkedBy: string; checkedOn: string; approvedBy: string; approvedOn: string; savedOn: string }

export type Way = 'Debit note' | 'New price'
export interface RejectedRoll extends ItemInfo { stock: string; vendorRoll: string; vendor: string; order: string; mr: string; qty: string; rate: string; reason: string }
export interface SupplierReturn extends ItemInfo { id: number; code: string; date: string; way: Way; vendor: string; order: string; mr: string; stock: string; vendorRoll: string; qty: string; oldRate: string; rate: string; gst: string; amount: string; remarks: string
  status: 'Needs approval' | 'Approved' | 'Cancelled'; madeBy: string; approvedBy: string; savedOn: string }

export interface Roll extends ItemInfo { id: string; originalQty: string; originalUnit: string; measuredBy: string; vendorRoll: string; order: string; mr: string; vendor: string; date: string; bin: string; binName: string; warehouse: string; received: string; qc: string; available: string; hold: string; rejected: string; savedOn: string }
export interface Movement extends ItemInfo { id: number; on: string; stock: string; place: string; came: string; went: string; balance: string; what: string; document: string; by: string; entered: string; enteredUnit: string }

export interface IssueLine extends ItemInfo { id: number; stock: string; qty: string; stockQty: string; returned: string; left: string; /** The same in the unit of the stock. */ stockLeft: string; scannedBy: string; scannedOn: string }
export interface Issue { id: string; date: string; to: 'Cutting' | 'Vendor'; vendor: string; article: string; reference: string; remarks: string; status: 'Issued' | 'Completed' | 'Cancelled'; madeBy: string; savedOn: string; lines: IssueLine[] }
export interface IssueLists { rolls: Roll[]; newestFirst: string[]; vendors: { id: string; name: string }[]; articles: string[] }
export interface ScanLine extends ItemInfo { id: number; issue: string; date: string; article: string; stock: string; qty: string; scannedBy: string; scannedOn: string }
export interface ProductionReturn extends ItemInfo { id: number; code: string; date: string; issue: string; from: string; stock: string; qty: string; check: boolean; reason: string; status: 'Completed' | 'QC pending' | 'Cancelled'; madeBy: string; savedOn: string }

export const itemName = (i: { name: string; colour: string }) => withColour(i.name, i.colour)
/** Quantities have 3 digits after the point. Adding them as they are would give 0.30000000000000004. */
export const clean = (n: number): number => Math.round(n * 1000) / 1000
export const add = (values: (string | number)[]): number => clean(values.reduce<number>((n, v) => n + Number(v || 0), 0))
export const showQty = (n: string | number): string => Number(n).toLocaleString('en-IN', { maximumFractionDigits: 3 })

/** Documents with one line for each roll: all lines with the same number together, newest first as they came. */
export const grouped = <T extends { code: string }>(rows: T[]): { id: string; rows: T[] }[] => {
  const out = new Map<string, T[]>()
  for (const r of rows) out.set(r.code, [...(out.get(r.code) ?? []), r])
  return [...out].map(([id, rows]) => ({ id, rows }))
}
/** What the server compares to see that nobody changed the document meanwhile. */
export const lastSaved = (rows: { savedOn: string }[]): string => rows.map(r => r.savedOn).sort().at(-1) ?? ''

/** What still has to be done in a QC number comes first. */
export const qcStatus = (rows: Check[]): CheckStatus => (['Pending', 'Submitted', 'Approved'] as const).find(s => rows.some(r => r.status === s)) ?? 'Reversed'

export interface TypedCheck { accepted: string; rejected: string; hold: string; reason: string }
/** Who types the rejected or held quantity gets the rest as accepted. */
export const fillCheck = (qty: string, old: TypedCheck, change: Partial<TypedCheck>): TypedCheck => {
  const next = { ...old, ...change }
  if (!('rejected' in change || 'hold' in change)) return next
  const left = clean(Number(qty) - add([next.rejected, next.hold]))
  return { ...next, accepted: String(Math.max(0, left)) }
}
/** The roll of a check with the GSM and width that the QC types. */
export const withMeasure = (c: Check, t: { actualGsm: string; actualWidth: string }): Measured => (c.toMeasure ? { ...c, gsm: t.actualGsm, width: t.actualWidth } : c)
export const isTyped = (t: TypedCheck) => !!(t.accepted || t.rejected || t.hold)

/** `unit` is blank for what has one unit only. */
export interface Pick { stock: string; qty: string; unit: Kind | '' }
/** Spreads a quantity over the rolls of an item: the oldest first, or the newest first for a LIFO item. `short` is what was not found. */
export const takeFrom = (rolls: Roll[], item: string, qty: number, newest: boolean, unit: Kind | '' = '', taken: Pick[] = []): { picks: Pick[]; short: number } => {
  const used = new Map(taken.map(p => [p.stock, p]))
  const order = rolls.filter(r => r.item === item).sort((a, b) => (a.date.localeCompare(b.date) || a.id.localeCompare(b.id, 'en', { numeric: true })) * (newest ? -1 : 1))
  const picks: Pick[] = []
  let left = qty
  for (const r of order) {
    const t = used.get(r.id)
    const n = Math.min(left, clean(Number(availableAs(r, unit)) - (t ? Number(inUnit(r, t.qty, t.unit, unit)) : 0)))
    if (n <= 0) continue
    picks.push({ stock: r.id, qty: String(clean(n)), unit })
    left = clean(left - n)
    if (!left) break
  }
  return { picks, short: left }
}
/** The same roll stands in the list once, with both quantities together. */
export const joinPicks = (old: Pick[], more: Pick[], rolls: Roll[]): Pick[] => {
  const out = new Map(old.map(p => [p.stock, p]))
  for (const p of more) {
    const there = out.get(p.stock), r = rolls.find(x => x.id === p.stock)
    out.set(p.stock, there && r ? { ...p, qty: String(add([inUnit(r, there.qty, there.unit, p.unit), p.qty])) } : p)
  }
  return [...out.values()]
}

export type Place = 'qc' | 'available' | 'hold' | 'rejected'
/** What a roll has in this place, in this unit. Stock in KG cannot hold every metre exactly: when 90 MTR and 89.998 MTR are the
 * same KG, it is 90. */
export const placeAs = (r: Roll, place: Place, unit: Kind | ''): string => {
  const now = r[place], is = inUnit(r, now, r.kind, unit)
  if (!unit || unit === r.kind || !Number(is)) return is
  if (now === r.received && kindOf(r, r.originalUnit) === unit) return r.originalQty
  for (const digits of [0, 1, 2]) { const n = String(Number(Number(is).toFixed(digits))); if (inUnit(r, n, unit, r.kind) === now) return n }
  return is
}
export const availableAs = (r: Roll, unit: Kind | ''): string => placeAs(r, 'available', unit)
/** The unit a roll was bought in. Blank for what has one unit only. */
export const boughtIn = (r: Roll): Kind | '' => { const k = r.kind && kindOf(r, r.originalUnit); return k && inUnit(r, '1', r.kind, k) ? k : r.kind }
/** What is available of a roll in KG, MTR and YD. Blank for other material, and without GSM and width. */
export const availableIn = (r: Roll): Record<Kind, number | null> => {
  const of = (k: Kind) => { const n = r.kind && availableAs(r, k); return n ? Number(n) : null }
  return { KG: of('KG'), MTR: of('MTR'), YD: of('YD') }
}
export interface ItemStock extends ItemInfo { rolls: number; qc: number; available: number; hold: number; rejected: number
  /** What is available, roll by roll with the GSM and width of each. Blank when a roll has none. */
  in: Record<Kind, number | null>
  /** What is in each place, in the unit the rolls were bought in. Two units when some were bought in MTR and some in KG. */
  bought: Record<string, Record<Place, number>> }
export const byItem = (rolls: Roll[]): ItemStock[] => {
  const out = new Map<string, ItemStock>()
  for (const r of rolls) {
    const { item, name, colour, technicalName, itemType, category, unit, gsm, width, kind, stockUnit, issueUnit } = r, here = availableIn(r)
    const o = out.get(item) ?? { item, name, colour, technicalName, itemType, category, unit, gsm, width, kind, stockUnit, issueUnit, rolls: 0, qc: 0, available: 0, hold: 0, rejected: 0, in: { KG: 0, MTR: 0, YD: 0 }, bought: {} }
    const k = boughtIn(r), was = unitName(r, k) || unit, b = o.bought[was] ?? { qc: 0, available: 0, hold: 0, rejected: 0 }, plus = (p: Place) => add([b[p], placeAs(r, p, k)])
    const both = (k: Kind) => (o.in[k] === null || here[k] === null ? null : add([o.in[k], here[k]]))
    out.set(item, { ...o, rolls: o.rolls + 1, qc: add([o.qc, r.qc]), available: add([o.available, r.available]), hold: add([o.hold, r.hold]), rejected: add([o.rejected, r.rejected]), in: { KG: both('KG'), MTR: both('MTR'), YD: both('YD') },
      bought: { ...o.bought, [was]: { qc: plus('qc'), available: plus('available'), hold: plus('hold'), rejected: plus('rejected') } } })
  }
  return [...out.values()].sort((a, b) => itemName(a).localeCompare(itemName(b), 'en', { numeric: true }))
}

/** How much of a PO came: for the list and the record of the PO. */
export const cameOf = (lines: { qty: string; received?: string }[]): 'Not received' | 'Part received' | 'Received' =>
  lines.every(l => !Number(l.received)) ? 'Not received' : lines.every(l => Number(l.received) >= Number(l.qty)) ? 'Received' : 'Part received'
export const pendingOf = (l: { qty: string; received?: string }): number => Math.max(0, clean(Number(l.qty) - Number(l.received ?? 0)))
