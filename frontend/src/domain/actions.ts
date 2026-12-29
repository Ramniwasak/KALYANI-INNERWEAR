/**
 * Every change to the data goes through one of these functions. Each gets a draft copy of the state
 * and changes it, or throws an Error whose message is shown to the user (then nothing is saved).
 * When the backend is ready, these are the calls to move to the server.
 */
import { clean, combine, fits, materialForJob, materialForLots, round, stockOf, toDispatch, toReceive, total, unitOf } from './logic'
import { find, label, masterDef, rowErrors, type UploadRow } from './masters'
import { NO_SIZE, type FabricType, type FlowType, type Inward, type Issue, type Order, type OrderLine, type Pack, type Qty, type SkuQty, type State } from './types'

const localDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
let clock = () => localDay(new Date())
export const today = () => clock()
export const dayOffset = (offset: number): string => {
  const d = new Date()
  d.setDate(d.getDate() + offset)
  return localDay(d)
}
/** Used only to make sample data with older dates. */
export const withDay = <T>(offset: number, fn: () => T): T => {
  const old = clock
  clock = () => dayOffset(offset)
  try { return fn() } finally { clock = old }
}

const fail = (message: string): never => { throw new Error(message) }
const need = <T>(value: T | undefined | null | false | '' | 0, message: string): T => (value ? (value as T) : fail(message))

/** Numbers look like the ones in the present ERP. */
const SHAPE: Record<string, [string, number]> = {
  FI: ['FI/', 6], CP: ['CP', 6], NK: ['NK-', 5], F: ['F/', 5], GEF: ['GEF/', 7], MR: ['MR/', 5], QC: ['RMQC/', 5],
}
const nextId = (s: State, kind: string): string => {
  s.seq[kind] = (s.seq[kind] ?? 0) + 1
  const [prefix, digits] = SHAPE[kind] ?? [`${kind}-`, 4]
  return prefix + String(s.seq[kind]).padStart(digits, '0')
}
const orderOf = (s: State, id: string): Order => need(s.orders.find(o => o.id === id), `Order ${id} not found`)
const inwardOf = (s: State, id: string, stage: Inward['stage']): Inward => {
  const i = need(s.inwards.find(x => x.id === id), `Gate entry ${id} not found`)
  if (i.stage !== stage) fail(`${id} is already past this step`)
  return i
}
const positive = (q: Qty, message = 'Enter a quantity'): Qty => {
  if (Object.values(q).some(n => !(n >= 0))) fail('Quantity cannot be less than 0')
  const out = clean(q)
  if (!total(out)) fail(message)
  return out
}

// ---- masters

export const saveMaster = (s: State, key: string, row: Record<string, string>): string => {
  const def = masterDef(key)
  if (def.readOnly) fail(`${def.name} is made in the FG software`)
  const tidy = Object.fromEntries(Object.entries(row).map(([k, v]) => [k, v.trim()]))
  const errors = rowErrors(def, tidy, s.masters[key])
  if (errors.length) fail(errors.join('. '))
  const old = tidy.id && find(s, key, tidy.id)
  if (old) { Object.assign(old, tidy); return old.id }
  let id: string
  if (key === 'vendor') {
    s.seq.vendor = (s.seq.vendor ?? 0) + 1
    id = `V${String(s.seq.vendor).padStart(3, '0')}`
  } else id = nextId(s, key)
  s.masters[key].push({ ...tidy, id })
  return id
}

export const saveUpload = (s: State, key: string, rows: UploadRow[]): number => {
  const good = rows.filter(r => r.result === 'New' || r.result === 'Changed')
  need(good.length, 'There is nothing new to save')
  for (const r of good) {
    const filled = Object.fromEntries(Object.entries(r.row).filter(([, v]) => v))
    saveMaster(s, key, r.existing ? { ...find(s, key, r.existing), ...filled } : r.row)
  }
  return good.length
}

// ---- orders

