import { useCallback, useEffect, useSyncExternalStore } from 'react'
import { api, why, type Same } from '../login/server'

/**
 * Lists that are read from the server. What was read last shows at once when a page opens again, and meanwhile the newest
 * is asked in the background. It is kept in memory only, never on the disk of the browser, and is gone with the person
 * who logged in (`forgetLive`), because it may hold bank details.
 *
 * When somebody saves something, the server tells which lists are old now (`stale`), over the open line of api/chat.ts. Only the
 * lists on the screen are read again then. Asking every few seconds is only for the time without that line.
 */
export interface View<T> { data?: T; error: string; loading: boolean; /** When `data` was last known to be right. */ at: number }
interface Entry { view: View<unknown>; tag: string; asked: number; listeners: Set<() => void> }

const NEW: View<unknown> = { error: '', loading: false, at: 0 }
const entries = new Map<string, Entry>()
const entryOf = (path: string): Entry => {
  let e = entries.get(path)
  if (!e) entries.set(path, e = { view: NEW, tag: '', asked: 0, listeners: new Set() })
  return e
}
const show = (e: Entry, change: Partial<View<unknown>>) => { e.view = { ...e.view, ...change }; e.listeners.forEach(fn => fn()) }

/** Asks the server. An answer that is older than a save, or than a later question, is not used. */
export const load = async (path: string): Promise<void> => {
  const e = entryOf(path), mine = ++e.asked
  show(e, { loading: true })
  try {
    const got = await api<{ tag?: string } | Same>(`${path}${e.tag && `${path.includes('?') ? '&' : '?'}have=${e.tag}`}`)
    if (mine !== e.asked) return
    if ('same' in got) return show(e, { loading: false, error: '', at: Date.now() })
    e.tag = got.tag ?? ''
    show(e, { data: got, loading: false, error: '', at: Date.now() })
  } catch (x) { if (mine === e.asked) show(e, { loading: false, error: why(x) }) }
}
/** Shows what a save gave back, without asking again. */
export const put = <T,>(path: string, next: (old: T) => T) => {
  const e = entryOf(path)
  if (!e.view.data) return
  e.asked++; e.tag = ''
  show(e, { data: next(e.view.data as T), loading: false, error: '' })
}
export const viewOf = <T,>(path: string) => entryOf(path).view as View<T>
/** Another person logs in, or this one logs out. */
export const forgetLive = () => entries.forEach(e => { e.asked++; e.tag = ''; e.view = NEW; e.listeners.forEach(fn => fn()) })

const SOON = 200, GAP = 1500 // ms: many saves one after the other, such as at scanning, are one question
const waiting = new Map<string, ReturnType<typeof setTimeout>>(), readAt = new Map<string, number>()
const readSoon = (name: string, read: () => void) => {
  if (waiting.has(name)) return
  waiting.set(name, setTimeout(() => { waiting.delete(name); readAt.set(name, Date.now()); read() }, Math.max(SOON, (readAt.get(name) ?? 0) + GAP - Date.now())))
}
const others = new Map<string, () => void>()
/** For what is not read with `useLive`, such as the masters. */
export const onStale = (name: string, read: () => void) => { others.set(name, read); return () => { others.delete(name) } }
/** `lists`: the starts of their addresses. */
export const stale = (lists: string[]) => {
  const of = (path: string) => lists.some(l => path === l || path.startsWith(`${l}/`) || path.startsWith(`${l}?`))
  entries.forEach((e, path) => { if (e.listeners.size && of(path)) readSoon(path, () => { if (e.listeners.size) load(path) }) })
  others.forEach((read, name) => { if (lists.includes(name)) readSoon(name, read) })
}
let told = false, before = false
/** The line opened or closed. After a break, something may have been missed. */
export const lineIs = (open: boolean) => {
  if (open && before && !told) { entries.forEach((e, path) => { if (e.listeners.size) readSoon(path, () => { if (e.listeners.size) load(path) }) }); others.forEach((read, name) => readSoon(name, read)) }
  told = open
  before ||= open
}
const SURE = 5 * 60_000 // with the line open, also once in a while: somebody can change a row in MySQL itself

/** `every`: without the line, asks again after so many milliseconds, and when somebody comes back to this browser tab. */
export const useLive = <T,>(path: string, every = 0) => {
  const view = useSyncExternalStore(useCallback((fn: () => void) => { const { listeners } = entryOf(path); listeners.add(fn); return () => { listeners.delete(fn) } }, [path]), () => viewOf<T>(path))
  // Runs again each time the page is looked at, so what others saved is there.
  useEffect(() => {
    load(path)
    if (!every) return
    const again = () => { if (!document.hidden && (!told || Date.now() - entryOf(path).view.at > SURE)) load(path) }
    const timer = setInterval(again, every)
    document.addEventListener('visibilitychange', again)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', again) }
  }, [path, every])
  return { ...view, reload: useCallback(() => load(path), [path]), put: useCallback((next: (old: T) => T) => put(path, next), [path]) }
}

/** How many there were the last time, only the number, so that a page can keep the room for them while it waits. */
const COUNT = 'kalyani-count-'
export const lastCount = (name: string) => { try { return Number(localStorage.getItem(COUNT + name)) || 0 } catch { return 0 } }
export const useKeepCount = (name: string, n: number | undefined) => useEffect(() => { if (n !== undefined) try { localStorage.setItem(COUNT + name, String(n)) } catch { /* then no room is kept */ } }, [name, n])
