import { cutPages } from '../modules/purchase/po-copy'
import { describe, expect, it } from 'vitest'
import { amountOf, balanceOf, datesOf, inParts, lastRate, oneDate, poFileName, poMessage, qtyByUnit, showPaisa, startRate, totalsOf, withColour, type Po } from './po'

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
    expect([startRate({ V001: { i1: '5' } }, orders, 'V001', 'i1'), startRate({ V001: { i1: '5' } }, orders, 'V002', 'i1')]).toEqual(['5', '8'])
    expect([lastRate(orders, 'V001', 'i1'), lastRate(orders, 'V001', 'i2')]).toEqual(['7', ''])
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
