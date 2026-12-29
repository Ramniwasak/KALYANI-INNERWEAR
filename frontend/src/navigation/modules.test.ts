import { describe, expect, it } from 'vitest'
import { MASTERS } from '../domain/masters'
import { REPORTS } from '../domain/reports'
import { search } from '../layout/search'
import { sampleState } from '../sample/sample'
import { ALL_MODULES, FLOW_ORDER, HOME, MODULES, placesOf, PLACES, SHEETS, shown, TASKS } from './modules'

const ALL = placesOf(ALL_MODULES)

describe('module list', () => {
  const paths = ALL.map(p => p.page.path)
  it('has every master with a table once, and no other', () => {
    expect(paths.filter(p => p.startsWith('/masters/')).sort()).toEqual(SHEETS.map(k => `/masters/${k}`).sort())
    expect(SHEETS.every(k => MASTERS.some(m => m.key === k))).toBe(true)
  })
  it('has every report, and no report that does not exist', () => {
    const ids = new Set(paths.filter(p => p.startsWith('/reports/')).map(p => p.slice(9)))
    expect([...ids].sort()).toEqual(REPORTS.map(r => r.id).sort())
    for (const p of ALL) for (const id of p.page.reports ?? []) expect(ids.has(id)).toBe(true)
  })
  it('counts the waiting work of every task page', () => {
    for (const t of TASKS) expect(t.page.count).toBeTypeOf('function')
    expect(ALL.filter(p => p.page.count).map(p => p.page.path).sort()).toEqual([...FLOW_ORDER].sort())
  })
  it('shows only Masters for now, and nothing that leads to a hidden tab', () => {
    expect(MODULES.map(m => m.name)).toEqual(['Masters'])
    expect(PLACES.every(p => p.page.path.startsWith('/masters/'))).toBe(true)
    expect(HOME).toBe('/masters/item')
    expect(['/', '/lots?open=NK-1', '/reports/stock', '/notifications'].some(shown)).toBe(false)
    expect(shown('/masters/vendor?open=V001')).toBe(true)
    const s = sampleState(), hits = ['V001', 'NK-', 'stock', 'item', 'a'].flatMap(t => search(s, {}, t + ' ').concat(search(s, {}, t)))
    expect(hits.length).toBeGreaterThan(0)
    expect(hits.filter(h => !shown(h.to))).toEqual([])
  })
})