const newOrder = (s: State, prefix: string, type: FlowType, vendor: string, due: string, lines: OrderLine[], status: Order['status'], terms = ''): Order => {
  need(vendor, 'Select a vendor')
  need(due, 'Enter the due date')
  if (due < today()) fail('Due date cannot be before today')
  need(lines.length, 'Add at least one line')
  const o: Order = { id: nextId(s, prefix), type, vendor, date: today(), due, terms, status, vendorStatus: 'new', lines, dispatches: [] }
  s.orders.push(o)
  return o
}

export const createPO = (s: State, a: { vendor: string; due: string; terms: string; lines: { item: string; article: string; qty: number; rate: number }[] }): string => {
  need(a.vendor, 'Select a vendor')
  need(a.due, 'Enter the due date')
  const lines = a.lines.map((l, i): OrderLine => {
    need(l.item, `Line ${i + 1}: select the material`)
    need(l.article, `Line ${i + 1}: select the article`)
    if (!(l.qty > 0)) fail(`Line ${i + 1}: enter the quantity`)
    if (!(l.rate > 0)) fail(`Line ${i + 1}: enter the rate`)
    return { ref: l.item, article: l.article, q: { [NO_SIZE]: l.qty }, rate: l.rate }
  })
  return newOrder(s, 'PO', 'raw', a.vendor, a.due, lines, 'draft', a.terms).id
}

export const decidePO = (s: State, id: string, step: 'approved' | 'destroyed' | 'sent') => {
  const o = orderOf(s, id)
  if (step === 'sent' ? o.status !== 'approved' : o.status !== 'draft') fail(`${id} is already ${o.status}`)
  o.status = step
}

export const createFgPurchase = (s: State, a: { vendor: string; due: string; article: string; colour: string; cup: string; q: Qty; rate: number }): string => {
  need(a.article, 'Select the item code')
  if (!(a.rate > 0)) fail('Enter the rate')
  return newOrder(s, 'FG', 'fg', a.vendor, a.due, [{ ref: a.article, colour: a.colour, cup: a.cup, q: positive(a.q), rate: a.rate }], 'sent').id
}

/** Takes material from the oldest stock first. */
const takeStock = (s: State, item: string, qty: number, issue: Omit<Issue, 'id' | 'date' | 'item' | 'qty'>) => {
  if (!(qty > 0)) fail('Enter a quantity')
  const stock = stockOf(s, item)
  if (stock < qty) fail(`${label(s, 'item', item)}: need ${qty} ${unitOf(s, item)}, only ${stock} in stock`)
  let left = qty
  for (const r of s.rolls.filter(x => x.item === item && x.bal > 0)) {
    const take = Math.min(r.bal, left)
    r.bal = round(r.bal - take)
    left = round(left - take)
    if (!left) break
  }
  s.issues.push({ id: nextId(s, 'IS'), date: today(), item, qty, ...issue })
}

export const createJob = (s: State, a: { vendor: string; due: string; item: string; qty: number; rate: number }): string => {
  need(a.item, 'Select the item you want back')
  if (!(a.qty > 0)) fail('Enter the quantity')
  need(a.vendor, 'Select a vendor')
  const needs = materialForJob(s, a.item, a.qty)
  need(needs.length, `${label(s, 'item', a.item)} has no subcontracting BOM (M12)`)
  const o = newOrder(s, 'JW', 'job', a.vendor, a.due, [{ ref: a.item, q: { [NO_SIZE]: a.qty }, rate: a.rate }], 'sent')
  o.challanNo = nextId(s, 'JC')
  for (const n of needs) takeStock(s, n.item, n.qty, { kind: 'job', challanNo: o.challanNo, vendor: a.vendor, ref: o.id })
  return o.id
}

