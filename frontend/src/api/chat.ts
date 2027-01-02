import { useSyncExternalStore } from 'react'
import { api, ApiError, getFile, openLine, socketAddress, upload, why } from '../login/server'
import { lineIs, stale } from './live'

/**
 * The chats. The list is read once. After that one open line brings each new message, and only the chat it belongs to is
 * changed: nothing is asked again and again. When the line was away, only what was missed is read.
 */
export interface Doc { id: number; name: string; kind: string; type: string; size: number; status: 'Scanning' | 'Ready' | 'Blocked'; scanned: boolean }
/** The message that another one answers, cut short. */
export interface Quote { id: number; from: string; name: string; text: string; file: string; deleted?: boolean }
export interface Message { id: number; from: string; name: string; text: string; on: string; form: string; kept: string; document: Doc | null; reply?: Quote | null
  edited?: boolean; deleted?: boolean; forwarded?: boolean; /** Person -> emoji and name. */ reactions?: Record<string, [string, string]>; /** Only when it is new: it reached the other side. */ delivered?: boolean }
export interface ChatHead { id: number | null; title: string; order: string; vendor: string; vendorCode?: string; last: number }
export interface ChatRow extends ChatHead { unread: number; state?: string; message: Message | null }
export interface RoomHead extends ChatHead {
  may: boolean; why: string; online: boolean; seen: number; lastRead: number; status: string; completedOn: string; deleteOn: string; deleted: string
  purchaser?: string; lines?: { name: string; colour: string; qty: string; unit: string }[]
  /** A server before version 45 does not know these. */
  lastSeen?: string; pinned?: Quote[]; delivered?: number; pictures?: Record<string, string>
  /** Only for the office. */
  issue?: string; hold?: boolean; mayMark?: boolean; mayHold?: boolean
}
/** A file on its way. `url` shows a photo before it has arrived. */
export interface Sending { name: string; data: string; kind: string; size: number; type: string; url: string }
/** Written here, and not yet saved by the server. */
export interface Waiting { form: string; text: string; error: string; on: string; reply?: Quote; file?: Sending; /** How much of the file has gone, 0 to 1. */ part?: number; /** There was no connection: it goes by itself when the line is back. */ offline?: boolean }
/** Which chat: one of the list, or the one of a PO. */
export type Target = { id: number } | { order: string }
export interface Room { target: Target; head?: RoomHead; messages: Message[]; more: boolean; older: boolean; error: string; waiting: Waiting[]; typing: string; /** The first message that was new when the chat was opened. */ newFrom?: number }

interface State {
  /** off: this server has no chat yet. */
  line: 'closed' | 'open' | 'off'
  me: string; chats: ChatRow[]; more: boolean; fresh: number; ready: boolean; error: string
  panel: boolean; /** On a computer: all chats at the left and the open one at the right, in place of a small one beside the page. */ wide: boolean; room?: Room
  /** The server is of version 45 or later, so it knows pictures. */
  newer: boolean
  /** Person, or vendor as v:V001 -> when the picture was set. */
  faces: Record<string, string>
  /** What was written and not sent, by chat (draftKey). Only in memory, like everything here. */
  drafts: Record<string, string>
  /** Goes up when a file came into a chat of this PO, so that its list of documents is read again. */
  files: Record<string, number>
}
const NEW: State = { line: 'closed', me: '', chats: [], more: false, fresh: 0, ready: false, error: '', panel: false, wide: true, newer: false, faces: {}, files: {}, drafts: {} }
let s: State = NEW
const listeners = new Set<() => void>()
const set = (change: Partial<State>) => { s = { ...s, ...change }; listeners.forEach(fn => fn()) }
/** As it is at this moment, outside a screen. */
export const now = () => s
export const useChat = () => useSyncExternalStore(fn => { listeners.add(fn); return () => { listeners.delete(fn) } }, () => s)

