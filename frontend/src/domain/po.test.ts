import { describe, expect, it } from 'vitest'
import { amountOf, balanceOf, inParts, lastRate, qtyByUnit, showPaisa, totalsOf, type Po } from './po'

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
  it('keeps units apart', () => {
    expect(qtyByUnit([{ qty: '100', unit: 'KG' }, { qty: '20.5', unit: 'KG' }, { qty: '500', unit: 'PCS' }, { qty: '', unit: 'BOX' }])).toBe('120.5 KG + 500 PCS')
  })
  it('finds the last rate of a vendor', () => {
    const po = (vendor: string, status: string, rate: string) => ({ vendor, status, lines: [{ item: 'i1', rate }] }) as unknown as Po
    const orders = [po('V001', 'Destroyed', '9'), po('V002', 'Sent', '8'), po('V001', 'Sent', '7'), po('V001', 'Sent', '6')]
    expect([lastRate(orders, 'V001', 'i1'), lastRate(orders, 'V001', 'i2')]).toEqual(['7', ''])
  })
})

describe('what the vendor still has to send', () => {
  it('is exact to the third digit and never below 0', () => {
    expect([['120.5', '100.3'], ['1', '1'], ['1', '2'], ['0.3', '0.1']].map(([qty, dispatched]) => balanceOf({ qty, dispatched }))).toEqual(['20.2', '0', '0', '0.2'])
    expect([inParts([{ qty: '2', dispatched: '1' }]), inParts([{ qty: '2', dispatched: '2' }]), inParts([{ qty: '2', dispatched: '0' }])]).toEqual([true, false, false])
  })
})
