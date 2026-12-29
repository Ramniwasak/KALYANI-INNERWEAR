import { describe, expect, it } from 'vitest'
import { MASTERS } from '../domain/masters'
import { REPORTS } from '../domain/reports'
import { PLACES, TASKS } from './modules'

describe('module list', () => {
  const paths = PLACES.map(p => p.page.path)
  it('has every master once', () => {
    expect(paths.filter(p => p.startsWith('/masters/')).sort()).toEqual(MASTERS.map(m => `/masters/${m.key}`).sort())
  })
  it('has every report, and no report that does not exist', () => {
    const ids = new Set(paths.filter(p => p.startsWith('/reports/')).map(p => p.slice(9)))
    expect([...ids].sort()).toEqual(REPORTS.map(r => r.id).sort())
    for (const p of PLACES) for (const id of p.page.reports ?? []) expect(ids.has(id)).toBe(true)
  })
  it('counts the waiting work of every task page', () => {
    for (const t of TASKS) expect(t.page.count).toBeTypeOf('function')
    expect(PLACES.filter(p => p.page.count).length).toBe(TASKS.length)
  })
})
