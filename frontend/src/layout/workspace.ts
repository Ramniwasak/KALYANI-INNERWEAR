import { useSyncExternalStore } from 'react'
import { onSaved } from '../api/store'
import { HOME, placeOf } from '../navigation/modules'

/** Open pages, favourites, recent pages, and how the menu at the left stands (`closed`: main tabs whose pages are folded). Kept in this browser. */
export interface OpenPage { path: string; search: string }
export interface Workspace { open: OpenPage[]; favourites: string[]; recent: string[]; dirty: string[]; active: string; sideMenu: boolean; closed: string[] }

const KEY = 'kalyani-workspace'
const MAX_OPEN = 8
const load = (): Workspace => {
  const empty: Workspace = { open: [], favourites: [], recent: [], dirty: [], active: HOME, sideMenu: true, closed: [] }
  try {
    const known = (list: unknown): string[] => (Array.isArray(list) ? list.filter(p => typeof p === 'string' && !!placeOf(p)) : [])
    const s = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    return { ...empty, open: known(s.open).map(path => ({ path, search: '' })), favourites: known(s.favourites), recent: known(s.recent), sideMenu: s.sideMenu !== false, closed: Array.isArray(s.closed) ? s.closed : [] }
  } catch { return empty }
}
let state = load()
const listeners = new Set<() => void>()
const set = (change: Partial<Workspace>) => {
  state = { ...state, ...change }
  try { localStorage.setItem(KEY, JSON.stringify({ open: state.open.map(o => o.path), favourites: state.favourites, recent: state.recent, sideMenu: state.sideMenu, closed: state.closed })) } catch { /* works for this visit only */ }
  listeners.forEach(fn => fn())
}
export const useWorkspace = (): Workspace => useSyncExternalStore(fn => { listeners.add(fn); return () => { listeners.delete(fn) } }, () => state)

/** After the rights of the person changed: pages that this person may not open are closed. */
export const keepOnlyMine = () => set({
  open: state.open.filter(o => placeOf(o.path)), dirty: state.dirty.filter(p => placeOf(p)),
  favourites: state.favourites.filter(p => placeOf(p)), recent: state.recent.filter(p => placeOf(p)),
})

/** Called when the address changes. Opens the page if it is not open. */
export const visit = (path: string, search: string) => {
  const old = state.open.find(o => o.path === path)
  if (old && old.search === search && state.active === path) return
  let open = old ? state.open.map(o => (o === old ? { path, search } : o)) : [...state.open, { path, search }]
  // With too many pages open, the oldest one without unsaved work closes.
  while (open.length > MAX_OPEN) {
    const drop = open.find(o => o.path !== path && !state.dirty.includes(o.path))
    if (!drop) break
    open = open.filter(o => o !== drop)
  }
  set({ open, active: path, recent: path === '/' ? state.recent : [path, ...state.recent.filter(p => p !== path)].slice(0, 12) })
}

/** Returns the address to go to when the page on screen was closed. */
export const closePage = (path: string): string | undefined => {
  const i = state.open.findIndex(o => o.path === path)
  const open = state.open.filter(o => o.path !== path)
  set({ open, dirty: state.dirty.filter(p => p !== path) })
  if (state.active !== path) return
  const next = open[Math.min(i, open.length - 1)]
  return next ? next.path + next.search : HOME
}
export const setDirty = (path: string, dirty: boolean) => {
  if (state.dirty.includes(path) !== dirty) set({ dirty: dirty ? [...state.dirty, path] : state.dirty.filter(p => p !== path) })
}
export const isDirty = (path: string) => state.dirty.includes(path)
export const toggleFavourite = (path: string) => set({ favourites: state.favourites.includes(path) ? state.favourites.filter(p => p !== path) : [...state.favourites, path] })
export const setSideMenu = (sideMenu: boolean) => set({ sideMenu })
export const toggleClosed = (main: string) => set({ closed: state.closed.includes(main) ? state.closed.filter(m => m !== main) : [...state.closed, main] })

onSaved(() => setDirty(state.active, false))
window.addEventListener('beforeunload', e => { if (state.dirty.length) e.preventDefault() })

/** Asks one yes or no question. The Shell shows it. */
export interface Question { title: string; text: string; yes: string; no: string; answer: (ok: boolean) => void }
let question: Question | null = null
const askers = new Set<() => void>()
export const useQuestion = () => useSyncExternalStore(fn => { askers.add(fn); return () => { askers.delete(fn) } }, () => question)
export const ask = (q: Omit<Question, 'answer'>): Promise<boolean> => new Promise(ok => {
  question = { ...q, answer: v => { question = null; askers.forEach(fn => fn()); ok(v) } }
  askers.forEach(fn => fn())
})
/** True when the page has nothing unsaved, or the user agrees to lose it. */
export const mayLeave = async (path: string): Promise<boolean> =>
  !isDirty(path) || ask({ title: 'Leave without saving?', text: 'What you typed on this page is not saved and will be lost.', yes: 'Leave', no: 'Keep typing' })
/** The same for every open page, before logging out. */
export const leaveAll = async (): Promise<boolean> => {
  if (state.dirty.length && !await ask({ title: 'Log out without saving?', text: 'What you typed is not saved and will be lost.', yes: 'Log out', no: 'Keep typing' })) return false
  set({ dirty: [] })
  return true
}
