import { useSyncExternalStore } from 'react'
import type { Rights } from '../navigation/modules'

/**
 * Every call to the server goes through here.
 *
 * The web address (GitHub Pages) has no server of its own: there the screens use the one that runs on this computer.
 * Everywhere else the server that gave the page is also the one with the data.
 */
const WEB_HOST: string = import.meta.env.VITE_WEB_HOST ?? 'ramniwasak.github.io'
export const ON_WEB = location.hostname === WEB_HOST
const SERVER = ON_WEB ? 'http://127.0.0.1:8770' : ''

/** An older server does not send the rights yet. */
export interface Me { user: string | null; admin: boolean; rights?: Rights; vendor?: Vendor }
export interface Vendor { id: string; name: string; work: string; phone: string; email: string; person: string; who: string }
/** The password of a vendor was right. Now the OTP is needed. */
export interface OtpAsked { otp: string; sentTo: string }

/** The answer to `?have=<tag>` when nothing changed since that tag. So a long list is not sent again and again. */
export interface Same { same: true }

export class ApiError extends Error {
  /** 0: the server did not answer. */
  constructor(message: string, readonly status: number) { super(message) }
}

/** On the web, a key kept for this browser tab only. Otherwise the login cookie, with its csrf token. */
const KEY = 'kalyani-login'
const who = (): Record<string, string> => {
  if (!ON_WEB) return { 'X-CSRFToken': document.cookie.match(/csrftoken=([^;]+)/)?.[1] ?? '' }
  const key = sessionStorage.getItem(KEY)
  return key ? { Authorization: `Login ${key}` } : {}
}
export const forget = () => sessionStorage.removeItem(KEY)

/** The gate is told when the login has ended or the server does not answer, so that it closes. */
let problem: (e: ApiError) => void = () => {}
export const onProblem = (fn: typeof problem) => { problem = fn }

/** Lists that are being read now. The pages show a thin line at the top when that takes long. */
let reading = 0
const readers = new Set<() => void>()
export const useReading = () => useSyncExternalStore(fn => { readers.add(fn); return () => { readers.delete(fn) } }, () => reading > 0)
const count = (n: number) => { reading += n; readers.forEach(fn => fn()) }

export const api = async <T>(path: string, method = 'GET', body?: unknown): Promise<T> => {
  if (method !== 'GET') return ask(path, method, body)
  count(1)
  try { return await ask<T>(path, method) } finally { count(-1) }
}

const call = (path: string, more: RequestInit) => fetch(`${SERVER}/api/${path}`, {
  ...more, headers: { 'Content-Type': 'application/json', ...who() },
  // Browsers let a web page reach a program on the same computer only when it says so.
  ...(ON_WEB && { targetAddressSpace: 'loopback', credentials: 'omit' }),
})
/** The line over which new messages come (api/chat.ts). It stays open, so a break of it is no problem to tell the gate. */
export const openLine = (signal: AbortSignal) => call('chat/live', { signal })
/** The address of the same line as a WebSocket. `ticket` stands for the login, because a browser sends no login key along here. */
export const socketAddress = (ticket: string) => `${(SERVER || location.origin).replace('http', 'ws')}/api/chat/socket?ticket=${encodeURIComponent(ticket)}`
/** A file, as it is. Needs the login as every other call. */
export const getFile = async (path: string): Promise<Blob> => {
  const res = await call(path, {})
  if (res.ok) return res.blob()
  throw new ApiError((await res.json().catch(() => ({}))).message || 'The file could not be opened.', res.status)
}

/** As `api`, for something big: tells how much has gone (0 to 1), and can be stopped. */
export const upload = <T>(path: string, body: unknown, part: (n: number) => void, signal: AbortSignal): Promise<T> => {
  if (ON_WEB) return ask<T>(path, 'POST', body) // to the same computer: nothing to wait for, and only fetch may say so
  return new Promise((ok, no) => {
    const x = new XMLHttpRequest()
    x.open('POST', `/api/${path}`)
    Object.entries({ 'Content-Type': 'application/json', ...who() }).forEach(([k, v]) => x.setRequestHeader(k, v))
    x.upload.onprogress = e => { if (e.lengthComputable) part(e.loaded / e.total) }
    x.onerror = () => no(new ApiError('The software on the laptop does not answer.', 0))
    x.onabort = () => no(new ApiError('Stopped', -1))
    x.onload = () => {
      let data: { message?: string } = {}
      try { data = JSON.parse(x.responseText) } catch { /* no words from the server */ }
      if (x.status >= 200 && x.status < 300) return ok(data as T)
      const ended = x.status === 403, e = new ApiError(ended ? 'Please log in again.' : data.message || 'The server could not do it. Try again.', x.status)
      if (ended) problem(e)
      no(e)
    }
    signal.addEventListener('abort', () => x.abort())
    x.send(JSON.stringify(body))
  })
}

const ask = async <T>(path: string, method: string, body?: unknown): Promise<T> => {
  let res: Response
  try {
    res = await call(path, { method, body: body === undefined ? undefined : JSON.stringify(body) })
  } catch {
    const e = new ApiError('The software on the laptop does not answer.', 0)
    if (!path.startsWith('chat/')) problem(e) // a chat says itself that it waits, so a short break does not cover the whole page
    throw e
  }
  const key = res.headers.get('X-Login')
  if (ON_WEB && key) sessionStorage.setItem(KEY, key)
  const data = await res.json().catch(() => ({}))
  if (res.ok) return data as T
  const ended = res.status === 403 && !path.startsWith('login')
  const e = new ApiError(ended ? 'Please log in again.' : data.message || 'The server could not do it. Try again.', res.status)
  if (ended) problem(e)
  throw e
}

/** May this page reach programs on this computer? Older browsers do not know the question. */
export const allowed = async (): Promise<PermissionState> => {
  try { return (await navigator.permissions.query({ name: 'loopback-network' as PermissionName })).state } catch { return 'prompt' }
}

export const why = (e: unknown) => (e instanceof Error ? e.message : 'Try again.')
