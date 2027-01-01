import { describe, expect, it } from 'vitest'
import { MASTERS } from '../domain/masters'
import { REPORTS } from '../domain/reports'
import { search } from '../layout/search'
import { sampleState } from '../sample/sample'
import { linesOf, tabsOf, placeOf, ALL_MODULES, FLOW_ORDER, HOME, MODULES, placesOf, PLACES, SHEETS, can, setRights, shown, START, TASKS } from './modules'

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
  it('shows only Masters, Purchase order, Vendor prices, Store and Manage users for now, and nothing that leads to a hidden tab', () => {
    expect(MODULES.map(m => m.name)).toEqual(['Masters', 'Purchase', 'Store', 'Manage users'])
    expect(PLACES.every(p => /^\/(masters|store)\//.test(p.page.path) || ['/po', '/vendor-price', '/users'].includes(p.page.path))).toBe(true)
    expect(HOME).toBe('/masters/item')
    expect(['/', '/lots?open=NK-1', '/reports/stock', '/notifications', '/gate', '/fg-purchase'].some(shown)).toBe(false)
    expect(shown('/masters/vendor?open=V001')).toBe(true)
    const s = sampleState(), hits = ['V001', 'NK-', 'stock', 'item', 'a'].flatMap(t => search(s, {}, t + ' ').concat(search(s, {}, t)))
    expect(hits.length).toBeGreaterThan(0)
    expect(hits.filter(h => !shown(h.to))).toEqual([])
  })
  it('has the three levels of raw material as tabs of one line', () => {
    const general = MODULES[0].subs[0], names = linesOf(general).map(p => p.tabs ?? p.name)
    expect(names.slice(0, 4)).toEqual(['Item (raw material)', 'Vendor', 'Category', 'Colour'])
    expect(tabsOf(placeOf('/masters/category')).map(p => p.name)).toEqual(['Item Type', 'Category', 'Sub Category'])
    expect(tabsOf(placeOf('/masters/colour'))).toEqual([])
  })
  it('follows the rights of the person', () => {
    setRights({ admin: false, rights: { '/masters/cup': ['view', 'add'], '/masters/article': ['view'] } })
    expect(PLACES.map(p => p.page.path)).toEqual(['/masters/cup', '/masters/article'])
    expect([HOME, shown('/masters/item'), shown('/users'), can('/masters/cup', 'add'), can('/masters/cup', 'delete')]).toEqual(['/masters/cup', false, false, true, false])
    expect(setRights({ admin: false, rights: { '/masters/cup': ['view', 'add', 'update', 'delete', 'admin'] } })).toBe(true)
    expect(MODULES.map(m => m.name)).toEqual(['Masters', 'Manage users'])
    setRights({ admin: false, rights: {} })
    expect([PLACES.length, TASKS.length]).toEqual([0, 0])
    setRights({ admin: true, rights: {} })
    expect(PLACES.length).toBe(SHEETS.length + 3 + 9)
  })
})

it('Home of a phone is a place of its own, without a right and not in the menu', () => {
  expect(placeOf(START.page.path)).toBe(START)
  expect(PLACES).not.toContain(START)
})
