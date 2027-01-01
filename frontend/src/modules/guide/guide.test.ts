import { describe, expect, test } from 'vitest'
import { linesOf, MODULES } from '../../navigation/modules'
import { OFFICE } from './office'
import { findTopics } from './text'
import { VENDOR } from './vendor'

describe('guide', () => {
  test('every page of the menu has its topic, and no topic is about a page that is not shown', () => {
    const lines = MODULES.flatMap(m => m.subs.flatMap(linesOf)).map(p => (p.tabs ? '/masters/category' : p.path))
    expect(OFFICE.flatMap(t => t.path ?? []).sort()).toEqual(lines.sort())
  })
  test('ids are there once, links go to a topic, and every ** is closed', () => {
    const ids = OFFICE.map(t => t.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const f of OFFICE.flatMap(t => t.flow ?? [])) expect(ids).toContain(f.to)
    const texts = [...OFFICE, ...VENDOR].flatMap(t => [t.about, ...(t.steps ?? []), ...(t.know ?? []), ...(t.options ?? []).map(o => o[1]), ...(t.states ?? []).map(s => s[2]), ...(t.flow ?? []).map(f => f.text)])
    expect(texts.filter(x => x.split('**').length % 2 === 0)).toEqual([])
  })
  test('the search finds words of a topic, also bold ones', () => {
    expect(findTopics(OFFICE, 'debit NOTE').map(t => t.id)).toContain('rejected')
    expect(findTopics(OFFICE, 'take back').map(t => t.id)).toContain('po')
    expect(findTopics(OFFICE, 'xyz')).toEqual([])
  })
})
