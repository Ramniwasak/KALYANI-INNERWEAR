import { expect, it, vi } from 'vitest'

vi.stubGlobal('window', { addEventListener: () => {} })
vi.stubGlobal('location', { hostname: 'localhost' })
const { typedRows } = await import('./masters')
const { sampleState } = await import('../sample/sample')

it('copies only typed rows and the rows they use, never other sample rows', () => {
  const s = sampleState()
  expect(typedRows(s).typed).toBe(0)
  s.masters.item.push({ id: 'x1', name: 'My net', kind: 'Fabric', category: 'ca2', unit: 'un1', colour: '' })
  const { masters, typed } = typedRows(s)
  expect(typed).toBe(1)
  expect(Object.entries(masters).flatMap(([k, rows]) => rows.map(r => `${k}/${r.id}`)).sort()).toEqual(['category/ca2', 'item/x1', 'unit/un1'])
})
