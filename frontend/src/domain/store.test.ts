import { describe, expect, it } from 'vitest'
import { add, byItem, cameOf, fillCheck, joinPicks, lastSaved, pendingOf, qcStatus, takeFrom, type Check, type Roll } from './store'

const roll = (id: string, available: string, date = '2027-01-01', item = 'i1') => ({ id, item, available, date, name: 'Net', colour: 'Red', unit: 'KG', qc: '0', hold: '0', rejected: '0' }) as Roll

describe('store', () => {
  it('adds quantities without small errors', () => expect(add(['0.1', '0.2', ''])).toBe(0.3))
  it('takes the oldest roll first, or the newest for LIFO', () => {
    const rolls = [roll('R3', '50', '2027-01-03'), roll('R1', '20'), roll('R2', '30.5'), roll('R9', '9', '2026-01-01', 'other')]
    expect(takeFrom(rolls, 'i1', 40, false)).toEqual({ picks: [{ stock: 'R1', qty: '20' }, { stock: 'R2', qty: '20' }], short: 0 })
    expect(takeFrom(rolls, 'i1', 60, true).picks).toEqual([{ stock: 'R3', qty: '50' }, { stock: 'R2', qty: '10' }])
    expect(takeFrom([roll('F0101202710000', '5'), roll('F010120279999', '5')], 'i1', 5, false).picks[0].stock).toBe('F010120279999')
    expect(takeFrom(rolls, 'i1', 200, false).short).toBe(99.5)
    expect(takeFrom(rolls, 'i1', 5, false, [{ stock: 'R1', qty: '18' }]).picks).toEqual([{ stock: 'R1', qty: '2' }, { stock: 'R2', qty: '3' }])
  })
  it('keeps a roll once in an issue', () => expect(joinPicks([{ stock: 'R1', qty: '1.5' }], [{ stock: 'R1', qty: '2' }, { stock: 'R2', qty: '1' }])).toEqual([{ stock: 'R1', qty: '3.5' }, { stock: 'R2', qty: '1' }]))
  it('works out the accepted quantity from what is rejected and held', () => {
    const none = { accepted: '', rejected: '', hold: '', reason: '' }
    expect(fillCheck('900', { ...none, rejected: '30' }, { hold: '20' }).accepted).toBe('850')
    expect(fillCheck('900', none, { accepted: '5' }).accepted).toBe('5')
    expect(fillCheck('10', none, { rejected: '12' }).accepted).toBe('0')
  })
  it('says what a PO and a QC wait for', () => {
    const of = (...s: string[]) => qcStatus(s.map(status => ({ status }) as Check))
    expect([of('Approved', 'Submitted'), of('Reversed', 'Pending'), of('Approved', 'Reversed'), of('Reversed')]).toEqual(['Submitted', 'Pending', 'Approved', 'Reversed'])
    expect([cameOf([{ qty: '1000' }]), cameOf([{ qty: '1000', received: '900' }]), cameOf([{ qty: '5', received: '6' }])]).toEqual(['Not received', 'Part received', 'Received'])
    expect([pendingOf({ qty: '1000', received: '900' }), pendingOf({ qty: '5', received: '6' })]).toEqual([100, 0])
    expect(lastSaved([{ savedOn: '2027-01-01T10' }, { savedOn: '2027-01-02T09' }])).toBe('2027-01-02T09')
  })
  it('adds up the rolls of an item', () => expect(byItem([roll('R1', '20'), roll('R2', '30.5')])[0]).toMatchObject({ rolls: 2, available: 50.5 }))
})
