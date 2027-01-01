import { useSyncExternalStore } from 'react'
import { addChange } from '../domain/history'
import type { State } from '../domain/types'
import { sampleState, VERSION } from '../sample/sample'

/** The masters come from the server (see masters.ts). All other data is still kept in this browser only. */
const KEY = 'kalyani-production'

const load = (): State => {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as State | null
    if (saved?.version === VERSION) return saved
  } catch { /* unreadable data: start again from the sample */ }
  return sampleState()
}

let state = load()
let masters: State['masters'] | undefined
/** Shows the masters of the database. They are not written into the browser. Masters without a table stay as they are. */
export const setMasters = (next: State['masters']) => {
  masters = { ...state.masters, ...next }
  state = { ...state, masters }
  listeners.forEach(fn => fn())
}
/** False until the masters of the database are there. Before that, the screens must not show the sample rows. */
export const useMasters = (): boolean => useSyncExternalStore(subscribe, () => !!masters)
const forgetters = new Set<() => void>()
export const onForget = (fn: () => void) => { forgetters.add(fn) }
/** Another person logs in, who may see less. */
export const forgetMasters = () => { forgetters.forEach(fn => fn()); masters = undefined; state = load(); listeners.forEach(fn => fn()) }
/** The data that this browser keeps itself. */
export const browserState = load
const listeners = new Set<() => void>()
const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn) } }
const set = (next: State) => {
  state = next
  try { localStorage.setItem(KEY, JSON.stringify(next)) } catch { say('Browser storage is full. This change will be lost when you close the page.', true) }
  listeners.forEach(fn => fn())
}
// Keeps two open tabs, such as office and vendor login, the same.
window.addEventListener('storage', e => { if (e.key === KEY) { state = { ...load(), ...(masters && { masters }) }; listeners.forEach(fn => fn()) } })

export const useData = (): State => useSyncExternalStore(subscribe, () => state)

export interface Toast { text: string; bad: boolean; id: number }
let toast: Toast | null = null
const toastListeners = new Set<() => void>()
export const useToast = () => useSyncExternalStore(fn => { toastListeners.add(fn); return () => { toastListeners.delete(fn) } }, () => toast)
let timer = 0
export const say = (text: string, bad = false) => {
  toast = text ? { text, bad, id: Date.now() } : null
  toastListeners.forEach(fn => fn())
  clearTimeout(timer)
  if (text) timer = window.setTimeout(() => say(''), bad ? 7000 : 4000)
}

const savedListeners = new Set<() => void>()
/** Called after every saved action. */
export const onSaved = (fn: () => void) => { savedListeners.add(fn); return () => { savedListeners.delete(fn) } }

export const saved = () => savedListeners.forEach(fn => fn())

/** Runs one action. All of it is saved, or nothing is. Returns undefined if it failed. */
export const run = <T>(action: (draft: State) => T, done: string | ((result: T) => string)): { result: T } | undefined => {
  const draft = structuredClone(state)
  try {
    const result = action(draft)
    const text = typeof done === 'string' ? done : done(result)
    addChange(state, draft, text, new Date().toISOString())
    set(draft)
    say(text)
    saved()
    return { result }
  } catch (e) {
    say(e instanceof Error ? e.message : String(e), true)
    return undefined
  }
}

export const resetSample = () => { set({ ...sampleState(), ...(masters && { masters }) }); say('Sample data is back to the start') }
