import IconButton from '@mui/material/IconButton'
import Menu from '@mui/material/Menu'
import MenuItem from '@mui/material/MenuItem'
import OutlinedInput from '@mui/material/OutlinedInput'
import Tooltip from '@mui/material/Tooltip'
import { ArrowDown, ArrowLeft, Bookmark, Check, CheckCheck, ChevronDown, Clock, Copy, Paperclip, Reply, SendHorizontal, Smile, X } from 'lucide-react'
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, type ClipboardEvent, type DragEvent, type KeyboardEvent, type TouchEvent } from 'react'
import { Link } from 'react-router-dom'
import { closeRoom, draftKey, dropWaiting, keepDraft, now, olderMessages, openRoom, readRoom, readSoon, sendAgain, sendNow, showPanel, typing, useChat, type Message, type Quote, type Room, type RoomHead, type Waiting as Unsent } from '../../api/chat'
import { say } from '../../api/store'
import { LoadError, Status } from '../../components/kit'
import { Bar, Waiting } from '../../components/wait'
import { withColour } from '../../domain/po'
import { showQty } from '../../domain/store'
import { api, why } from '../../login/server'
import { shown } from '../../navigation/modules'
import { MarkPo } from './MarkPo'
import { DocCard, FILES, isPhoto, Photo, SendDoc } from './documents'
import { Avatar, Close, dayName, dayOf, PHONE, time } from './parts'

export const RoomView = ({ room, me }: { room: Room; me: string }) => {
  const { chats } = useChat()
  const { head, messages, error, target } = room, office = me.startsWith('u:')
  const row = 'id' in target ? chats.find(c => c.id === target.id) : undefined // its name is known before the chat itself has come
  const at = head ?? row, title = at?.title ?? ('order' in target ? target.order : 'to' in target ? target.to : 'Chat')
  const kind = at?.kind ?? ('to' in target ? 'Private' : 'order' in target && target.side === 'team' ? 'PO team' : 'PO vendor')
  const [reply, setReply] = useState<Quote>()
  const [file, setFile] = useState<File>()
  const [over, setOver] = useState(false)
  const may = !!head?.may
  const answer = useCallback((m: Message) => setReply({ id: m.id, from: m.from, name: m.name, text: m.text.slice(0, 200), file: m.document?.name ?? '' }), [])
  const drop = (e: DragEvent) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files[0]; if (f && may) setFile(f) }
  return <div className="chat-room" onDragOver={e => { if (may && e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true) } }} onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false) }} onDrop={drop}>
    <header>
      <IconButton aria-label="Back to all chats" onClick={closeRoom}><ArrowLeft size={20} /></IconButton>
      <Avatar name={kind === 'PO vendor' && office ? at?.vendor || title : title} kind={kind} order={!office} />
      <div className="chat-title"><h2>{title}</h2>
        <small role="status" className={room.typing ? 'online' : ''}>{room.typing ? `${room.typing} is typing…` : head && [kind === 'PO vendor' && (office ? head.vendor : 'Kalyani'), kind === 'PO team' ? 'Office only' : head.online ? 'Online' : 'Not online'].filter(Boolean).join(' · ')}</small></div>
      <Close />
    </header>
    {head && kind !== 'Private' && office && <nav className="chat-sides" aria-label="Who reads it">
      <button aria-pressed={kind === 'PO vendor'} onClick={() => openRoom({ order: head.order, side: 'vendor' })}>With vendor</button>
      <button aria-pressed={kind === 'PO team'} onClick={() => openRoom({ order: head.order, side: 'team' })}>Office only</button>
    </nav>}
    {head?.order && <PoHead head={head} office={office} />}
    {error && <LoadError error={error} old={messages.length > 0} loading={false} retry={readRoom} />}
    {!head && !error ? <div className="chat-log"><Waiting className="text-wait chat-wait">{[50, 70, 40, 64, 52].map((w, i) => <Bar key={i} w={`${w}%`} h={34} />)}</Waiting></div> : <Log room={room} me={me} onReply={may ? answer : undefined} />}
    {head && (may ? <Write room={room} reply={reply} me={me} onReply={setReply} onFile={setFile} /> : <p className="chat-closed">{head.why}</p>)}
    {over && <p className="chat-drop">Leave the file here</p>}
    {file && head && <SendDoc file={file} inChat={head.kind} onSend={(text, f) => { sendNow(text, reply, f); setReply(undefined) }} onClose={() => setFile(undefined)} />}
  </div>
}

