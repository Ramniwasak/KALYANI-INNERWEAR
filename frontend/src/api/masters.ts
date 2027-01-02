import { SHEETS } from '../navigation/modules'
import { changedIds } from '../domain/history'
import { masterDef } from '../domain/masters'
import type { Row, State } from '../domain/types'
import type { DocumentKey } from '../domain/vendor'
import { api, ApiError, type Same } from '../login/server'
import { sampleState } from '../sample/sample'
import { onStale } from './live'
import { browserState, onForget, saved, setMasters } from './store'

/** The masters live in the database of the server. The screens work on the copy that was read last. */
type Masters = State['masters']

/** The server these screens need: LEVEL in backend/masters/views.py. An older one would drop the new fields without a word. */
const LEVEL = 25

let current: Masters | undefined
/** Stands for `current` as the server sent it. Blank after a save here, because then the two are not the same any more. */
let tag = ''
let saves = 0

/** The next person who logs in starts without the rows of this one. */
onForget(() => { current = undefined; tag = ''; saves++ })
/** Somebody else saved a master. Not before the first reading, which the page does by itself. */
onStale('masters', () => { if (current) loadMasters().catch(() => { /* the next one tells it again */ }) })

/** Reads all masters. False: the database has none yet. */
export const loadMasters = async (): Promise<boolean> => {
  const before = saves
  const answer = await api<{ masters: Masters; level?: number; tag?: string } | Same>(`masters${tag && `?have=${tag}`}`)
  if ('same' in answer) return Object.values(current!).some(rows => rows.length)
  const { masters, level = 0 } = answer
  if (level < LEVEL) throw new ApiError('An older version runs on the laptop.', 404)
  // A save that ended meanwhile knows more than this answer.
  if (before === saves) { current = masters; tag = answer.tag ?? ''; setMasters(masters) }
  return Object.values(masters).some(rows => rows.length)
}

/** The password of a vendor went to these people, or why to nobody. WhatsApp gets the same text, but a person sends it. */
export interface Mail { problem?: string; people?: { key: string; who: string; name: string; email: string; mailed: boolean; problem: string; to: string; text: string }[] }

/** Saves all rows or none, and gives them back as they are in the database. */
export const saveRows = async (master: string, rows: Record<string, string>[]): Promise<Row[]> => (await saveAndMail(master, rows)).rows
export const saveAndMail = async (master: string, rows: Record<string, string>[], more: { share?: string[] } & Partial<Record<DocumentKey, string>> = {}) => {
  const answer = keep(master, await api<{ rows: Row[]; mail?: Mail }>(`masters/${master}`, 'POST', { rows, ...more }))
  // Items follow a category or sub category that moved or got another name. It is saved already, so a problem here is none.
  if (rows.some(r => r.id) && ['category', 'subCategory'].includes(master)) await loadMasters().catch(() => {})
  return answer
}
/** The server makes a new password for each of these people of a vendor and mails it. */
export const sendPassword = async (id: string, share: string[]) => keep('vendor', await api<{ rows: Row[]; mail?: Mail }>('masters/vendor/password', 'POST', { id, share }))

/** One document of a vendor, as an address that the browser can open. */
export const vendorFile = async (id: string, file: DocumentKey): Promise<string> => {
  const { type, data } = await api<{ type: string; data: string }>(`masters/vendor/file?file=${file}&id=${encodeURIComponent(id)}`)
  return URL.createObjectURL(new Blob([Uint8Array.from(atob(data), c => c.charCodeAt(0))], { type }))
}

const keep = <T extends { rows: Row[] }>(master: string, answer: T): T => {
  const got = answer.rows
  saves++; tag = ''
  const fresh = new Map(got.map(r => [r.id, r]))
  const old = current![master]
  const known = new Set(old.map(r => r.id))
  current = { ...current!, [master]: [...old.map(r => fresh.get(r.id) ?? r), ...got.filter(r => !known.has(r.id))] }
  setMasters(current)
  saved()
  return answer
}

/** Deletes all of these rows or none. The server refuses a row that another master uses, and says where. */
export const deleteRows = async (master: string, rows: Row[]): Promise<void> => {
  await api(`masters/${master}/delete`, 'POST', { rows: rows.map(({ id, savedOn }) => ({ id, savedOn })) })
  saves++; tag = ''
  const gone = new Set(rows.map(r => r.id))
  current = { ...current!, [master]: current![master].filter(r => !gone.has(r.id)) }
  setMasters(current)
  saved()
}

/** The rows a person typed or changed in this browser before the database was there, with the rows that those use. No other sample rows. */
export const typedRows = (now = browserState()): { masters: Masters; typed: number } => {
  const ids = changedIds(sampleState(), now).filter(id => SHEETS.includes(id.split('/')[0]))
  const take = new Set<string>()
  const add = (key: string, id: string) => {
    const row = now.masters[key].find(r => r.id === id)
    if (!row || take.has(`${key}/${id}`)) return
    take.add(`${key}/${id}`)
    for (const f of masterDef(key).fields) if (f.kind === 'ref' && row[f.key]) add(f.to!, row[f.key])
  }
  for (const id of ids) add(id.slice(0, id.indexOf('/')), id.slice(id.indexOf('/') + 1))
  return { masters: Object.fromEntries(SHEETS.map(k => [k, now.masters[k].filter(r => take.has(`${k}/${r.id}`))])), typed: ids.length }
}
/** Once, for an empty database. The browser keeps its own copy as it was. */
export const copyFromBrowser = async () => {
  const { masters } = await api<{ masters: Masters }>('masters/copy', 'POST', { masters: typedRows().masters })
  saves++; tag = ''
  current = masters
  setMasters(masters)
}
