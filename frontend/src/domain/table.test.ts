import { describe, expect, it } from 'vitest'
import * as act from './actions'
import { changedIds, addChange, historyOf, traceLot } from './history'
import { distinct, noFilters, pickRows, type TableCol } from './table'
import { sampleState } from '../sample/sample'

interface R { lot: string; colour: string; qty: number | null; date: string }
const rows: R[] = [
  { lot: 'NK-2', colour: 'Black', qty: 30, date: '2026-12-02' }, { lot: 'NK-10', colour: 'Red', qty: null, date: '2026-12-05' }, { lot: 'NK-1', colour: 'Black', qty: 5, date: '' },
]
const cols: TableCol<R>[] = [{ label: 'Lot', val: r => r.lot }, { label: 'Colour', val: r => r.colour }, { label: 'Qty', num: true, val: r => r.qty }, { label: 'Date', date: true, val: r => r.date }]
const lots = (f: Partial<typeof noFilters>, sort?: { label: string; down: boolean }) => pickRows(rows, cols, { ...noFilters, ...f }, sort).map(r => r.lot)

describe('lists', () => {
  it('searches all words in any column', () => { expect(lots({ find: 'black nk-1' })).toEqual(['NK-1']) })
  it('filters by value and by date, and a line without date does not match a date', () => {
    expect(lots({ is: { Colour: 'Black' } })).toEqual(['NK-2', 'NK-1'])
    expect(lots({ from: '2026-12-01', to: '2026-12-03' })).toEqual(['NK-2'])
  })
  it('sorts numbers inside text, and keeps blanks last', () => {
    expect(lots({}, { label: 'Lot', down: false })).toEqual(['NK-1', 'NK-2', 'NK-10'])
    expect(lots({}, { label: 'Qty', down: true })).toEqual(['NK-2', 'NK-1', 'NK-10'])
    expect(lots({}, { label: 'Qty', down: false })).toEqual(['NK-1', 'NK-2', 'NK-10'])
  })
  it('gives filter choices once', () => { expect(distinct(rows, r => r.colour)).toEqual(['Black', 'Red']) })
  it('does not change the list it gets', () => { lots({}, { label: 'Lot', down: true }); expect(rows[0].lot).toBe('NK-2') })
})

describe('history', () => {
  it('remembers which records an action changed', () => {
    const before = sampleState(), after = structuredClone(before)
    const lot = after.lots.find(l => l.loc === 'ready')!
    act.moveLot(after, lot.id, 'cutted1', 'A1')
    expect(changedIds(before, after)).toEqual([lot.id])
    addChange(before, after, 'Received', '2026-12-25T10:00:00Z')
    expect(historyOf(after, lot.id).map(c => c.text)).toEqual(['Received'])
  })
  it('names masters with their list, and never keeps the password', () => {
    const before = sampleState(), after = structuredClone(before)
    act.saveMaster(after, 'vendor', { ...after.masters.vendor[0], password: 'secret-1' })
    addChange(before, after, 'Saved', '2026-12-25T10:00:00Z')
    expect(after.log![0].ids).toEqual(['vendor/V001'])
    expect(JSON.stringify(after.log)).not.toContain('secret-1')
  })
  it('traces a lot from fabric to its present place', () => {
    const s = sampleState()
    for (const l of s.lots) {
      const steps = traceLot(s, l.id)
      expect(steps[0].what).toBe('Fabric challan')
      expect(steps.some(x => x.what === 'LOT made' && x.id === l.id)).toBe(true)
      expect(steps.map(x => x.date)).toEqual(steps.map(x => x.date).sort())
    }
  })
})
