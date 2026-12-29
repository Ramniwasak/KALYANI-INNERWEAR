import { useSyncExternalStore } from 'react'
import { today } from '../domain/actions'
import { parseCsv, readSheet, type Files, type LoadedFile } from '../domain/files'
import type { FileKind } from '../domain/formats'
import { DEFAULT_RULES, type Rules, type Sources } from '../domain/godown'
import { readExcel } from '../components/excel'

/** ERP files opened by the user. They are kept in this browser (IndexedDB) and are never sent anywhere. */
const open = (): Promise<IDBDatabase> => new Promise((ok, no) => {
  const r = indexedDB.open('kalyani-files', 1)
  r.onupgradeneeded = () => r.result.createObjectStore('files', { keyPath: 'kind' })
  r.onsuccess = () => ok(r.result)
  r.onerror = () => no(r.error)
})
const inStore = async <T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
  const db = await open()
  try {
    return await new Promise<T>((ok, no) => {
      const tx = db.transaction('files', mode)
      const r = work(tx.objectStore('files'))
      tx.oncomplete = () => ok(r.result)
      tx.onerror = tx.onabort = () => no(tx.error)
    })
  } finally { db.close() }
}

export interface FilesState { files: Files; ready: boolean }
let state: FilesState = { files: {}, ready: false }
const listeners = new Set<() => void>()
const set = (next: FilesState) => { state = next; listeners.forEach(fn => fn()) }
const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn) } }
export const useFiles = (): FilesState => useSyncExternalStore(subscribe, () => state)

inStore<LoadedFile[]>('readonly', s => s.getAll()).then(
  all => set({ ready: true, files: { ...Object.fromEntries(all.map(f => [f.kind, f])), ...state.files } }),
  () => set({ ...state, ready: true }),
)

/** Opens one file. Returns what it was; `kept` is false when the browser could not store it for next time. */
export const openFile = async (file: File): Promise<{ loaded: LoadedFile; kept: boolean }> => {
  let sheet: unknown[][]
  try {
    sheet = /\.csv$/i.test(file.name) ? parseCsv(await file.text()) : await readExcel(file)
  } catch { throw new Error(`${file.name} could not be read. Use an .xlsx or .csv file.`) }
  const loaded = readSheet(file.name, sheet, today())
  set({ ...state, files: { ...state.files, [loaded.kind]: loaded } })
  const kept = await inStore('readwrite', s => s.put(loaded)).then(() => true, () => false)
  return { loaded, kept }
}

export const removeFiles = async (kinds: FileKind[]) => {
  const files = { ...state.files }
  for (const k of kinds) delete files[k]
  set({ ...state, files })
  for (const k of kinds) await inStore('readwrite', s => s.delete(k))
}

export const fileSources = (files: Files): Sources => Object.fromEntries(Object.entries(files).map(([k, f]) => [k, f.rows]))

const RULES = 'kalyani-rules'
let rules: Rules = DEFAULT_RULES
try { rules = { ...DEFAULT_RULES, ...JSON.parse(localStorage.getItem(RULES) ?? '{}') } } catch { /* keep the defaults */ }
export const useRules = (): Rules => useSyncExternalStore(subscribe, () => rules)
export const setRules = (change: Partial<Rules>) => {
  rules = { ...rules, ...change }
  try { localStorage.setItem(RULES, JSON.stringify(rules)) } catch { /* works for this visit only */ }
  listeners.forEach(fn => fn())
}
