import { useSyncExternalStore } from 'react'
import { api, ApiError, openLine, why } from '../login/server'

/**
 * The chats. The list is read once. After that one open line brings each new message, and only the chat it belongs to is
 * changed: nothing is asked again and again. When the line was away, only what was missed is read.
 */
export type ChatKind = 'Private' | 'PO vendor' | 'PO team'
export interface Doc { id: number; name: string; kind: string; type: string; size: number; status: 'Scanning' | 'Ready' | 'Blocked'; scanned: boolean }
export interface Message { id: number; from: string; name: string; text: string; on: string; form: string; kept: string; document: Doc | null }
export interface ChatHead { id: number | null; kind: ChatKind; title: string; order: string; vendor: string; last: number }
export interface ChatRow extends ChatHead { unread: number; message: Message | null }
export interface RoomHead extends ChatHead {
  may: boolean; why: string; online: boolean; seen: number; lastRead: number; status: string; completedOn: string; deleteOn: string; deleted: string
  purchaser?: string; lines?: { name: string; colour: string; qty: string; unit: string }[]
  /** Only for the office. */
  issue?: string; hold?: boolean; mayMark?: boolean; mayHold?: boolean
}
/** Written here, and not yet saved by the server. */
export interface Waiting { form: string; text: string; error: string }
/** Which chat: one of the list, the one of a PO, or the one with another user. */
export type Target = { id: number } | { order: string; side: 'vendor' | 'team' } | { to: string }
export interface Room { target: Target; head?: RoomHead; messages: Message[]; more: boolean; older: boolean; error: string; waiting: Waiting[]; typing: string }

interface State {
  /** off: this server has no chat yet. */
  line: 'closed' | 'open' | 'off'
  me: string; chats: ChatRow[]; more: boolean; fresh: number; ready: boolean; error: string
  panel: boolean; room?: Room
  /** Goes up when a file came into a chat of this PO, so that its list of documents is read again. */
  files: Record<string, number>
}
const NEW: State = { line: 'closed', me: '', chats: [], more: false, fresh: 0, ready: false, error: '', panel: false, files: {} }
let s: State = NEW
const listeners = new Set<() => void>()
const set = (change: Partial<State>) => { s = { ...s, ...change }; listeners.forEach(fn => fn()) }
/** As it is at this moment, outside a screen. */
export const now = () => s
export const useChat = () => useSyncExternalStore(fn => { listeners.add(fn); return () => { listeners.delete(fn) } }, () => s)

const queryOf = (t: Target) => new URLSearchParams(Object.entries(t).map(([k, v]) => [k, String(v)])).toString()
const same = (a: Target | undefined, b: Target) => !!a && queryOf(a) === queryOf(b)
/** Is this the chat that a target without a number means? */
const means = (t: Target, c: ChatHead) => ('id' in t ? t.id === c.id : 'to' in t ? c.kind === 'Private' && c.title === t.to : c.order === t.order && c.kind === (t.side === 'team' ? 'PO team' : 'PO vendor'))
const inRoom = (c: ChatHead) => !!s.room && (s.room.head?.id ? s.room.head.id === c.id : means(s.room.target, c) && (!s.room.head || s.room.head.vendor === c.vendor))
const changeRoom = (change: Partial<Room>) => { if (s.room) set({ room: { ...s.room, ...change } }) }
const changeHead = (change: Partial<RoomHead>) => { if (s.room?.head) changeRoom({ head: { ...s.room.head, ...change } }) }

/** Adds messages without doubles, in their order. */
export const join = (old: Message[], more: Message[]): Message[] => [...new Map([...old, ...more].map(m => [m.id, m])).values()].sort((a, b) => a.id - b.id)

// The list