export const issueByOrder = (s: State, a: { vendor: string; due: string; lots: string[] }): string => {
  need(a.lots.length, 'Select at least one lot')
  const lots = a.lots.map(id => need(s.lots.find(l => l.id === id), `Lot ${id} not found`))
  for (const l of lots) {
    if (l.loc !== 'cutted2') fail(`${l.id} is not in Cutted 2`)
    if (!s.masters.bomMaterial.some(b => b.article === l.article)) fail(`${label(s, 'article', l.article)} has no BOM for material issue (M10)`)
  }
  const needs = materialForLots(s, a.lots)
  const lines = lots.map((l): OrderLine => ({ ref: l.id, q: { ...l.q }, rate: Number(s.masters.stitchRate.find(r => r.vendor === a.vendor && r.article === l.article)?.rate ?? 0) }))
  const o = newOrder(s, 'ST', 'stitch', a.vendor, a.due, lines, 'sent')
  o.challanNo = nextId(s, 'F')
  for (const n of needs) takeStock(s, n.item, n.qty, { kind: 'order', challanNo: o.challanNo, vendor: a.vendor, ref: o.id })
  for (const l of lots) { l.loc = 'vendor'; l.since = today() }
  return o.id
}

export const issueManual = (s: State, a: { vendor: string; note: string; lines: { item: string; qty: number }[] }): string => {
  need(a.vendor, 'Select a vendor')
  need(a.lines.length, 'Add at least one material')
  const challanNo = nextId(s, 'F')
  a.lines.forEach((l, i) => {
    need(l.item, `Line ${i + 1}: select the material`)
    takeStock(s, l.item, l.qty, { kind: 'manual', challanNo, vendor: a.vendor, ref: '', note: a.note })
  })
  return challanNo
}

/** After a vendor says no, the order goes to another vendor. */
export const changeVendor = (s: State, id: string, vendor: string) => {
  const o = orderOf(s, id)
  if (o.vendorStatus !== 'rejected') fail('The vendor has not rejected this order')
  need(vendor, 'Select a vendor')
  if (vendor === o.vendor) fail('Select a different vendor')
  for (const i of s.issues) if (i.ref === id) i.vendor = vendor
  o.vendor = vendor
  o.vendorStatus = 'new'
  o.vendorNote = undefined
}

// ---- vendor login

const NEXT: Record<Order['vendorStatus'], Order['vendorStatus'][]> = {
  new: ['accepted', 'rejected'], accepted: ['process'], process: ['done'], done: [], rejected: [],
}

const vendorOrder = (s: State, vendor: string, id: string): Order => {
  const o = s.orders.find(x => x.id === id && x.vendor === vendor && x.status === 'sent')
  return need(o, `Order ${id} not found`)
}

export const vendorStatus = (s: State, vendor: string, id: string, status: Order['vendorStatus'], note = '') => {
  const o = vendorOrder(s, vendor, id)
  if (!NEXT[o.vendorStatus].includes(status)) fail('This status cannot be set now')
  if (status === 'rejected') need(note.trim(), 'Write why you cannot do this order')
  o.vendorStatus = status
  if (note.trim()) o.vendorNote = note.trim()
}

export const vendorDispatch = (s: State, vendor: string, id: string, line: number, q: Qty) => {
  const o = vendorOrder(s, vendor, id)
  if (o.vendorStatus !== 'process' && o.vendorStatus !== 'done') fail('First set the status to Process')
  const part = positive(q)
  if (!fits(part, toDispatch(o, line))) fail('This is more than the balance quantity')
  o.dispatches.push({ id: nextId(s, 'VD'), line, date: today(), q: part, entered: false, by: 'vendor' })
}

// ---- receiving

const addInward = (s: State, o: Order, line: number, q: Qty, vendorChallan: string): string => {
  need(vendorChallan.trim(), "Enter the vendor's challan number")
  const id = nextId(s, 'GEF')
  s.inwards.push({ id, type: o.type, order: o.id, line, vendor: o.vendor, date: today(), vendorChallan: vendorChallan.trim(), q: { ...q }, rate: o.lines[line].rate, stage: 'mr', since: today() })
  return id
}

export const gateFromDispatch = (s: State, orderId: string, dispatchId: string, vendorChallan: string): string => {
  const o = orderOf(s, orderId)
  const d = need(o.dispatches.find(x => x.id === dispatchId), 'Dispatch not found')
  if (d.entered) fail('Gate entry is already made')
  d.entered = true
  return addInward(s, o, d.line, d.q, vendorChallan)
}

