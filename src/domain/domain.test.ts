import { beforeEach, describe, expect, it } from 'vitest'
import * as act from './actions'
import { allStages, expectedPcs, shortages, splitBySize, stockOf, toDispatch, toReceive, total, vendorMaterial } from './logic'
import { checkUpload, MASTERS } from './masters'
import { REPORTS } from './reports'
import { sampleState } from './sample'
import type { State } from './types'

let s: State
beforeEach(() => { s = sampleState() })
const po = (qty = 100) => {
  const id = act.createPO(s, { vendor: 'V001', due: act.dayOffset(5), terms: '', lines: [{ item: 'i4', article: 'a1', qty, rate: 10 }] })
  act.decidePO(s, id, 'approved')
  act.decidePO(s, id, 'sent')
  return id
}

describe('purchase and receiving', () => {
  it('puts stock in only after QC approval', () => {
    const ge = act.gateDirect(s, po(), 0, { '-': 100 }, 'C1')
    expect(() => act.stockIn(s, ge, { bin: 'bi1', parts: [100] })).toThrow()
    act.materialReceived(s, ge, { '-': 100 })
    act.qcCheck(s, ge, { '-': 30 }, 'Holes')
    act.approveQc(s, ge, true)
    expect(() => act.stockIn(s, ge, { bin: 'bi1', parts: [100] })).toThrow(/70/)
    act.stockIn(s, ge, { bin: 'bi1', parts: [40, 30] })
    expect(stockOf(s, 'i4')).toBe(70)
  })

  it('negotiated goods come in at the new rate, debited goods stay pending on the P.O.', () => {
    const id = po()
    const order = s.orders.find(o => o.id === id)!
    const reject = (n: number) => {
      const ge = act.gateDirect(s, id, 0, { '-': n }, 'C1')
      act.materialReceived(s, ge, { '-': n })
      act.qcCheck(s, ge, { '-': n }, 'Shade')
      act.approveQc(s, ge, true)
      return ge
    }
    const a = reject(60), b = reject(40)
    act.negotiate(s, a, 7)
    const [roll] = act.stockIn(s, a, { bin: 'bi1', parts: [60] })
    expect(s.rolls.find(r => r.id === roll)!.rate).toBe(7)
    act.debitNote(s, b)
    act.returnMaterial(s, b)
    expect(total(toReceive(s, order, 0))).toBe(40)
    expect(total(toDispatch(order, 0))).toBe(40)
    expect(stockOf(s, 'i4')).toBe(60)
  })

  it('a short count at MR can be sent later', () => {
    const id = po()
    const ge = act.gateDirect(s, id, 0, { '-': 100 }, 'C1')
    act.materialReceived(s, ge, { '-': 90 })
    const order = s.orders.find(o => o.id === id)!
    expect(total(toDispatch(order, 0))).toBe(10)
    expect(total(toReceive(s, order, 0))).toBe(10)
  })
})

describe('vendor login', () => {
  it('follows the status order and keeps the balance', () => {
    const id = po(1000)
    expect(() => act.vendorDispatch(s, 'V001', id, 0, { '-': 1 })).toThrow()
    expect(() => act.vendorStatus(s, 'V001', id, 'done')).toThrow()
    expect(() => act.vendorStatus(s, 'V002', id, 'accepted')).toThrow(/not found/)
    act.vendorStatus(s, 'V001', id, 'accepted')
    act.vendorStatus(s, 'V001', id, 'process')
    act.vendorDispatch(s, 'V001', id, 0, { '-': 400 })
    const order = s.orders.find(o => o.id === id)!
    expect(total(toDispatch(order, 0))).toBe(600)
    expect(() => act.vendorDispatch(s, 'V001', id, 0, { '-': 601 })).toThrow(/balance/)
    // Vendor status never changes our stock or our received quantity.
    expect(total(toReceive(s, order, 0))).toBe(1000)
  })

  it('a rejected order moves to another vendor together with its material', () => {
    const id = act.issueByOrder(s, { vendor: 'V004', due: act.dayOffset(5), lots: ['L-0004'] })
    act.vendorStatus(s, 'V004', id, 'rejected', 'No capacity')
    act.changeVendor(s, id, 'V005')
    expect(s.issues.filter(i => i.ref === id).every(i => i.vendor === 'V005')).toBe(true)
  })
})

describe('job work', () => {
  it('sends material by BOM and returns with a new roll ID', () => {
    const grey = stockOf(s, 'i3')
    const id = act.createJob(s, { vendor: 'V003', due: act.dayOffset(5), item: 'i2', qty: 100, rate: 32 })
    expect(stockOf(s, 'i3')).toBe(grey - 105)
    const ge = act.gateDirect(s, id, 0, { '-': 100 }, 'C1')
    act.materialReceived(s, ge, { '-': 100 })
    act.qcCheck(s, ge, {}, '')
    const [roll] = act.stockIn(s, ge, { bin: 'bi1', parts: [100] })
    expect(s.rolls.find(r => r.id === roll)).toMatchObject({ item: 'i2', source: 'job', bal: 100 })
  })

  it('does not issue more than the stock, and changes nothing', () => {
    expect(() => act.createJob(s, { vendor: 'V003', due: act.dayOffset(5), item: 'i2', qty: 99999, rate: 32 })).toThrow(/in stock/)
  })
})