const queryOf = (t: Target) => new URLSearchParams(Object.entries(t).map(([k, v]) => [k, String(v)])).toString()
const same = (a: Target | undefined, b: Target) => !!a && queryOf(a) === queryOf(b)
/** Is this the chat that a target without a number means? */
const means = (t: Target, c: ChatHead) => ('id' in t ? t.id === c.id : c.order === t.order)
const inRoom = (c: ChatHead) => !!s.room && (s.room.head?.id ? s.room.head.id === c.id : means(s.room.target, c) && (!s.room.head || s.room.head.vendor === c.vendor))
/** Chats that were open before, so that they stand there at once when they are opened again. The server is asked all the same. */
let before: Room[] = []
const KEEP_ROOMS = 30
const PAGE = 30
const keepRoom = () => {
  const r = s.room
  if (!r?.head) return
  const messages = r.messages.slice(-PAGE)
  before = [{ ...r, messages, more: r.more || r.messages.length > PAGE, older: false, error: '', typing: '', newFrom: undefined }, ...before.filter(x => !same(x.target, r.target) && !(r.head!.id && x.head!.id === r.head!.id))].slice(0, KEEP_ROOMS)
}
const keptRoom = (t: Target) => before.find(r => same(r.target, t) || ('id' in t ? r.head!.id === t.id : means(t, r.head!)))
export const draftKey = (r: Room) => queryOf(r.head?.id ? { id: r.head.id } : r.target)
export const keepDraft = (key: string, text: string) => { if ((s.drafts[key] ?? '') !== text) { const { [key]: _, ...rest } = s.drafts; set({ drafts: text ? { ...rest, [key]: text } : rest }) } }
const changeRoom = (change: Partial<Room>) => { if (s.room) set({ room: { ...s.room, ...change } }) }
const changeHead = (change: Partial<RoomHead>) => { if (s.room?.head) changeRoom({ head: { ...s.room.head, ...change } }) }

/** Adds messages without doubles, in their order. */
export const join = (old: Message[], more: Message[]): Message[] => [...new Map([...old, ...more].map(m => [m.id, m])).values()].sort((a, b) => a.id - b.id)

// The list