/** For goods that arrive when the vendor has not entered a dispatch. */
export const gateDirect = (s: State, orderId: string, line: number, q: Qty, vendorChallan: string): string => {
  const o = orderOf(s, orderId)
  if (o.status !== 'sent') fail(`${orderId} is not sent to the vendor`)
  if (o.vendorStatus === 'rejected') fail(`${o.id} was rejected by the vendor`)
  const part = positive(q)
  if (!fits(part, toDispatch(o, line))) fail('This is more than the balance of the order')
  o.dispatches.push({ id: nextId(s, 'VD'), line, date: today(), q: part, entered: true, by: 'gate' })
  return addInward(s, o, line, part, vendorChallan)
}

const move = (i: Inward, stage: Inward['stage']) => { i.stage = stage; i.since = today() }

/** MR: the counted quantity replaces the one written at the gate. */
export const materialReceived = (s: State, id: string, q: Qty) => {
  const i = inwardOf(s, id, 'mr')
  const counted = positive(q)
  const o = orderOf(s, i.order)
  if (i.type !== 'raw' && !fits(counted, combine(toReceive(s, o, i.line), i.q))) fail('Counted quantity is more than the order')
  // A short count goes back to the vendor's balance, so it can be sent later.
  const gap = combine(counted, i.q, -1)
  if (Object.values(gap).some(n => n !== 0)) o.dispatches.push({ id: nextId(s, 'VD'), line: i.line, date: today(), q: gap, entered: true, by: 'gate' })
  i.q = counted
  i.mrNo = nextId(s, 'MR')
  i.mrDate = today()
  move(i, 'qc')
}

/** Moves the rejected part to its own record, so the good part can go on. */
const splitReject = (s: State, i: Inward, rejected: Qty, okStage: Inward['stage']) => {
  const bad = clean(rejected)
  const good = clean(combine(i.q, bad, -1))
  i.qcRejected = undefined
  if (!total(bad)) return move(i, okStage)
  if (!total(good)) return move(i, 'reject')
  s.inwards.push({ ...i, id: nextId(s, 'GEF'), q: bad, stage: 'reject', since: today() })
  i.q = good
  i.note = undefined
  move(i, okStage)
}

export const qcCheck = (s: State, id: string, rejected: Qty, note: string) => {
  const i = inwardOf(s, id, 'qc')
  if (Object.values(rejected).some(n => !(n >= 0))) fail('Quantity cannot be less than 0')
  if (!fits(rejected, i.q)) fail('Rejected quantity is more than received')
  if (total(rejected)) need(note.trim(), 'Write the reason for rejection')
  i.note = note.trim() || undefined
  i.qcNo = nextId(s, 'QC')
  i.qcDate = today()
  if (i.type === 'raw') {
    i.qcRejected = clean(rejected)
    move(i, 'approval')
  } else splitReject(s, i, rejected, 'stock')
}

export const approveQc = (s: State, id: string, ok: boolean) => {
  const i = inwardOf(s, id, 'approval')
  splitReject(s, i, ok ? (i.qcRejected ?? {}) : i.q, 'stock')
}

export const negotiate = (s: State, id: string, rate: number) => {
  const i = inwardOf(s, id, 'reject')
  if (i.type !== 'raw') fail('Only for raw material')
  if (i.decision) fail('Already decided')
  if (!(rate > 0)) fail('Enter the new rate')
  i.decision = 'negotiated'
  i.rate = rate
  move(i, 'stock')
}

export const debitNote = (s: State, id: string): string => {
  const i = inwardOf(s, id, 'reject')
  if (i.type !== 'raw') fail('Only for raw material')
  if (i.decision) fail('Already decided')
  i.decision = 'debit'
  i.debitNo = nextId(s, 'DN')
  // The vendor can send this quantity again.
  orderOf(s, i.order).dispatches.push({ id: nextId(s, 'VD'), line: i.line, date: today(), q: Object.fromEntries(Object.entries(i.q).map(([k, n]) => [k, -n])), entered: true, by: 'gate' })
  return i.debitNo
}

export const returnMaterial = (s: State, id: string) => {
  const i = inwardOf(s, id, 'reject')
  if (i.decision !== 'debit') fail('Make the debit note first')
  i.returned = today()
  move(i, 'done')
}