/** What the chat is about: how far the PO is, who buys, what is ordered, and until when the chat is there. */
const PoHead = ({ head, office }: { head: RoomHead; office: boolean }) => {
  const [marking, setMarking] = useState(false)
  return <section className="chat-po" aria-label="Purchase order">
    <div className="chat-row"><Status tone={head.status === 'Destroyed' ? 'bad' : head.status === 'Completed' ? 'good' : head.status.includes('pending') ? 'wait' : 'plain'}>{head.status}</Status>
      {head.hold && <Status tone="bad">Legal hold</Status>}<span className="chat-grow" />
      {office && shown('/po') && <Link to={`/po?open=${encodeURIComponent(head.order)}`} onClick={() => { if (matchMedia(PHONE).matches) showPanel(false) }}>Open PO</Link>}
      {(head.mayMark || head.mayHold) && head.kind === 'PO vendor' && head.purchaser && <button className="link" onClick={() => setMarking(true)}>Dispute or hold</button>}</div>
    {!!head.lines?.length && <details><summary>{head.lines.length} {head.lines.length === 1 ? 'item' : 'items'}{office && head.purchaser && `, purchaser ${head.purchaser}`}</summary><ul>{head.lines.map((l, i) => <li key={i}>{withColour(l.name, l.colour)}: {showQty(l.qty)} {l.unit}</li>)}</ul></details>}
    {head.kind === 'PO team' ? <small>Only the office reads this. The vendor never sees it.</small> : office && <small>{head.vendor} reads this chat.</small>}
    {head.deleteOn && <small>This chat will be deleted on <b>{dayOf(head.deleteOn)}</b>. Invoices and other documents stay.</small>}
    {head.deleted && <small>The chat of this PO was deleted on {dayOf(head.deleted)}, after the PO was completed.</small>}
    {marking && <MarkPo head={head} onClose={() => setMarking(false)} />}
  </section>
}

const FAR = 240
/** A message of the server, or one that is on its way. Both stand in one list with the same key, so nothing jumps when it is saved. */
type Line = { key: string; from: string; on: string; m?: Message; w?: Unsent }