let login = 0 // goes up when the login changes, so that a late answer for the person before is dropped
export const loadList = async () => {
  const mine = login
  try {
    const got = await api<{ me: string; chats: ChatRow[]; more: boolean; new: number }>('chat/list')
    if (mine !== login) return
    set({ me: got.me, chats: got.chats, more: got.more, fresh: got.new, ready: true, error: '' })
  } catch (e) { if (mine === login) set(e instanceof ApiError && e.status === 404 ? { line: 'off' } : { error: why(e) }) }
}
export const moreChats = async () => {
  const mine = login, got = await api<{ chats: ChatRow[]; more: boolean }>(`chat/list?before=${s.chats.at(-1)!.last}`)
  if (mine !== login) return
  set({ chats: [...s.chats, ...got.chats.filter(c => !s.chats.some(x => x.id === c.id))], more: got.more })
}
export const findChats = async (text: string) => (await api<{ chats: ChatRow[] }>(`chat/list?q=${encodeURIComponent(text)}`)).chats

/** One chat of the list got a new number of unread messages. The number on the button follows. */
const setUnread = (id: number, unread: number) => {
  const row = s.chats.find(c => c.id === id)
  if (!row || row.unread === unread) return
  set({ chats: s.chats.map(c => (c.id === id ? { ...c, unread } : c)), fresh: Math.max(0, s.fresh + (unread ? 1 : 0) - (row.unread ? 1 : 0)) })
}

// The open chat

export const showPanel = (panel: boolean) => set({ panel, ...(!panel && { room: undefined }) })
export const closeRoom = () => set({ room: undefined })
export const openRoom = (target: Target) => {
  if (!same(s.room?.target, target)) set({ panel: true, room: { target, messages: [], more: false, older: false, error: '', waiting: [], typing: '' } })
  else set({ panel: true })
  return readRoom()
}
/** The head and the newest page. Also after the line was away: what was there stays, and the missing ones come in. */
export const readRoom = async () => {
  const target = s.room?.target
  if (!target) return
  try {
    const got = await api<{ me: string; chat: RoomHead; messages: Message[]; more: boolean }>(`chat/open?${queryOf(target)}`)
    if (!same(s.room?.target, target)) return
    const old = s.room!.messages, gap = old.length > 0 && got.more && got.messages[0].id > old.at(-1)!.id
    // After a long break there can be a hole between the old page and the new one. Then the old page is read again by scrolling
    set({ me: got.me, room: { ...s.room!, head: got.chat, error: '', messages: gap ? got.messages : join(old, got.messages), more: gap || !old.length ? got.more : s.room!.more } })
    readSoon()
  } catch (e) {
    if (!same(s.room?.target, target)) return
    // The server says no, such as to a vendor after the PO was taken back: then nothing of it stays on the screen
    const gone = e instanceof ApiError && e.status >= 400 && e.status < 500
    changeRoom({ error: why(e), ...(gone && { head: undefined, messages: [], more: false }) })
    if (gone) loadList()
  }
}
export const olderMessages = async () => {
  const r = s.room
  if (!r?.more || r.older || !r.head?.id) return
  changeRoom({ older: true })
  try {
    const got = await api<{ messages: Message[]; more: boolean }>(`chat/messages?id=${r.head.id}&before=${r.messages[0].id}`)
    if (s.room?.head?.id === r.head.id) changeRoom({ messages: join(got.messages, s.room.messages), more: got.more, older: false })
  } catch { changeRoom({ older: false }) }
}

/** Which messages were seen goes to the server once, a moment after the last one came. */
let timer: ReturnType<typeof setTimeout> | undefined
export const readSoon = () => {
  clearTimeout(timer)
  timer = setTimeout(async () => {
    const head = s.room?.head, last = s.room?.messages.at(-1)?.id ?? 0
    if (!head?.id || !s.panel || document.hidden || last <= head.lastRead) return
    try { await api('chat/read', 'POST', { id: head.id, last }); if (s.room?.head?.id === head.id) changeHead({ lastRead: last }); setUnread(head.id, 0) } catch { /* the next message tries it again */ }
  }, 1000)
}