export interface RollIn { qty: number; cutShade?: string }

/** Material goes to stock. Every roll gets its own roll ID. */
export const stockIn = (s: State, id: string, a: { bin: string; rolls: RollIn[]; gsm?: string; width?: string; dyeShade?: string; reserve?: string; remarks?: string }): string[] => {
  const i = inwardOf(s, id, 'stock')
  const bin = need(find(s, 'bin', a.bin), 'Select the bin')
  if (a.rolls.some(r => !(r.qty > 0))) fail('Every roll needs a quantity')
  const sum = round(a.rolls.reduce((x, r) => x + r.qty, 0))
  if (sum !== total(i.q)) fail(`Rolls make ${sum}, but ${total(i.q)} was approved`)
  const item = orderOf(s, i.order).lines[i.line].ref
  move(i, 'done')
  return a.rolls.map(({ qty, cutShade = '' }) => {
    const roll = nextId(s, 'R')
    s.rolls.push({
      id: roll, item, qty, bal: qty, warehouse: bin.warehouse, bin: bin.id, date: today(), vendor: i.vendor, inward: i.id, source: i.type === 'job' ? 'job' : 'raw', rate: i.rate,
      gsm: a.gsm ?? '', width: a.width ?? '', dyeShade: a.dyeShade ?? '', cutShade, reserve: a.reserve ?? '', remarks: a.remarks ?? '',
    })
    return roll
  })
}

export const toUnpack = (s: State, id: string): string => {
  const i = inwardOf(s, id, 'stock')
  const o = orderOf(s, i.order)
  const l = o.lines[i.line]
  const lot = s.lots.find(x => x.id === l.ref)
  const sku = lot ?? { article: l.ref, colour: l.colour!, cup: l.cup ?? '' }
  const pack: Pack = { id: nextId(s, 'U'), kind: i.type === 'fg' ? 'fg' : 'own', lot: lot?.id ?? o.id, article: sku.article, colour: sku.colour, cup: sku.cup, q: { ...i.q }, vendor: i.vendor, issueDate: o.date, loc: 'unpack', since: today() }
  s.packs.push(pack)
  move(i, 'done')
  return pack.id
}

// ---- fabric and cutting

const tidyLines = (lines: SkuQty[], message: string): SkuQty[] => {
  const out = lines.map(l => ({ article: l.article, colour: l.colour, cup: l.cup, q: clean(l.q) })).filter(l => total(l.q))
  if (lines.some(l => Object.values(l.q).some(n => !(n >= 0)))) fail('Pieces cannot be less than 0')
  need(out.length, message)
  return out
}

/** Fabric issue: rolls for one or more item codes, with the pieces of each size. */
export const createChallan = (s: State, a: { lines: SkuQty[]; rolls: string[] }): string => {
  need(a.lines.length, 'Select at least one item code')
  const lines = tidyLines(a.lines, 'Enter the pieces of each size')
  if (lines.length < a.lines.length) fail('Every item code needs pieces')
  need(a.rolls.length, 'Select at least one roll')
  const rolls = a.rolls.map(id => {
    const r = need(s.rolls.find(x => x.id === id), `Roll ${id} not found`)
    if (r.bal <= 0) fail(`${id} is already used`)
    const taken = { id: r.id, item: r.item, qty: r.bal }
    r.bal = 0
    return taken
  })
  const id = nextId(s, 'FI')
  s.challans.push({ id, date: today(), lines, rolls, scanned: [] })
  for (const r of rolls) s.issues.push({ id: nextId(s, 'IS'), date: today(), kind: 'fabric', challanNo: id, vendor: '', item: r.item, qty: r.qty, ref: r.id })
  return id
}

export const scanRoll = (s: State, rollId: string): { challan: string; left: number } => {
  const code = rollId.trim().toUpperCase()
  const c = s.challans.find(x => x.rolls.some(r => r.id === code))
  if (!c) return fail(s.rolls.some(r => r.id === code) ? `${code} is not on any fabric challan` : `No roll with barcode ${code}`)
  if (c.scanned.includes(code)) fail(`${code} is already scanned`)
  c.scanned.push(code)
  const left = c.rolls.length - c.scanned.length
  if (!left) c.issuedOn = today()
  return { challan: c.id, left }
}