const Log = ({ room, me, onReply }: { room: Room; me: string; onReply?: (m: Message) => void }) => {
  const { messages, waiting, more, older, head, newFrom } = room
  const box = useRef<HTMLDivElement>(null)
  const [first] = useState(() => messages.at(-1)?.id ?? 0) // what comes after it moves in; what was there already just stands there
  const [awayFrom, setAwayFrom] = useState<number>() // the newest message when the person scrolled up
  const last = messages.at(-1)?.id ?? 0
  const toEnd = (smooth?: boolean) => box.current?.scrollTo({ top: 0, behavior: smooth ? 'smooth' : 'auto' })
  // The box stands on its end (column-reverse), so older messages that come in at the top do not move what is being read
  useEffect(() => { if (box.current!.scrollTop > -160 || messages.at(-1)?.from === me) toEnd(); readSoon() }, [last]) // eslint-disable-line
  useEffect(() => { if (waiting.length) toEnd() }, [waiting.length])
  useLayoutEffect(() => {
    const line = newFrom ? box.current!.querySelector('.chat-new') : null
    if (line && line.getBoundingClientRect().top < box.current!.getBoundingClientRect().top) line.scrollIntoView({ block: 'start' })
  }, [newFrom])
  const look = () => {
    const b = box.current!, far = b.scrollTop < -FAR
    if (far !== (awayFrom !== undefined)) setAwayFrom(far ? last : undefined)
    if (b.scrollHeight - b.clientHeight + b.scrollTop < 400) olderMessages()
  }
  useEffect(() => { if (more) look() }, [more, last]) // eslint-disable-line -- a short page does not scroll, so the next one is read at once
  /** To the message that was answered. Further up than a few pages it is not looked for. */
  const find = useCallback(async (id: number) => {
    const there = () => box.current?.querySelector(`[data-id="${id}"]`)
    for (let i = 0; i < 6 && !there() && now().room?.more; i++) { await olderMessages(); await new Promise(ok => setTimeout(ok, 50)) }
    const el = there()
    if (!el) return say('This message is too far up, or it was deleted')
    el.scrollIntoView({ block: 'center', behavior: 'smooth' })
    el.classList.remove('found'); void (el as HTMLElement).offsetWidth; el.classList.add('found')
  }, [])
  const lines: Line[] = [...messages.map(m => ({ key: m.form, from: m.from, on: m.on, m })), ...waiting.filter(w => !messages.some(m => m.form === w.form)).map(w => ({ key: w.form, from: me, on: w.on, w }))]
  const unseen = awayFrom === undefined ? 0 : messages.filter(m => m.id > awayFrom && m.from !== me).length
  return <div className="chat-space"><div ref={box} className="chat-log" onScroll={look} tabIndex={0} role="log" aria-label="Messages"><div>
    {older && <Waiting className="text-wait"><Bar w="55%" h={30} /><Bar w="40%" h={30} /></Waiting>}
    {!lines.length && head && <p className="chat-empty">{head.may ? 'No message yet. Write the first one.' : ''}</p>}
    {lines.map((x, i) => {
      const day = !i || dayOf(lines[i - 1].on) !== dayOf(x.on), start = day || lines[i - 1].from !== x.from || x.m?.id === newFrom
      return <div key={x.key} className={start ? 'chat-line start' : 'chat-line'}>
        {day && <p className="chat-day"><span>{dayName(x.on)}</span></p>}
        {!!newFrom && x.m?.id === newFrom && <p className="chat-new"><span>New messages</span></p>}
        <Bubble m={x.m} w={x.w} me={me} mine={x.from === me} come={!x.m || x.m.id > first} named={start && x.from !== me && head?.kind !== 'Private'} seen={!!x.m && x.m.id <= (head?.seen ?? 0)} keep={!!head?.mayMark} onReply={onReply} onFind={find} />
      </div>
    })}
  </div></div>
    {awayFrom !== undefined && <button className="chat-down" aria-label={unseen ? `To the newest message, ${unseen} new` : 'To the newest message'} onClick={() => toEnd(true)}><ArrowDown size={20} />{unseen > 0 && <i className="badge">{unseen}</i>}</button>}
  </div>
}

const LINK = /(https?:\/\/[^\s<>"]+[^\s<>".,;:!?)\]}])/g
const withLinks = (text: string) => text.split(LINK).map((x, i) => (i % 2 ? <a key={i} href={x} target="_blank" rel="noopener noreferrer">{x}</a> : x))
const ONLY_EMOJI = /^(?:\p{Extended_Pictographic}[\u{1F3FB}-\u{1F3FF}\uFE0F]*\s*){1,3}$/u

const Quoted = ({ q, me, onClick, onDrop }: { q: Quote; me: string; onClick?: () => void; onDrop?: () => void }) => {
  const inside = <><b>{q.from === me ? 'You' : q.name}</b><span>{q.text || q.file}</span></>
  return <div className="quoted">{onClick ? <button aria-label={`Go to the message: ${q.text || q.file}`} onClick={onClick}>{inside}</button> : <div>{inside}</div>}{onDrop && <IconButton size="small" aria-label="Do not answer this message" onClick={onDrop}><X size={16} /></IconButton>}</div>
}

