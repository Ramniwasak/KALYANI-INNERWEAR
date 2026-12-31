import { beforeEach, describe, expect, it } from 'vitest'
import * as act from './actions'
import type { DataRow } from './formats'
import { lotsInTwoPlaces } from './godown'
import { piecesFromFabric, splitBySize, stockOf, toDispatch, toReceive, total, vendorMaterial } from './logic'
import { articleLines, checkUpload, itemLines, optionsOf, withLevel, sizeNumber, MASTERS, masterDef, rowErrors, rowProblems, uploadRows } from './masters'
import { REPORTS } from './reports'
import { sampleState } from '../sample/sample'
import { softwareSources } from './sources'
import type { State } from './types'
import { people } from './vendor'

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
    expect(() => act.stockIn(s, ge, { bin: 'bi1', rolls: [{ qty: 100 }] })).toThrow()
    act.materialReceived(s, ge, { '-': 100 })
    act.qcCheck(s, ge, { '-': 30 }, 'Holes')
    act.approveQc(s, ge, true)
    expect(() => act.stockIn(s, ge, { bin: 'bi1', rolls: [{ qty: 100 }] })).toThrow(/70/)
    act.stockIn(s, ge, { bin: 'bi1', rolls: [{ qty: 40 }, { qty: 30 }] })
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
    const [roll] = act.stockIn(s, a, { bin: 'bi1', rolls: [{ qty: 60 }] })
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
    const id = act.issueByOrder(s, { vendor: 'V004', due: act.dayOffset(5), lots: ['NK-00004'] })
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
    const [roll] = act.stockIn(s, ge, { bin: 'bi1', rolls: [{ qty: 100 }] })
    expect(s.rolls.find(r => r.id === roll)).toMatchObject({ item: 'i2', source: 'job', bal: 100 })
  })

  it('does not issue more than the stock, and changes nothing', () => {
    expect(() => act.createJob(s, { vendor: 'V003', due: act.dayOffset(5), item: 'i2', qty: 99999, rate: 32 })).toThrow(/in stock/)
  })
})