export interface PlanIn { fabric: string; type: FabricType; layer: number; table: string; person: string; lines: SkuQty[] }

/** Every row is one layer on one table and gets its own cut plan number. */
export const createPlans = (s: State, challanId: string, rows: PlanIn[]): string[] => {
  const c = need(s.challans.find(x => x.id === challanId), 'Select a fabric challan')
  if (!c.issuedOn) fail('Fabric is not scanned to cutting yet')
  if (c.plannedOn) fail('Cut plan is already made')
  if (!rows.some(r => r.type === 'MAIN')) fail('Add a row for the MAIN fabric')
  const plans = rows.map((r, i) => {
    need(r.fabric, `Row ${i + 1}: select the fabric`)
    need(r.table, `Row ${i + 1}: select the table`)
    need(r.person.trim(), `Row ${i + 1}: enter the master code`)
    if (!(r.layer >= 1)) fail(`Row ${i + 1}: enter the layer number`)
    return { ...r, person: r.person.trim().toUpperCase(), lines: tidyLines(r.lines, `Row ${i + 1}: enter the pieces`) }
  })
  c.plannedOn = today()
  return plans.map(p => {
    const id = nextId(s, 'CP')
    s.plans.push({ id, challan: c.id, date: today(), ...p })
    return id
  })
}

/** All lots of one item code on a cut plan. Lining makes no lots. */
export const makeLots = (s: State, planId: string, line: number, lots: { q: Qty; shade: string }[]): string[] => {
  const p = need(s.plans.find(x => x.id === planId), 'Cut plan not found')
  if (p.type !== 'MAIN') fail('Lots are made from the MAIN fabric')
  const l = need(p.lines[line], 'Row not found')
  if (l.lots) fail('Lots are already made')
  need(lots.length, 'Add at least one lot')
  const ids = lots.map((x, i) => {
    const q = positive(x.q, `Lot ${i + 1}: enter the pieces cut`)
    const id = nextId(s, 'NK')
    s.lots.push({ id, plan: p.id, article: l.article, colour: l.colour, cup: l.cup, q, person: p.person, table: p.table, shade: x.shade.trim(), rack: '', date: today(), loc: 'ready', since: today() })
    return id
  })
  l.lots = ids
  return ids
}

export const moveLot = (s: State, lotId: string, to: 'cutted1' | 'cutted2', rack = '') => {
  const code = lotId.trim().toUpperCase()
  const l = need(s.lots.find(x => x.id === code), `No lot with barcode ${code}`)
  const from = to === 'cutted1' ? 'ready' : 'cutted1'
  if (l.loc !== from) fail(to === 'cutted1' ? `${code} is already received` : l.loc === 'ready' ? `${code} is not received in Cutted 1 yet` : `${code} is already issued`)
  if (to === 'cutted1') l.rack = need(rack.trim().toUpperCase(), 'Enter the rack number')
  l.loc = to
  l.since = today()
}

// ---- unpack store to scan out

export const movePack = (s: State, id: string, to: 'branding' | 'wip' | 'packed') => {
  const p = need(s.packs.find(x => x.id === id), `${id} not found`)
  const ok = to === 'packed' ? p.loc === 'wip'
    : to === 'branding' ? p.loc === 'unpack' && p.kind === 'fg'
      : p.kind === 'fg' ? p.loc === 'branding' : p.loc === 'unpack'
  if (!ok) fail(`${id} cannot do this step now`)
  p.loc = to
  p.since = today()
}

export const scanOut = (s: State, id: string) => {
  const code = id.trim().toUpperCase()
  const p = need(s.packs.find(x => x.id === code), `No goods with barcode ${code}`)
  if (p.loc === 'out') fail(`${code} is already scanned out`)
  if (p.loc !== 'packed') fail(`${code} is not packed yet`)
  p.loc = 'out'
  p.since = today()
}