const SWIPE = 56
interface BubbleProps { m?: Message; w?: Unsent; me: string; mine: boolean; come: boolean; named: boolean; seen: boolean; keep: boolean; onReply?: (m: Message) => void; onFind: (id: number) => void }
const Bubble = memo(({ m, w, me, mine, come, named, seen, keep, onReply, onFind }: BubbleProps) => {
  const [moves] = useState(come) // once, so that it does not move again when it is saved
  const [menu, setMenu] = useState<Element | null>(null)
  const el = useRef<HTMLDivElement>(null)
  const from = useRef<{ x: number; y: number; go: number } | null>(null)
  const text = m?.text ?? w!.text, doc = m?.document, quote = m ? m.reply : w!.reply
  const close = (then?: () => void) => () => { setMenu(null); then?.() }
  const mark = async () => { try { await api('chat/keep', 'POST', { message: m!.id, on: !m!.kept }); say(m!.kept ? 'It goes with the chat now' : 'Kept. It stays when the chat is deleted') } catch (e) { say(why(e), true) } }
  const copy = () => navigator.clipboard.writeText(text).then(() => say('Copied'), () => say('The browser did not allow it', true))
  const held = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(held.current), [])
  // To the right with a finger: answer this message. Held down: what else can be done with it
  const touch = {
    onTouchStart: (e: TouchEvent) => { clearTimeout(held.current); if (m) held.current = setTimeout(() => { from.current = null; setMenu(el.current) }, 450); from.current = m && onReply && e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY, go: 0 } : null },
    onTouchMove: (e: TouchEvent) => {
      if (!from.current || Math.hypot(e.touches[0].clientX - from.current.x, e.touches[0].clientY - from.current.y) > 8) clearTimeout(held.current)
      const f = from.current
      if (!f) return
      const x = e.touches[0].clientX - f.x, y = Math.abs(e.touches[0].clientY - f.y)
      if (!f.go && y > 10) { from.current = null; return }
      if (x > 12 && x > y) { f.go = Math.min(x - 12, SWIPE + 12); el.current!.style.transform = `translateX(${f.go}px)` }
    },
    onTouchEnd: () => { clearTimeout(held.current); const f = from.current; from.current = null; if (f?.go) { el.current!.style.transform = ''; if (f.go >= SWIPE) onReply!(m!) } },
    onTouchCancel: () => { clearTimeout(held.current); from.current = null; el.current!.style.transform = '' },
  }
  const big = !doc && !w?.file && !quote && ONLY_EMOJI.test(text)
  const foot = <small className="chat-time">{m?.kept && <span className="chat-kept"><Bookmark size={12} fill="currentColor" />Decision, kept by {m.kept}</span>}<time dateTime={m?.on ?? w!.on}>{time(m?.on ?? w!.on)}</time>
    {mine && (w ? <Clock size={13} aria-label={w.error ? 'Not sent' : 'Sending'} /> : seen ? <CheckCheck size={16} className="chat-read" aria-label="Read" /> : <Check size={16} aria-label="Sent" />)}</small>
  return <div ref={el} data-id={m?.id} {...touch} className={`bubble${mine ? ' mine' : ''}${m?.kept ? ' kept' : ''}${moves ? ' come' : ''}${big ? ' big' : ''}`} onContextMenu={e => { if (matchMedia('(hover: none)').matches) e.preventDefault() }}>
    {named && <b className="chat-name">{m!.name}</b>}
    {quote && <Quoted q={quote} me={me} onClick={m ? () => onFind(quote.id) : undefined} />}
    {doc ? isPhoto(doc) ? <Photo d={doc} /> : <DocCard d={doc} /> : w?.file && (w.file.url ? <div className="photo"><img src={w.file.url} alt={w.file.name} /></div> : <div className="doc"><Paperclip size={20} /><div><span>{w.file.name}</span><small>{w.file.kind}</small></div></div>)}
    {text ? <p>{withLinks(text)}{foot}</p> : foot}
    {w?.error && <small className="bad-text">Not sent. {w.error} <button className="link" onClick={() => sendAgain(w)}>Send again</button> <button className="link" onClick={() => dropWaiting(w.form)}>Delete</button></small>}
    {m && <button className="chat-more-button" aria-label="What to do with this message" aria-haspopup="menu" onClick={e => setMenu(e.currentTarget)}><ChevronDown size={16} /></button>}
    {m && menu && <Menu anchorEl={menu} open onClose={close()}>
      {onReply && <MenuItem onClick={close(() => onReply(m))}><Reply size={18} />Reply</MenuItem>}
      {text && <MenuItem onClick={close(copy)}><Copy size={18} />Copy</MenuItem>}
      {keep && <MenuItem onClick={close(mark)}><Bookmark size={18} fill={m.kept ? 'currentColor' : 'none'} />{m.kept ? 'Do not keep' : 'Keep as decision'}</MenuItem>}
    </Menu>}
  </div>
})