describe('cutting to scan out', () => {
  it('runs one roll through every step', () => {
    const before = stockOf(s, 'i1')
    const c = act.createChallan(s, { article: 'a1', colour: 'fo1', cup: 'cu1', rolls: ['R-0006'] })
    expect(stockOf(s, 'i1')).toBe(before - 125)
    expect(() => act.createPlan(s, c, [{ person: 'A', table: 'ta1', q: { s1: 1 } }])).toThrow(/scanned/)
    act.scanRoll(s, 'r-0006 ')
    const challan = s.challans.find(x => x.id === c)!
    expect(expectedPcs(s, challan)).toBe(500)
    const p = act.createPlan(s, c, [{ person: 'A', table: 'ta1', q: splitBySize(s, 'a1', 500) }])
    const lot = act.makeLot(s, p, 0, { s1: 80, s2: 160 })
    expect(() => act.moveLot(s, lot, 'cutted2')).toThrow(/Cutted 1/)
    act.moveLot(s, lot, 'cutted1')
    act.moveLot(s, lot, 'cutted2')
    const hooks = stockOf(s, 'i5')
    const o = act.issueByOrder(s, { vendor: 'V004', due: act.dayOffset(9), lots: [lot] })
    expect(stockOf(s, 'i5')).toBe(hooks - 240)
    const ge = act.gateDirect(s, o, 0, { s1: 80, s2: 100 }, 'C9')
    act.materialReceived(s, ge, { s1: 80, s2: 100 })
    act.qcCheck(s, ge, { s2: 10 }, 'Stain')
    const u = act.toUnpack(s, ge)
    expect(s.packs.find(x => x.id === u)!.q).toEqual({ s1: 80, s2: 90 })
    expect(() => act.movePack(s, u, 'branding')).toThrow()
    act.movePack(s, u, 'wip')
    expect(() => act.scanOut(s, u)).toThrow(/packed/)
    act.movePack(s, u, 'packed')
    act.scanOut(s, u)
    expect(() => act.scanOut(s, u)).toThrow(/already/)
  })

  it('imported goods need branding before packing', () => {
    const fg = s.packs.find(p => p.kind === 'fg')!
    expect(() => act.movePack(s, fg.id, 'wip')).toThrow()
    act.movePack(s, fg.id, 'branding')
    act.movePack(s, fg.id, 'wip')
    expect(fg.loc).toBe('wip')
  })

  it('splits sizes without losing a piece', () => {
    for (const n of [0, 1, 7, 100, 501]) expect(total(splitBySize(s, 'a1', n))).toBe(n)
  })
})

describe('reports', () => {
  it('total cut inline is the sum of its three reports, and matches the all godown report', () => {
    const pcs = (id: string) => REPORTS.find(r => r.id === id)!.rows(s).reduce((n, r) => n + Number(r.pcs), 0)
    const sum = pcs('article-fabric-issue') + pcs('cut-plan') + pcs('ready-lot')
    expect(sum).toBeGreaterThan(0)
    expect(pcs('cut-inline')).toBe(sum)
    expect(allStages(s).reduce((n, r) => n + r.cutInline, 0)).toBe(sum)
  })

  it('uses the shortage formulas of the Excel sheet', () => {
    const r = { article: '', colour: '', cup: '', size: '', msl: 40, pendingOrder: 10, dispatch: 20, main: 15, wip: 0, unpack: 5, inline: 50, cutted: 0, cutInline: 0 }
    expect(shortages(r)).toEqual({ dispatchShort: 30, mainToDispatch: 15, mainShort: 25, unpackShort: 35, inlineShort: 10 })
  })

  it('every report runs and fills its columns', () => {
    for (const r of REPORTS) {
      const rows = r.rows(s)
      expect(rows.length, r.id).toBeGreaterThan(0)
      for (const row of rows) for (const c of r.columns) if (r.id !== 'cut-inline') expect(row[c.key], `${r.id}.${c.key}`).not.toBeUndefined()
    }
  })

  it('no stock or vendor balance in the sample is below 0', () => {
    expect(s.rolls.every(r => r.bal >= 0)).toBe(true)
    expect(vendorMaterial(s).every(r => r.balance >= 0)).toBe(true)
    expect(allStages(s).every(r => r.inline >= 0)).toBe(true)
  })
})

describe('masters', () => {
  it('has M1 to M26, each with data', () => {
    expect(MASTERS.map(m => m.no)).toEqual(Array.from({ length: 26 }, (_, i) => `M${i + 1}`))
    for (const m of MASTERS) expect(Array.isArray(s.masters[m.key]), m.key).toBe(true)
  })

  it('checks an MSL sheet and saves only the good rows', () => {
    const sheet = [
      ['Article', 'Colour', 'Cup', 'Size', 'MSL'],
      ['Demo Daisy', 'Black', 'B', 30, 55],
      ['Demo Daisy', 'Black', 'B', 32, 40],
      ['Demo Tulip', 'Skin', 'B', 34, 25],
      ['Demo Tulip', 'Skin', 'B', 36, null],
      ['Nobody', 'Skin', 'B', 36, 5],
    ]
    const rows = checkUpload(s, 'msl', sheet)
    expect(rows.map(r => r.result)).toEqual(['Changed', 'Same', 'New', 'Wrong', 'Wrong'])
    expect(rows[0].message).toContain('40 → 55')
    expect(act.saveUpload(s, 'msl', rows)).toBe(2)
    expect(s.masters.msl.find(m => m.article === 'a1' && m.colour === 'fo1' && m.cup === 'cu1' && m.size === 's1')!.msl).toBe('55')
  })

  it('gives a new vendor an ID and blocks repeats', () => {
    expect(act.saveMaster(s, 'vendor', { name: 'New One', type: 'Stitching', password: 'x' })).toBe('V007')
    expect(() => act.saveMaster(s, 'vendor', { name: 'new one', type: 'Stitching', password: 'x' })).toThrow(/Already/)
    expect(() => act.saveMaster(s, 'article', { name: 'X' })).toThrow(/FG software/)
  })
})