let login = 0 // goes up when the login changes, so that a late answer for the person before is dropped
export const loadList = async () => {
  const mine = login
  try {
    const got = await api<{ me: string; chats: ChatRow[]; more: boolean; new: number; pictures?: Record<string, string> }>('chat/list')
    if (mine !== login) return
    set({ me: got.me, chats: got.chats, more: got.more, fresh: got.new, ready: true, error: '', newer: !!got.pictures, faces: { ...s.faces, ...got.pictures } })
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

export const showPanel = (panel: boolean, wide = s.wide) => { if (!panel) keepRoom(); set({ panel, wide, ...(!panel && { room: undefined }) }) }
export const setWide = (wide: boolean) => set({ wide })
export const closeRoom = () => { keepRoom(); set({ room: undefined }) }
export const openRoom = (target: Target, wide = s.wide) => {
  if (wide !== s.wide) set({ wide })
  if (!same(s.room?.target, target)) {
    keepRoom()
    set({ panel: true, room: { messages: [], more: false, older: false, error: '', waiting: [], typing: '', ...keptRoom(target), target } })
  }
  else set({ panel: true })
  return readRoom()
}
/** Where the line "New messages" goes. 0: nowhere, also when the first new one is further up than this page. */
export const firstNew = (head: RoomHead, page: Message[], more: boolean, me: string) => {
  const at = page.findIndex(m => m.id > head.lastRead && m.from !== me)
  return at < 0 || !at && more ? 0 : page[at].id
}
/** The head and the newest page. Also after the line was away: what was there stays, and the missing ones come in. */
export const readRoom = async () => {
  const target = s.room?.target
  if (!target) return
  try {
    const got = await api<{ me: string; chat: RoomHead; messages: Message[]; more: boolean }>(`chat/open?${queryOf(target)}`)
    if (!same(s.room?.target, target)) return
    // Another chat than before, when the PO went to another vendor: then nothing of the old one stays
    const old = s.room!.head?.id && s.room!.head.id !== got.chat.id ? [] : s.room!.messages, gap = old.length > 0 && got.more && got.messages[0].id > old.at(-1)!.id
    // After a long break there can be a hole between the old page and the new one. Then the old page is read again by scrolling
    set({ me: got.me, faces: { ...s.faces, ...got.chat.pictures }, room: { ...s.room!, head: got.chat, error: '', messages: gap ? got.messages : join(old, got.messages), more: gap || !old.length ? got.more : s.room!.more,
      ...(s.room!.newFrom === undefined && { newFrom: firstNew(got.chat, got.messages, got.more, got.me) }) } })
    readSoon()
  } catch (e) {
    if (!same(s.room?.target, target)) return
    // The server says no, such as to a vendor after the PO was taken back: then nothing of it stays on the screen
    const gone = e instanceof ApiError && e.status >= 400 && e.status < 500
    if (gone) before = before.filter(r => !same(r.target, target) && r.head!.id !== s.room!.head?.id)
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

/** Reads up to a message that is further up, such as one that was searched. */
export const readUpTo = async (id: number) => {
  for (let i = 0; i < 12; i++) {
    const r = s.room
    if (!r?.head?.id || !r.messages.length || r.messages[0].id <= id || !r.more) return
    const got = await api<{ messages: Message[]; more: boolean }>(`chat/messages?id=${r.head.id}&before=${r.messages[0].id}&to=${id}`)
    if (s.room?.head?.id !== r.head.id) return
    changeRoom({ messages: join(got.messages, s.room.messages), more: got.more })
  }
}
export const findInRoom = async (id: number, text: string) => (await api<{ found: (Quote & { on: string })[] }>(`chat/find?id=${id}&q=${encodeURIComponent(text)}`)).found

// What is done with a message that is there

export const REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏', '✅', '❌']
const MINUTE = 60_000
/** The server decides; this only keeps what it would refuse out of the menu. */
export const mayEdit = (m: Message) => !m.kept && Date.now() - +new Date(m.on) < 15 * MINUTE
export const mayDelete = (m: Message) => !m.kept && Date.now() - +new Date(m.on) < 60 * MINUTE
const quoteOf = (q: Quote, m: Message): Quote => (q.id === m.id ? { ...q, text: m.text.slice(0, 200), file: m.document?.name ?? '', deleted: m.deleted } : q)
/** A message is another one now: where it stands, where it was answered, where it is pinned, and in the list. */
const changed = (chat: number, m: Message) => {
  if (s.room?.head?.id === chat) {
    changeRoom({ messages: s.room.messages.map(x => (x.id === m.id ? m : x.reply?.id === m.id ? { ...x, reply: quoteOf(x.reply, m) } : x)) })
    if (s.room.head.pinned) changeHead({ pinned: s.room.head.pinned.map(q => quoteOf(q, m)) })
    if (m.deleted && s.room.head.order) set({ files: { ...s.files, [s.room.head.order]: -m.id } })
  }
  before = before.map(r => (r.head?.id === chat ? { ...r, messages: r.messages.map(x => (x.id === m.id ? m : x)) } : r))
  if (s.chats.some(c => c.id === chat && c.message?.id === m.id)) set({ chats: s.chats.map(c => (c.id === chat && c.message?.id === m.id ? { ...c, message: m } : c)) })
}
const act = async (what: string, m: Message, more: object) => { const id = s.room!.head!.id!; changed(id, await api<Message>(`chat/${what}`, 'POST', { message: m.id, ...more })) }
export const editMessage = (m: Message, text: string) => act('edit', m, { text })
export const deleteMessage = (m: Message) => act('delete', m, {})
export const pinMessage = (m: { id: number }, on: boolean) => act('pin', m as Message, { on })
/** It shows at once, and goes back when the server says no. */
export const react = async (m: Message, emoji: string) => {
  const id = s.room!.head!.id!, { [s.me]: old, ...others } = m.reactions ?? {}, next = old?.[0] === emoji ? '' : emoji
  changed(id, { ...m, reactions: next ? { ...others, [s.me]: [next, ''] } : others })
  try { await act('react', m, { emoji: next }) } catch (e) { changed(id, m); throw e }
}
export const forward = async (m: Message, to: number[], form: string) =>
  (await api<{ sent: Sent[] }>('chat/forward', 'POST', { message: m.id, to, form })).sent.forEach(x => arrived(x.chat, x.message))
export const setPicture = async (data: string) => {
  const got = await api<{ of: string; pictures: Record<string, string> }>('chat/picture', 'POST', { data })
  const { [got.of]: _, ...rest } = s.faces
  set({ faces: { ...rest, ...got.pictures } })
}
/** Whose picture stands for a person: one of a vendor has the picture of the company. */
export const faceKey = (person: string) => (person[0] === 'v' ? person.split(':').slice(0, 2).join(':') : person)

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
/** Also when the person went to another chat meanwhile. */
const change = (t: Target, fn: (w: Waiting[]) => Partial<Room>) => {
  if (same(s.room?.target, t)) changeRoom(fn(s.room!.waiting))
  else before = before.map(r => (same(r.target, t) ? { ...r, ...fn(r.waiting) } : r))
}
const uploads = new Map<string, AbortController>()
const sendOne = async (r: Room, w: Waiting) => {
  const mine = login, stop = new AbortController()
  const put = (more: Partial<Waiting>) => change(r.target, x => ({ waiting: x.map(y => (y.form === w.form ? { ...y, ...more } : y)) }))
  let shown = 0
  const part = (n: number) => { if (n - shown >= .04 || n === 1) { shown = n; put({ part: n }) } }
  try {
    const say = { text: w.text, form: w.form, reply: w.reply?.id }
    const got = await (w.file ? (uploads.set(w.form, stop), upload<Sent>('chat/documents', { ...say, name: w.file.name, kind: w.file.kind, data: w.file.data, chat: goesTo(r) }, part, stop.signal)) : api<Sent>('chat/send', 'POST', { ...goesTo(r), ...say }))
    if (mine !== login) return
    tries = 0
    if (w.file?.url && got.message.document) pictures.set(got.message.document.id, Promise.resolve(w.file.url))
    arrived(got.chat, got.message)
    change(r.target, x => ({ waiting: x.filter(y => y.form !== w.form) }))
  } catch (e) { if (mine !== login) return; put({ error: why(e), part: undefined, offline: e instanceof ApiError && e.status === 0 }); if (e instanceof ApiError && e.status === 0) tryLater(); if (same(s.room?.target, r.target) && e instanceof ApiError && e.status === 400) readRoom() } finally { uploads.delete(w.form) }
}
interface Sent { chat: ChatHead; message: Message }
/** It stands in the chat at once, with a clock, until the server has saved it. */
export const sendNow = (text: string, reply?: Quote, file?: Sending) => {
  const w: Waiting = { form: key(), text, error: '', on: new Date().toISOString(), reply, file }
  changeRoom({ waiting: [...s.room!.waiting, w] })
  return sendOne(s.room!, w)
}
/** All stand in the chat at once and go one after the other, so that they arrive in this order. */
export const sendFiles = async (text: string, reply: Quote | undefined, files: Sending[]) => {
  const all = files.map((file, i): Waiting => ({ form: key(), text: i ? '' : text, error: '', on: new Date().toISOString(), reply: i ? undefined : reply, file })), r = s.room!
  changeRoom({ waiting: [...r.waiting, ...all] })
  for (const w of all) await sendOne(r, w)
}
/** With the same key, so a message that did arrive is not there twice. */
export const sendAgain = (w: Waiting, r = s.room!) => {
  change(r.target, x => ({ waiting: x.map(y => (y.form === w.form ? { ...y, error: '', offline: false } : y)) }))
  return sendOne(r, w)
}
/** The line is back: what could not go without it goes now, in its order. */
let going = false, tries = 0, later: ReturnType<typeof setTimeout> | undefined
const sendLeft = async () => {
  if (going) return
  going = true
  clearTimeout(later)
  try { for (const r of [...(s.room ? [s.room] : []), ...before.filter(x => !same(s.room?.target, x.target))]) for (const w of r.waiting) if (w.offline) await sendAgain(w, r) } finally { going = false }
}
/** Also when the line did not notice the break. It waits longer each time, up to a minute. */
const tryLater = () => { clearTimeout(later); later = setTimeout(sendLeft, Math.min(60_000, 4000 * 2 ** tries++)) }
export const stopUpload = (form: string) => { uploads.get(form)?.abort(); dropWaiting(form) }
export const dropWaiting = (form: string) => changeRoom({ waiting: s.room!.waiting.filter(x => x.form !== form) })

/** Photos that were shown already, so that each comes over the line once. Gone when the login changes. */
const pictures = new Map<number, Promise<string>>()
export const pictureOf = (id: number) => {
  const there = pictures.get(id)
  if (there) return there
  const url = getFile(`chat/documents/file?id=${id}`).then(b => URL.createObjectURL(b))
  pictures.set(id, url)
  url.catch(() => pictures.delete(id)) // the next look tries it again
  return url
}
const faces = new Map<string, Promise<string>>()
export const faceOf = (who: string, since: string) => {
  const k = `${who} ${since}`, there = faces.get(k)
  if (there) return there
  const url = getFile(`chat/picture?of=${encodeURIComponent(who)}`).then(b => URL.createObjectURL(b))
  faces.set(k, url)
  url.catch(() => faces.delete(k))
  return url
}
const forgetPictures = () => { for (const all of [pictures, faces]) { all.forEach(p => p.then(URL.revokeObjectURL, () => { /* never came */ })); all.clear() } }

let typed = 0
/** At most once in 4 seconds, and only when somebody is there to see it. */
export const typing = () => {
  const head = s.room?.head
  if (!head?.id || !head.online || Date.now() - typed < 4000) return
  typed = Date.now()
  if (socket?.readyState === WebSocket.OPEN) return socket.send(JSON.stringify({ type: 'typing', chat: head.id }))
  api(`chat/typing/${head.id}`, 'POST', {}).catch(() => { /* not important */ })
}

// What comes over the line

/** Are both of the office, or both of the vendor? */
const sameSide = (a: string, b: string) => a[0] === b[0]
const arrived = (c: ChatHead, m: Message) => {
  const mine = m.from === s.me, here = inRoom(c)
  if (here) {
    const fresh = !s.room!.head?.id
    changeRoom({ messages: join(s.room!.messages, [m]), ...(!mine && { typing: '' }) })
    // Who answers has read what came before, so the ticks follow without a second event
    if (!mine && s.room!.head && !sameSide(m.from, s.me)) changeHead({ seen: Math.max(s.room!.head.seen, m.id) })
    if (mine && m.delivered && s.room!.head) changeHead({ delivered: Math.max(s.room!.head.delivered ?? 0, m.id) })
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

type Event = { type: 'hello' | 'ping' } | { type: 'stale'; lists: string[] } | { type: 'notice'; texts: string[] } | { type: 'message'; chat: ChatHead; message: Message } | { type: 'read'; chat: number; person: string; last: number } | { type: 'typing'; chat: number; person: string }
  | { type: 'online'; chat: number; on: boolean; at?: string } | { type: 'delivered'; chat: number; person: string; last: number } | { type: 'changed'; chat: number; message: Message } | { type: 'pinned'; chat: number; pinned: Quote[] } | { type: 'kept'; chat: number; id: number; by: string } | { type: 'status'; order: string } | { type: 'document'; id: number; status: Doc['status']; scanned: boolean }
let tellNotice: (texts: string[]) => void = () => {}
/** What somebody else did, in short words. */
export const onNotice = (fn: typeof tellNotice) => { tellNotice = fn }
let typingEnds: ReturnType<typeof setTimeout> | undefined
export const take = (e: Event) => {
  const head = s.room?.head
  if (e.type === 'hello') { set({ line: 'open' }); lineIs(true); loadList(); readRoom(); sendLeft() }
  else if (e.type === 'stale') stale(e.lists)
  else if (e.type === 'notice') tellNotice(e.texts)
  else if (e.type === 'message') arrived(e.chat, e.message)
  else if (e.type === 'read') {
    if (e.person === s.me) { const row = s.chats.find(c => c.id === e.chat); if (row && e.last >= row.last) setUnread(e.chat, 0) }
    else if (head?.id === e.chat && !sameSide(e.person, s.me)) changeHead({ seen: Math.max(head.seen, e.last) })
  } else if (e.type === 'typing' && head?.id === e.chat) {
    changeRoom({ typing: e.person[0] === 'v' ? head.vendor : 'Kalyani' })
    clearTimeout(typingEnds)
    typingEnds = setTimeout(() => changeRoom({ typing: '' }), 6000)
  } else if (e.type === 'online' && head?.id === e.chat) changeHead({ online: e.on, ...(!e.on && { lastSeen: e.at }) })
  else if (e.type === 'delivered') { if (head?.id === e.chat && !sameSide(e.person, s.me)) changeHead({ delivered: Math.max(head.delivered ?? 0, e.last) }) }
  else if (e.type === 'changed') changed(e.chat, e.message)
  else if (e.type === 'pinned') { if (head?.id === e.chat) changeHead({ pinned: e.pinned }) }
  else if (e.type === 'kept' && head?.id === e.chat) changeRoom({ messages: s.room!.messages.map(m => (m.id === e.id ? { ...m, kept: e.by } : m)) })
  else if (e.type === 'status') { if (head?.order === e.order) readRoom(); if (s.chats.some(c => c.order === e.order)) loadList() }
  else if (e.type === 'document' && s.room) changeRoom({ messages: s.room.messages.map(m => (m.document?.id === e.id ? { ...m, document: { ...m.document, status: e.status, scanned: e.scanned } } : m)) })
}

/** Reads the events out of what came, and gives back the piece of an event that is not complete yet. */
export const cut = (text: string): [Event[], string] => {
  const parts = text.split('\n\n'), rest = parts.pop()!
  return [parts.flatMap(p => (p.startsWith('data: ') ? [JSON.parse(p.slice(6)) as Event] : [])), rest]
}

const SILENT = 65_000 // the server gives a sign every 25 seconds
/** The line as a WebSocket. */
let socket: WebSocket | undefined
/** Some networks do not let a WebSocket through. After two tries without a word the line is the other kind: server-sent events. */
let refused = 0
const TRIES = 2, OPENS = 10_000
/** Ends when the line does. `alive` is called for everything that comes. */
const overSocket = async (stop: AbortSignal, alive: () => void) => {
  const { ticket } = await api<{ ticket: string }>('chat/ticket', 'POST', {})
  if (stop.aborted) return
  const w = new WebSocket(socketAddress(ticket))
  let spoke = false
  socket = w
  await new Promise<void>(ok => {
    const end = () => { clearTimeout(late); ok() }
    const late = setTimeout(() => w.close(), OPENS)
    stop.addEventListener('abort', () => { w.close(); end() })
    w.onclose = end
    w.onmessage = e => { clearTimeout(late); spoke = true; refused = 0; alive(); if (socket === w && !stop.aborted) take(JSON.parse(e.data)) }
  })
  if (socket === w) socket = undefined
  if (!spoke && !stop.aborted) refused++
}
/** The line as server-sent events. Also for a server that does not know the other kind yet. False: it has no chat at all. */
const overEvents = async (stop: AbortSignal, alive: () => void) => {
  const res = await openLine(stop)
  if (res.status === 404) return false
  if (!res.ok || !res.body) throw new Error()
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
  for (let rest = ''; ;) {
    const { done, value } = await reader.read()
    if (done) return true
    alive()
    const [events, left] = cut(rest + value)
    rest = left
    events.forEach(take)
  }
}
/** Keeps the line open until the returned function is called. After a break it waits longer each time, up to a minute. */
export const startLine = () => {
  let stop = new AbortController(), ended = false, wait = 1000, sleeping: ReturnType<typeof setTimeout> | undefined, wake = () => {}
  const back = () => { if (!document.hidden) { wake(); readSoon(); sendLeft() } }
  document.addEventListener('visibilitychange', back)
  window.addEventListener('online', back)
  ;(async () => {
    while (!ended) {
      stop = new AbortController()
      let quiet: ReturnType<typeof setTimeout> | undefined
      const alive = () => { clearTimeout(quiet); quiet = setTimeout(() => stop.abort(), SILENT) }
      const heard = () => { alive(); wait = 1000 }
      try {
        alive()
        if (refused < TRIES) {
          try { await overSocket(stop.signal, heard) } catch (e) { if (e instanceof ApiError && e.status === 404) { refused = TRIES; continue } throw e }
        } else if (!await overEvents(stop.signal, heard)) { set({ line: 'off' }); return }
      } catch { /* tried again below */ } finally { clearTimeout(quiet) }
      if (ended) return
      set({ line: 'closed' }); lineIs(false)
      await new Promise<void>(ok => { wake = ok; sleeping = setTimeout(ok, wait + Math.random() * 1000) })
      clearTimeout(sleeping)
      wait = Math.min(60_000, wait * 2)
    }
  })()
  return () => { ended = true; lineIs(false); stop.abort(); wake(); clearTimeout(timer); document.removeEventListener('visibilitychange', back); window.removeEventListener('online', back) }
}
/** Another person logs in, or this one logs out. */
export const forgetChat = () => { clearTimeout(timer); clearTimeout(later); tries = 0; login++; uploads.forEach(u => u.abort()); before = []; forgetPictures(); set({ ...NEW, room: undefined }) }