const EMOJI = ['👍', '👌', '🙏', '👏', '🤝', '💪', '✅', '❌', '😊', '😀', '😂', '😅', '🙂', '😉', '😍', '🤔', '😐', '😕', '😟', '😢', '😮', '😴', '🥳', '🎉', '❤️', '🔥', '⭐', '⚠️', '❓', '❗', '📦', '🚚', '🧵', '✂️', '👗', '📷', '📄', '💰', '📞', '⏰']

const Write = ({ room, reply, me, onReply, onFile }: { room: Room; reply?: Quote; me: string; onReply: (q?: Quote) => void; onFile: (f: File) => void }) => {
  const key = draftKey(room)
  const [text, setText] = useState(() => now().drafts[key] ?? '')
  const [faces, setFaces] = useState<Element | null>(null)
  const pick = useRef<HTMLInputElement>(null), area = useRef<HTMLTextAreaElement>(null), typed = useRef(text)
  typed.current = text
  useEffect(() => () => keepDraft(key, typed.current), [key])
  useEffect(() => { if (reply || matchMedia('(hover: hover)').matches) area.current?.focus() }, [reply]) // on a phone the keyboard comes only with a press
  const go = () => { const t = text.trim(); if (!t) return; setText(''); sendNow(t, reply); onReply(undefined); area.current?.focus() }
  const press = (e: KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); go() }
    if (e.key === 'Escape' && reply) { e.stopPropagation(); onReply(undefined) }
  }
  const paste = (e: ClipboardEvent) => { const f = [...e.clipboardData.files][0]; if (f && !e.clipboardData.getData('text')) { e.preventDefault(); onFile(f) } }
  const face = (x: string) => {
    const a = area.current!, at = a.selectionStart ?? text.length
    setText(text.slice(0, at) + x + text.slice(a.selectionEnd ?? at)); setFaces(null)
    setTimeout(() => { a.focus(); a.setSelectionRange(at + x.length, at + x.length) })
  }
  return <form className="chat-write" onSubmit={e => { e.preventDefault(); go() }}>
    {reply && <Quoted q={reply} me={me} onDrop={() => onReply(undefined)} />}
    <input ref={pick} type="file" hidden aria-label="File to send" accept={FILES} onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onFile(f) }} />
    <div>
      <span className="desk-only"><Tooltip title="Emoji"><IconButton aria-label="Emoji" aria-haspopup="menu" onClick={e => setFaces(e.currentTarget)}><Smile size={20} /></IconButton></Tooltip></span>
      <Tooltip title="Send a file"><IconButton aria-label="Send a file" onClick={() => pick.current?.click()}><Paperclip size={20} /></IconButton></Tooltip>
      <OutlinedInput size="small" fullWidth multiline maxRows={6} inputRef={area} value={text} onChange={e => { setText(e.target.value); typing() }} onKeyDown={press} onPaste={paste} placeholder="Write a message" inputProps={{ 'aria-label': 'Message', maxLength: 4000 }} />
      {/* The press does not take the focus, so the keyboard of a phone stays open */}
      <IconButton type="submit" className="chat-send" aria-label="Send" disabled={!text.trim()} onMouseDown={e => e.preventDefault()}><SendHorizontal size={18} /></IconButton>
    </div>
    <Menu anchorEl={faces} open={!!faces} onClose={() => setFaces(null)} anchorOrigin={{ vertical: 'top', horizontal: 'left' }} transformOrigin={{ vertical: 'bottom', horizontal: 'left' }} slotProps={{ list: { className: 'chat-faces' } }}>{EMOJI.map(x => <MenuItem key={x} onClick={() => face(x)}>{x}</MenuItem>)}</Menu>
  </form>
}
