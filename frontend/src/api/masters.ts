import { changedIds } from '../domain/history'
import type { Change, Row, State } from '../domain/types'
import { api, ApiError } from '../login/server'
import { sampleState } from '../sample/sample'
import { browserState, saved, setMasters } from './store'

/** The masters live in the database of the server. The screens work on the copy that was read last. */
type Masters = State['masters']

/** The server these screens need: LEVEL in backend/masters/views.py. An older one would drop the new fields without a word. */
const LEVEL = 4

let current: Masters | undefined
let saves = 0

/** Reads all masters. False: the database has none yet. */
export const loadMasters = async (): Promise<boolean> => {
  const before = saves
  const { masters, level = 0 } = await api<{ masters: Masters; level?: number }>('masters')
  if (level < LEVEL) throw new ApiError('An older version runs on the laptop.', 404)
  // A save that ended meanwhile knows more than this answer.
  if (before === saves) { current = masters; setMasters(masters) }
  return Object.values(masters).some(rows => rows.length)
}

/** Saves all rows or none, and gives them back as they are in the database. */
export const saveRows = async (master: string, rows: Record<string, string>[]): Promise<Row[]> => {
  const got = (await api<{ rows: Row[] }>(`masters/${master}`, 'POST', { rows })).rows
  saves++
  const fresh = new Map(got.map(r => [r.id, r]))
  const old = current![master]
  const known = new Set(old.map(r => r.id))
  current = { ...current!, [master]: [...old.map(r => fresh.get(r.id) ?? r), ...got.filter(r => !known.has(r.id))] }
  setMasters(current)
  saved()
  return got
}

export const historyOfRow = async (master: string, id: string): Promise<(Omit<Change, 'ids'> & { by: string })[]> =>
  (await api<{ history: (Omit<Change, 'ids'> & { by: string })[] }>(`masters/${master}/history/${encodeURIComponent(id)}`)).history

/** What this browser kept from before the database: all lines, and how many of them a person typed or changed. */
export const inBrowser = () => {
  const s = browserState()
  return { lines: Object.values(s.masters).reduce((n, rows) => n + rows.length, 0), typed: changedIds(sampleState(), s).filter(id => id.split('/')[0] in s.masters).length }
}
/** Once, for an empty database. The browser keeps its own copy as it was. */
export const copyFromBrowser = async () => {
  const { masters } = await api<{ masters: Masters }>('masters/copy', 'POST', { masters: browserState().masters })
  saves++
  current = masters
  setMasters(masters)
}
