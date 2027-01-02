import { describe, expect, it } from 'vitest'
import { allUnits, convert, convertRate, guess, inUnit, kindOf, unitName, type Kind } from './units'

// The same lines are in backend/masters/test_units.py
const LINES: [string, Kind, Kind, string, string, string][] = [
  ['100', 'KG', 'MTR', '200', '60', '328.084'], ['100', 'KG', 'YD', '200', '60', '358.797'], ['100', 'KG', 'MTR', '210', '58', '323.235'], ['100', 'KG', 'YD', '210', '58', '353.495'],
  ['50', 'MTR', 'KG', '210', '58', '15.469'], ['300', 'MTR', 'YD', '', '', '328.084'], ['300', 'YD', 'MTR', '', '', '274.32'], ['300', 'YD', 'KG', '200', '60', '83.613'],
  ['25.5', 'KG', 'MTR', '92.5', '44.25', '245.274'], ['0.001', 'KG', 'YD', '90', '36', '0.013'],
]
describe('units of fabric', () => {
  it('turns KG, MTR and YD into each other like the server', () => {
    for (const [qty, was, now, gsm, width, answer] of LINES) expect(convert(qty, was, now, gsm, width), `${qty} ${was} in ${now}`).toBe(answer)
    expect([convert('1', 'YD', 'IN'), convert('1', 'MTR', 'IN')]).toEqual(['36', '39.37'])
  })
  it('does not guess', () => {
    expect([convert('', 'KG', 'MTR', '200', '60'), convert('5', 'KG', 'MTR', '200', ''), convert('5', 'KG', 'MTR', '200', '58/60'), convert('0', 'KG', 'MTR'), convert('-1', 'KG', 'KG')]).toEqual(['', '', '', '0', ''])
  })
  it('knows the spellings of a unit', () => expect(['KGS', 'Mtr.', 'YARDS', 'inch', 'PCS'].map(guess)).toEqual(['KG', 'MTR', 'YD', 'IN', '']))
  it('keeps other material as it is', () => {
    const fabric = { kind: 'KG' as const, stockUnit: 'KGS', gsm: '200', width: '60' }, hook = { kind: '' as const, stockUnit: 'PCS', gsm: '', width: '' }
    expect([unitName(fabric, 'KG'), unitName(fabric, 'MTR'), kindOf(fabric, 'KGS'), kindOf(fabric, 'YD'), kindOf(hook, 'PCS')]).toEqual(['KGS', 'MTR', 'KG', 'YD', ''])
    expect([inUnit(hook, '5', '', ''), allUnits(hook, '5', ''), inUnit(fabric, '100', 'KG', 'MTR')]).toEqual(['5', undefined, '328.084'])
  })
  it('turns a rate the other way', () => {
    expect([convertRate('320', 'KG', 'MTR', '200', '60'), convertRate('100', 'MTR', 'YD', '', ''), convertRate('320', 'KG', 'KG', '', ''), convertRate('320', 'KG', 'MTR', '', '')]).toEqual(['97.536', '91.44', '320', ''])
  })
})