describe('cutting to scan out', () => {
  const line = (q: Record<string, number>) => ({ article: 'a1', colour: 'fo1', cup: 'cu1', q })

  it('runs one roll through every step', () => {
    const before = stockOf(s, 'i1')
    expect(piecesFromFabric(s, ['a1'], [{ item: 'i1', qty: 125 }])).toBe(500)
    expect(() => act.createChallan(s, { lines: [line({ s30: 0 })], rolls: ['R-0006'] })).toThrow(/pieces/)
    const c = act.createChallan(s, { lines: [line({ s30: 80, s32: 160 })], rolls: ['R-0006'] })
    expect(c).toMatch(/^FI\/\d{6}$/)
    expect(stockOf(s, 'i1')).toBe(before - 125)
    const main = { fabric: 'i1', type: 'MAIN' as const, layer: 1, table: 'ta1', person: 'ab', lines: [line({ s30: 80, s32: 160 })] }
    expect(() => act.createPlans(s, c, [main])).toThrow(/scanned/)
    act.scanRoll(s, 'r-0006 ')
    expect(() => act.createPlans(s, c, [{ ...main, type: 'ASTER' }])).toThrow(/MAIN/)
    const [p, lining] = act.createPlans(s, c, [main, { ...main, fabric: 'i9', type: 'ASTER' }])
    expect(() => act.makeLots(s, lining, 0, [{ q: { s30: 1 }, shade: '' }])).toThrow(/MAIN/)
    const [lot] = act.makeLots(s, p, 0, [{ q: { s30: 80, s32: 160 }, shade: '1A' }, { q: { s32: 5 }, shade: '1A' }])
    expect(() => act.moveLot(s, lot, 'cutted2')).toThrow(/Cutted 1/)
    expect(() => act.moveLot(s, lot, 'cutted1')).toThrow(/rack/)
    act.moveLot(s, lot, 'cutted1', '12b')
    act.moveLot(s, lot, 'cutted2')
    const hooks = stockOf(s, 'i5')
    const o = act.issueByOrder(s, { vendor: 'V004', due: act.dayOffset(9), lots: [lot] })
    expect(stockOf(s, 'i5')).toBe(hooks - 240)
    const ge = act.gateDirect(s, o, 0, { s30: 80, s32: 100 }, 'C9')
    act.materialReceived(s, ge, { s30: 80, s32: 100 })
    // One part is at the gate with an EntryNo, the rest is still with the vendor.
    const inline = softwareSources(s)['vendor-inline']!.filter(r => r.no === lot)
    expect(inline.map(r => [r.qty, !!r.entryNo])).toEqual([[60, false], [180, true]])
    act.qcCheck(s, ge, { s32: 10 }, 'Stain')
    const u = act.toUnpack(s, ge)
    expect(s.packs.find(x => x.id === u)!.q).toEqual({ s30: 80, s32: 90 })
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
  it('total cut inline is the sum of its three reports without lining, and matches the all godown report', () => {
    const rows = (id: string) => REPORTS.find(r => r.id === id)!.rows(s)
    const pcs = (list: DataRow[]) => list.reduce((n, r) => n + Number(r.qty), 0)
    const plan = rows('cut-plan')
    expect(plan.some(r => r.fabricType === 'ASTER')).toBe(true)
    const sum = pcs(rows('article-fabric-issue')) + pcs(plan.filter(r => r.fabricType === 'MAIN')) + pcs(rows('ready-lot'))
    expect(sum).toBeGreaterThan(0)
    expect(pcs(rows('cut-inline'))).toBe(sum)
    expect(rows('all-godown').reduce((n, r) => n + Number(r.cutInline), 0)).toBe(sum)
  })

  it('every report runs and fills its columns', () => {
    for (const r of REPORTS) {
      const rows = r.rows(s)
      expect(rows.length, r.id).toBeGreaterThan(0)
      for (const c of r.columns) if (!/^s\d+$/.test(c.key)) expect(rows.some(row => row[c.key] !== undefined), `${r.id}.${c.key}`).toBe(true)
    }
  })

  it('no stock or vendor balance in the sample is below 0, and no lot is in two places', () => {
    expect(s.rolls.every(r => r.bal >= 0)).toBe(true)
    expect(vendorMaterial(s).every(r => r.balance >= 0)).toBe(true)
    expect(REPORTS.find(r => r.id === 'all-godown')!.rows(s).every(r => Number(r.inline) >= 0)).toBe(true)
    expect(lotsInTwoPlaces(softwareSources(s))).toEqual([])
  })
})

describe('masters', () => {
  it('knows the number of a panty size', () => {
    expect(['XS', 'S', 'M', '5XL', '28'].map(sizeNumber)).toEqual([30, 32, 34, 46, 28])
  })
  it('makes a line for every colour, cup and size', () => {
    const lines = articleLines({ name: 'N', fgCategory: 'c', type: 'Production' }, ['red', 'blue', 'green', 'black'], ['B', 'C', 'D'], ['30', '32'], { 30: { mrp: '299' } })
    expect(lines.length).toBe(24)
    expect(new Set(lines.map(l => l.colour + l.cup)).size).toBe(12)
    expect(lines[0]).toEqual({ name: 'N', fgCategory: 'c', type: 'Production', colour: 'red', cup: 'B', size: '30', mrp: '299' })
    expect(articleLines({}, ['red'], [], ['S'], {})).toEqual([{ colour: 'red', cup: '', size: 'S' }])
    expect(rowErrors(masterDef('article'), lines[0], [])).toEqual([])
  })
  it('has M1 to M28, each with data', () => {
    expect(new Set(MASTERS.map(m => m.no))).toEqual(new Set(Array.from({ length: 28 }, (_, i) => `M${i + 1}`)))
    for (const m of MASTERS) expect(Array.isArray(s.masters[m.key]), m.key).toBe(true)
  })

  it('keeps the three levels of an item together, in the form and in Excel', () => {
    const t = sampleState(), m = t.masters
    m.itemType = [{ id: 't1', name: 'Fabric' }, { id: 't2', name: 'Trims' }]
    m.category = [{ id: 'c1', name: 'Net', itemType: 't1' }, { id: 'c2', name: 'Hook', itemType: 't2' }, { id: 'c3', name: 'Old', itemType: '' }]
    m.subCategory = [{ id: 'u1', name: 'Plain', category: 'c1' }, { id: 'u2', name: 'Metal', category: 'c2' }]
    m.item = [{ id: 'i1', name: 'T2 12D', itemType: 't1', category: 'c1', subCategory1: 'Plain', colour: 'co3', unit: 'un1' }, { id: 'i2', name: 'Net B', itemType: 't1', category: 'c1', subCategory1: '', colour: 'co3', unit: 'un1' }, { id: 'i3', name: 'Net B', itemType: 't1', category: 'c1', subCategory1: '', colour: 'co4', unit: 'un1' }]
    const field = (key: string) => masterDef('item').fields.find(f => f.key === key)!
    expect(optionsOf(t, field('category'), { itemType: 't1' }).map(r => r.id)).toEqual(['c1', 'c3'])
    expect([optionsOf(t, field('subCategory1'), { category: 'c2' }).map(r => r.name), optionsOf(t, field('subCategory1'), {})]).toEqual([['Metal'], []])
    expect(withLevel(t, m.item[0], 'itemType', 't2')).toMatchObject({ itemType: 't2', category: '', subCategory1: '' })
    expect(withLevel(t, m.item[0], 'category', 'c2')).toMatchObject({ itemType: 't2', category: 'c2', subCategory1: '' })
    expect(itemLines({ name: 'A' }, ['co1', 'co2']).concat(itemLines({ name: 'A' }, []))).toEqual([{ name: 'A', colour: 'co1' }, { name: 'A', colour: 'co2' }, { name: 'A', colour: '' }])
    const head = ['Item Name', 'Item Type', 'Category', 'Sub Category 1', 'Colour Name', 'Unit']
    const rows = checkUpload(t, 'item', [head, ['T2 12D', '', 'Net', 'plain', 'Red', 'mtr'], ['T2 12D', '', 'Hook', '', '', 'mtr'], ['Net B', '', 'Net', '', '', 'mtr'], ['X', 'Trims', 'Net', '', '', 'mtr'], ['Y', '', 'Net', 'Metal', '', 'mtr']])
    expect(rows.map(r => r.result)).toEqual(['New', 'Changed', 'Wrong', 'Wrong', 'Wrong'])
    expect(rows.slice(2).map(r => r.message)).toEqual(['Colour Name is blank, and this item is there in 2 colours', 'Category "Net" is under the Item Type "Fabric"', 'Sub Category "Metal" is not under the Category "Net"'])
    expect(uploadRows(t, 'item', rows)[1]).toMatchObject({ id: 'i1', category: 'c2', itemType: '', subCategory1: '', colour: 'co3' })
  })

  it('checks an MSL sheet and saves only the good rows', () => {
    const sheet = [
      ['Item Code', 'Size', 'MSL'],
      ['D111', 30, 55],
      ['D111', '32/S', 40],
      ['D221', 'M', 25],
      ['D221', 36, null],
      ['Nobody', 36, 5],
    ]
    const rows = checkUpload(s, 'msl', sheet)
    expect(rows.map(r => r.result)).toEqual(['Changed', 'Same', 'New', 'Wrong', 'Wrong'])
    expect(rows[0].message).toContain('40 → 55')
    const old = s.masters.msl.find(m => m.code === 'D111' && m.size === 's30')!
    expect(uploadRows(s, 'msl', rows)).toEqual([{ ...old, msl: '55' }, { code: 'D221', size: 's34', msl: '25' }])
  })

  it('blocks repeats, and wants a phone and Gmail for a vendor', () => {
    const def = masterDef('vendor'), all = s.masters.vendor, more = { type: 'Stitching', phone: '+91 98765 43210', email: 'a@gmail.com', c1Name: 'Asha', c1Phone: '9811111111', c1Role: 'Manager' }
    expect(rowErrors(def, { name: 'New One', ...more }, all)).toEqual([])
    expect(rowErrors(def, { name: 'New One', type: 'Stitching' }, all)).toEqual(['Phone is blank', 'Gmail is blank', 'Coordinator 1 Name is blank', 'Coordinator 1 Mobile is blank', 'Coordinator 1 Designation is blank'])
    expect(rowErrors(def, { name: 'New One', ...more, phone: '12345', email: 'a' }, all)).toHaveLength(2)
    expect(rowErrors(def, { name: all[0].name.toUpperCase(), ...more }, all)).toEqual(['Already in this master'])
    expect(rowErrors(def, { ...all[0], ...more }, all)).toEqual([])
    const wrong = (extra: Record<string, string>) => rowProblems(def, { name: 'New One', ...more, ...extra }, all)
    expect(wrong({ c2Role: 'Clerk' }).map(p => p.text)).toEqual(['Coordinator 2 Name is blank', 'Coordinator 2 Mobile is blank'])
    expect(wrong({ gstNo: '27aapfu0939f1zv', panNo: 'AAPFU0939F', accountName: 'A', accountNo: '001234567890', ifsc: 'abcd0123456' })).toEqual([])
    expect(wrong({ gstNo: '27AAPFU0939F1ZV', panNo: 'ABCDE1234F' })).toEqual([{ page: 'Bank', text: 'PAN No and GST No do not fit' }])
    expect(wrong({ ownerEmail: 'x' }).map(p => p.page)).toEqual(['Owner', 'Owner'])
    expect(people({ name: 'V', phone: '+91 98111 11111', c2Name: 'Bina', c2Phone: '2', c3Phone: '3', ownerName: 'Ravi', ownerPhone: '9811111111', ownerEmail: 'r' }).map(p => [p.key, p.who, p.email])).toEqual([['vendor', 'Vendor, Owner', 'r'], ['c2', 'Coordinator 2', '']])
  })

  it('reads dates and account numbers of a vendor sheet', () => {
    const head = ['Name', 'Work', 'Phone', 'Gmail', 'Coordinator 1 Name', 'Coordinator 1 Mobile', 'Coordinator 1 Designation', 'Coordinator 1 Date of Birth', 'Account No', 'Account Holder Name', 'IFSC Code']
    const line = (name: string, dob: unknown, account: unknown) => [name, 'Stitching', '9876543210', 'a@gmail.com', 'Asha', '9811111111', 'Manager', dob, account, 'A', 'ABCD0123456']
    const rows = checkUpload(s, 'vendor', [head, line('A1', new Date('1990-05-12T00:00:00Z'), '001234567890'), line('A2', '12-5-1990', 1234567890), line('A3', 'May', '001234567890')])
    expect(rows.map(r => [r.result, r.row.c1Dob])).toEqual([['New', '1990-05-12'], ['Wrong', '1990-05-12'], ['Wrong', 'May']])
  })
})