const key = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
/** Where a message goes: by its number when the chat has one, so that it cannot land with another vendor of the same PO. */
const goesTo = (r: Room) => (r.head?.id ? { id: r.head.id } : r.target)
const sendOne = async (r: Room, w: Waiting) => {
  const left = (x: Waiting[], error?: string) => (error ? x.map(y => (y.form === w.form ? { ...y, error } : y)) : x.filter(y => y.form !== w.form))
  try {
    const got = await api<{ chat: ChatHead; message: Message }>('chat/send', 'POST', { ...goesTo(r), text: w.text, form: w.form })
    if (same(s.room?.target, r.target)) changeRoom({ waiting: left(s.room!.waiting) })
    arrived(got.chat, got.message)
  } catch (e) { if (same(s.room?.target, r.target)) { changeRoom({ waiting: left(s.room!.waiting, why(e)) }); if (e instanceof ApiError && e.status === 400) readRoom() } }
}
export const sendText = (text: string) => {
  const w = { form: key(), text, error: '' }
  changeRoom({ waiting: [...s.room!.waiting, w] })
  return sendOne(s.room!, w)
}
/** With the same key, so a message that did arrive is not there twice. */
export const sendAgain = (w: Waiting) => {
  changeRoom({ waiting: s.room!.waiting.map(x => (x.form === w.form ? { ...x, error: '' } : x)) })
  return sendOne(s.room!, w)
}
export const dropWaiting = (form: string) => changeRoom({ waiting: s.room!.waiting.filter(x => x.form !== form) })
export const sendFile = async (file: { name: string; data: string; kind: string; text: string; form: string }) => {
  const got = await api<{ chat: ChatHead; message: Message }>('chat/documents', 'POST', { ...file, chat: goesTo(s.room!) })
  arrived(got.chat, got.message)
}

let typed = 0
/** At most once in 4 seconds, and only when somebody is there to see it. */
export const typing = () => {
  const head = s.room?.head
  if (!head?.id || !head.online || Date.now() - typed < 4000) return
  typed = Date.now()
  api(`chat/typing/${head.id}`, 'POST', {}).catch(() => { /* not important */ })
}

// What comes over the line

const sideOf = (kind: ChatKind, a: string, b: string) => (kind === 'PO vendor' ? a[0] === b[0] : a === b)
const arrived = (c: ChatHead, m: Message) => {
  const mine = m.from === s.me, here = inRoom(c)
  if (here) {
    const fresh = !s.room!.head?.id
    changeRoom({ messages: join(s.room!.messages, [m]), ...(!mine && { typing: '' }) })
    // Who answers has read what came before, so the ticks follow without a second event
    if (!mine && s.room!.head && !sideOf(c.kind, m.from, s.me)) changeHead({ seen: Math.max(s.room!.head.seen, m.id) })
    if (fresh) readRoom() // the first message made the chat, so its head is a new one
    else { if (mine) changeHead({ lastRead: Math.max(s.room!.head!.lastRead, m.id) }); readSoon() }
  }
  if (m.document && c.order) set({ files: { ...s.files, [c.order]: m.id } })
  const row = s.chats.find(x => x.id === c.id)
  if (row && row.last >= m.id) return // known already: the answer to a send and the line both bring it
  if (!row) { loadList(); return }
  const seen = mine || here && s.panel && !document.hidden
  const next = { ...row, ...c, message: m, unread: row.unread }
  set({ chats: [next, ...s.chats.filter(x => x.id !== c.id)] })
  if (!seen) setUnread(c.id!, row.unread + 1)
  else if (mine) setUnread(c.id!, 0)
}

type Event = { type: 'hello' } | { type: 'message'; chat: ChatHead; message: Message } | { type: 'read'; chat: number; person: string; last: number } | { type: 'typing'; chat: number; person: string }
  | { type: 'online'; chat: number; on: boolean } | { type: 'kept'; chat: number; id: number; by: string } | { type: 'status'; order: string } | { type: 'document'; id: number; status: Doc['status']; scanned: boolean }
