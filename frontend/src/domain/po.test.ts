import { cutPages } from '../modules/purchase/po-copy'
import { describe, expect, it } from 'vitest'
import { amountOf, balanceOf, datesOf, inParts, oneDate, poFileName, poMessage, qtyByUnit, showPaisa, startRate, totalsOf, withColour, type Po, type PoItem } from './po'

describe('purchase order', () => {
  it('counts money like the server', () => {
    // The same numbers are in backend/purchase/tests.py
    expect(amountOf({ qty: '1.005', rate: '100' })).toBe(10050n)
    expect(amountOf({ qty: '0.5', rate: '0.01' })).toBe(1n)
    const t = totalsOf([{ qty: '120.5', rate: '245.75', gst: '5' }, { qty: '333', rate: '0.335', gst: '12' }], '150')
    expect([t.sub, t.gst, t.net]).toEqual([2972444n, 149403n, 3136847n])
    expect(showPaisa(t.net)).toBe('31,368.47')
    expect(totalsOf([{ qty: '', rate: 'x', gst: '' }], '').net).toBe(0n)
  })
  it('writes the colour of an item once', () => {
    expect([withColour('T2 12D', 'Red'), withColour('Net red', 'Red'), withColour('Hook', '')]).toEqual(['T2 12D, Red', 'Net red', 'Hook'])
  })
  it('keeps units apart', () => {
    expect(qtyByUnit([{ qty: '100', unit: 'KG' }, { qty: '20.5', unit: 'KG' }, { qty: '500', unit: 'PCS' }, { qty: '', unit: 'BOX' }])).toBe('120.5 KG + 500 PCS')
  })
  it('finds the last rate of a vendor', () => {
    const po = (vendor: string, status: string, rate: string) => ({ vendor, status, lines: [{ item: 'i1', rate }] }) as unknown as Po
    const orders = [po('V001', 'Destroyed', '9'), po('V002', 'Sent', '8'), po('V001', 'Sent', '7'), po('V001', 'Sent', '6')]
    const item = (id: string, more = {}) => ({ id, unit: 'KGS', kind: '', gsm: '200', width: '60', ...more }) as PoItem
    const lists = { prices: { V001: { i1: '5' } }, priceUnits: {} }, none = { prices: {}, priceUnits: {} }
    expect([startRate(lists, orders, 'V001', item('i1'), ''), startRate(lists, orders, 'V002', item('i1'), '')].map(x => x.rate)).toEqual(['5', '8'])
    expect([startRate(none, orders, 'V001', item('i1'), ''), startRate(none, orders, 'V001', item('i2'), '')].map(x => x.rate)).toEqual(['7', ''])
    const net = item('i1', { kind: 'KG' })
    expect(startRate({ prices: { V1: { i1: '320' } }, priceUnits: {} }, [], 'V1', net, 'MTR')).toEqual({ rate: '97.536', from: '320.00 / KGS', vendor: true })
    expect(startRate({ prices: { V1: { i1: '100' } }, priceUnits: { V1: { i1: 'MTR' } } }, [], 'V1', net, 'MTR')).toEqual({ rate: '100', from: '', vendor: true })
  })
})

describe('what the vendor still has to send', () => {
  it('is exact to the third digit and never below 0', () => {
    expect([['120.5', '100.3'], ['1', '1'], ['1', '2'], ['0.3', '0.1']].map(([qty, dispatched]) => balanceOf({ qty, dispatched }))).toEqual(['20.2', '0', '0', '0.2'])
    expect([inParts([{ qty: '2', dispatched: '1' }]), inParts([{ qty: '2', dispatched: '2' }]), inParts([{ qty: '2', dispatched: '0' }])]).toEqual([true, false, false])
  })
  it('writes the WhatsApp message without rates', () => {
    const line = { itemName: 'Power net', qty: '120.5', unit: 'KG', rate: '245.75', delivery: '2027-01-15' } as Po['lines'][number]
    const o = { id: 'DEC26/0001', date: '2026-12-30', vendorName: 'Test Fabrics', lines: [line] }
    expect(poMessage(o)).toBe('Hello Test Fabrics,\n\nPlease find our Purchase Order DEC26/0001 of 30 Dec 2026.\n\n1. Power net: 120.5 KG\n\nDelivery date: 15 Jan 2027\n\nPlease confirm the order.\n\nKalyani')
    const mixed = poMessage({ ...o, lines: [{ ...line, technicalName: 'Nylon Spandex', colour: 'Red' }, { ...line, delivery: '2027-01-20' }, { ...line, delivery: '' }] })
    expect(mixed).toContain('1. Nylon Spandex, Red: 120.5 KG, delivery 15 Jan 2027\n2. Power net: 120.5 KG, delivery 20 Jan 2027\n3. Power net: 120.5 KG\n\nPlease')
    expect(datesOf([{ delivery: '2027-01-20' }, { delivery: '' }, { delivery: '2027-01-15' }, { delivery: '2027-01-15' }])).toEqual(['2027-01-15', '2027-01-20'])
    expect([oneDate([]), oneDate([{ delivery: 'x' }, { delivery: 'x' }]), oneDate([{ delivery: 'x' }, { delivery: '' }])]).toEqual(['', 'x', ''])
    expect(poMessage({ ...o, lines: Array(17).fill(line) })).toContain('and 2 more items')
    expect(poFileName(o)).toBe('PO DEC26-0001.pdf')
  })
  it('cuts pages between rows', () => {
    expect(cutPages(900, [100], 1000)).toEqual([[0, 900]])
    expect(cutPages(2300, [400, 950, 1100, 1900, 2050], 1000)).toEqual([[0, 950], [950, 1900], [1900, 2300]])
    expect(cutPages(2300, [], 1000)).toEqual([[0, 1000], [1000, 2000], [2000, 2300]])
  })
})
