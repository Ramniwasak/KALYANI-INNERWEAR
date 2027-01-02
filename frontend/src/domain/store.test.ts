import { describe, expect, it } from 'vitest'
import { add, availableAs, boughtIn, byItem, cameOf, fillCheck, joinPicks, lastSaved, pendingOf, placeAs, qcStatus, takeFrom, type Check, type Roll } from './store'

const roll = (id: string, available: string, date = '2027-01-01', item = 'i1') => ({ id, item, available, date, name: 'Net', colour: 'Red', unit: 'KG', kind: '', qc: '0', hold: '0', rejected: '0' }) as Roll

describe('store', () => {
  it('adds quantities without small errors', () => expect(add(['0.1', '0.2', ''])).toBe(0.3))
  it('takes the oldest roll first, or the newest for LIFO', () => {
    const rolls = [roll('R3', '50', '2027-01-03'), roll('R1', '20'), roll('R2', '30.5'), roll('R9', '9', '2026-01-01', 'other')]
    expect(takeFrom(rolls, 'i1', 40, false)).toEqual({ picks: [{ stock: 'R1', qty: '20', unit: '' }, { stock: 'R2', qty: '20', unit: '' }], short: 0 })
    expect(takeFrom(rolls, 'i1', 60, true).picks).toEqual([{ stock: 'R3', qty: '50', unit: '' }, { stock: 'R2', qty: '10', unit: '' }])
    expect(takeFrom([roll('F01012710000', '5'), roll('F0101279999', '5')], 'i1', 5, false).picks[0].stock).toBe('F0101279999')
    expect(takeFrom(rolls, 'i1', 200, false).short).toBe(99.5)
    expect(takeFrom(rolls, 'i1', 5, false, '', [{ stock: 'R1', qty: '18', unit: '' }]).picks).toEqual([{ stock: 'R1', qty: '2', unit: '' }, { stock: 'R2', qty: '3', unit: '' }])
  })
  it('keeps a roll once in an issue', () => expect(joinPicks([{ stock: 'R1', qty: '1.5', unit: '' }], [{ stock: 'R1', qty: '2', unit: '' }, { stock: 'R2', qty: '1', unit: '' }], [roll('R1', '9')])).toEqual([{ stock: 'R1', qty: '3.5', unit: '' }, { stock: 'R2', qty: '1', unit: '' }]))
  it('takes metres from rolls in KG, each with its own GSM and width', () => {
    const fabric = (id: string, gsm: string, width: string, date: string) => ({ ...roll(id, '100', date), kind: 'KG', stockUnit: 'KG', originalUnit: 'KG', originalQty: '100', gsm, width }) as Roll
    const rolls = [fabric('R1', '200', '60', '2027-01-01'), fabric('R2', '210', '58', '2027-01-02')]
    expect(takeFrom(rolls, 'i1', 400, false, 'MTR')).toEqual({ picks: [{ stock: 'R1', qty: '328.084', unit: 'MTR' }, { stock: 'R2', qty: '71.916', unit: 'MTR' }], short: 0 })
    expect(takeFrom(rolls, 'i1', 100, false, 'MTR', [{ stock: 'R1', qty: '100', unit: 'KG' }]).picks).toEqual([{ stock: 'R2', qty: '100', unit: 'MTR' }])
    expect(joinPicks([{ stock: 'R1', qty: '50', unit: 'KG' }], [{ stock: 'R1', qty: '10', unit: 'MTR' }], rolls)).toEqual([{ stock: 'R1', qty: '174.042', unit: 'MTR' }])
    expect(availableAs({ ...rolls[1], available: '92.812', received: '92.812', originalQty: '300', originalUnit: 'MTR' }, 'MTR')).toBe('300')
    const part = { ...rolls[1], qc: '0', hold: '0', rejected: '3.094', available: '27.843', received: '30.937', originalQty: '100', originalUnit: 'MTR' }
    expect([placeAs(part, 'available', 'MTR'), placeAs(part, 'rejected', 'MTR'), boughtIn(part), boughtIn(rolls[0])]).toEqual(['90', '10', 'MTR', 'KG'])
    expect(byItem([rolls[0], part])[0].bought).toEqual({ KG: { qc: 0, available: 100, hold: 0, rejected: 0 }, MTR: { qc: 0, available: 90, hold: 0, rejected: 10 } })
    expect(byItem(rolls)[0].in).toEqual({ KG: 200, MTR: 651.319, YD: 712.292 })
  })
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