let typingEnds: ReturnType<typeof setTimeout> | undefined
export const take = (e: Event) => {
  const head = s.room?.head
  if (e.type === 'hello') { set({ line: 'open' }); loadList(); readRoom() }
  else if (e.type === 'message') arrived(e.chat, e.message)
  else if (e.type === 'read') {
    if (e.person === s.me) { const row = s.chats.find(c => c.id === e.chat); if (row && e.last >= row.last) setUnread(e.chat, 0) }
    else if (head?.id === e.chat && !sideOf(head.kind, e.person, s.me)) changeHead({ seen: Math.max(head.seen, e.last) })
  } else if (e.type === 'typing' && head?.id === e.chat) {
    changeRoom({ typing: head.kind === 'PO vendor' ? (e.person[0] === 'v' ? head.vendor : 'Kalyani') : e.person.slice(2) })
    clearTimeout(typingEnds)
    typingEnds = setTimeout(() => changeRoom({ typing: '' }), 6000)
  } else if (e.type === 'online' && head?.id === e.chat) changeHead({ online: e.on })
  else if (e.type === 'kept' && head?.id === e.chat) changeRoom({ messages: s.room!.messages.map(m => (m.id === e.id ? { ...m, kept: e.by } : m)) })
  else if (e.type === 'status' && head?.order === e.order) readRoom()
  else if (e.type === 'document' && s.room) changeRoom({ messages: s.room.messages.map(m => (m.document?.id === e.id ? { ...m, document: { ...m.document, status: e.status, scanned: e.scanned } } : m)) })
}

/** Reads the events out of what came, and gives back the piece of an event that is not complete yet. */
export const cut = (text: string): [Event[], string] => {
  const parts = text.split('\n\n'), rest = parts.pop()!
  return [parts.flatMap(p => (p.startsWith('data: ') ? [JSON.parse(p.slice(6)) as Event] : [])), rest]
}

const SILENT = 65_000 // the server gives a sign every 25 seconds
/** Keeps the line open until the returned function is called. After a break it waits longer each time, up to a minute. */
export const startLine = () => {
  let stop = new AbortController(), ended = false, wait = 1000, sleeping: ReturnType<typeof setTimeout> | undefined, wake = () => {}
  const back = () => { if (!document.hidden) { wake(); readSoon() } }
  document.addEventListener('visibilitychange', back)
  window.addEventListener('online', back)
  ;(async () => {
    while (!ended) {
      stop = new AbortController()
      let quiet: ReturnType<typeof setTimeout> | undefined
      const alive = () => { clearTimeout(quiet); quiet = setTimeout(() => stop.abort(), SILENT) }
      try {
        alive()
        const res = await openLine(stop.signal)
        if (res.status === 404) { set({ line: 'off' }); return }
        if (!res.ok || !res.body) throw new Error()
        const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
        for (let rest = ''; ;) {
          const { done, value } = await reader.read()
          if (done) break
          alive(); wait = 1000
          const [events, left] = cut(rest + value)
          rest = left
          events.forEach(take)
        }
      } catch { /* tried again below */ } finally { clearTimeout(quiet) }
      if (ended) return
      set({ line: 'closed' })
      await new Promise<void>(ok => { wake = ok; sleeping = setTimeout(ok, wait + Math.random() * 1000) })
      clearTimeout(sleeping)
      wait = Math.min(60_000, wait * 2)
    }
  })()
  return () => { ended = true; stop.abort(); wake(); clearTimeout(timer); document.removeEventListener('visibilitychange', back); window.removeEventListener('online', back) }
}
/** Another person logs in, or this one logs out. */
export const forgetChat = () => { clearTimeout(timer); login++; set({ ...NEW, room: undefined }) }
