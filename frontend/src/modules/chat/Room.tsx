import IconButton from '@mui/material/IconButton'
import Menu from '@mui/material/Menu'
import MenuItem from '@mui/material/MenuItem'
import OutlinedInput from '@mui/material/OutlinedInput'
import Tooltip from '@mui/material/Tooltip'
import { ArrowDown, ArrowLeft, Ban, Bookmark, Check, CheckCheck, ChevronDown, Clock, Copy, Forward as ForwardIcon, Paperclip, Pencil, Pin, PinOff, Reply, Search, SendHorizontal, Smile, Trash2, X } from 'lucide-react'
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, type ClipboardEvent, type DragEvent, type KeyboardEvent, type RefObject, type TouchEvent } from 'react'
import { Link } from 'react-router-dom'
import { closeRoom, draftKey, dropWaiting, editMessage, faceKey, findInRoom, keepDraft, mayDelete, mayEdit, now, pinMessage, react, REACTIONS, readRoom, olderMessages, readSoon, readUpTo, sendAgain, sendFiles, sendNow, setWide, showPanel, stopUpload, typing, useChat, type Message, type Quote, type Room, type RoomHead, type Waiting as Unsent } from '../../api/chat'
import { say } from '../../api/store'
import { LoadError, Status } from '../../components/kit'
import { Bar, Waiting } from '../../components/wait'
import { withColour } from '../../domain/po'
import { showQty } from '../../domain/store'
import { api, why } from '../../login/server'
import { shown } from '../../navigation/modules'
import { Delete, Forward } from './dialogs'
import { MarkPo } from './MarkPo'
import { DocCard, FILES, isPhoto, Photo, SendDoc } from './documents'
import { PHONE } from '../../app/tokens'
import { Avatar, Close, dayName, dayOf, lastSeen, Size, time, useWide } from './parts'

export const RoomView = ({ room, me }: { room: Room; me: string }) => {
  const { chats } = useChat()
  const { head, messages, error, target } = room, office = me.startsWith('u:')
  const row = 'id' in target ? chats.find(c => c.id === target.id) : undefined // its name is known before the chat itself has come
  const at = head ?? row, title = at?.title ?? ('order' in target ? target.order : 'Chat')
  const [reply, setReply] = useState<Quote>()
  const [files, setFiles] = useState<File[]>()
  const [edit, setEdit] = useState<Message>()
  const [searching, setSearching] = useState(false)
  const jump = useRef<(id: number) => void>(() => {})
  const wide = useWide()
  const [over, setOver] = useState(false)
  const may = !!head?.may, newer = !!head?.pinned // what a server before version 45 cannot do is not offered
  const changeIt = useCallback((m: Message) => { setReply(undefined); setEdit(m) }, [])
  const choose = (all: FileList | File[]) => { const some = [...all]; if (some.length > MANY) say(`${MANY} files at once. The first ${MANY} are taken`); if (some.length) setFiles(some.slice(0, MANY)) }
  const answer = useCallback((m: Message) => { setEdit(undefined); setReply({ id: m.id, from: m.from, name: m.name, text: m.text.slice(0, 200), file: m.document?.name ?? '' }) }, [])
  const drop = (e: DragEvent) => { e.preventDefault(); setOver(false); if (may) choose(e.dataTransfer.files) }
  return <div className="chat-room" onDragOver={e => { if (may && e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true) } }} onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false) }} onDrop={drop}>
    <header>
      {!wide && <IconButton aria-label="Back to all chats" onClick={closeRoom}><ArrowLeft size={20} /></IconButton>}
      <Avatar name={at?.vendor || title} kalyani={!office} who={at?.vendorCode ? `v:${at.vendorCode}` : undefined} />
      <div className="chat-title"><h2>{title}</h2>
        <small role="status" className={room.typing || head?.online ? 'online' : ''}>{room.typing ? <>{room.typing} is typing<i className="chat-dots" aria-hidden="true"><b /><b /><b /></i></> : head && `${office ? head.vendor : 'Kalyani'} · ${head.online ? 'Online' : lastSeen(head.lastSeen)}`}</small></div>
      {newer && !!head?.id && <Tooltip title="Search in this chat"><IconButton aria-label="Search in this chat" aria-pressed={searching} onClick={() => setSearching(!searching)}><Search size={19} /></IconButton></Tooltip>}
      <Size /><Close />
    </header>
    {searching && head?.id ? <Find id={head.id} me={me} onGo={id => jump.current(id)} onClose={() => setSearching(false)} /> : head && <PoHead head={head} office={office} />}
    {!!head?.pinned?.length && <Pinned all={head.pinned} may={may} onGo={id => jump.current(id)} />}
    {error && <LoadError error={error} old={messages.length > 0} loading={false} retry={readRoom} />}
    {!head && !error ? <div className="chat-log"><Waiting className="text-wait chat-wait">{[50, 70, 40, 64, 52].map((w, i) => <Bar key={i} w={`${w}%`} h={34} />)}</Waiting></div> : <Log room={room} me={me} jump={jump} onReply={may ? answer : undefined} onEdit={may && newer ? changeIt : undefined} />}
    {head && (may ? <Write key={edit ? `edit ${edit.id}` : 'new'} room={room} reply={reply} edit={edit} me={me} onReply={setReply} onEdit={newer ? setEdit : undefined} onFiles={choose} /> : <p className="chat-closed">{head.why}</p>)}
    {over && <p className="chat-drop">Leave the files here</p>}
    {files && head && <SendDoc files={files} inChat onSend={(text, f) => { sendFiles(text, reply, f); setReply(undefined) }} onClose={() => setFiles(undefined)} />}
  </div>
}

const MANY = 10

const Find = ({ id, me, onGo, onClose }: { id: number; me: string; onGo: (id: number) => void; onClose: () => void }) => {
  const [text, setText] = useState('')
  const [found, setFound] = useState<(Quote & { on: string })[]>()
  const [at, setAt] = useState<number>()
  const words = text.trim()
  useEffect(() => {
    if (words.length < 2) return setFound(undefined)
    let here = true
    const t = setTimeout(() => findInRoom(id, words).then(x => { if (here) setFound(x) }, e => say(why(e), true)), 300)
    return () => { here = false; clearTimeout(t) }
  }, [id, words])
  return <section className="chat-search" aria-label="Search in this chat" onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }}>
    <div className="chat-row"><OutlinedInput autoFocus size="small" fullWidth value={text} onChange={e => setText(e.target.value)} placeholder="Search in this chat" startAdornment={<Search size={16} />} inputProps={{ 'aria-label': 'Words to find in this chat' }} /><IconButton aria-label="Close the search" onClick={onClose}><X size={18} /></IconButton></div>
    {found && !found.length && <p className="hint">Nothing found.</p>}
    {!!found?.length && <ul>{found.map(m => <li key={m.id}><button aria-current={at === m.id || undefined} onClick={() => { setAt(m.id); onGo(m.id) }}><span className="chat-row"><b>{m.from === me ? 'You' : m.name}</b><small>{dayName(m.on)}, {time(m.on)}</small></span><span>{m.text || m.file}</span></button></li>)}</ul>}
  </section>
}

/** The newest one shows. Each press goes to one, and the next press to the one before it. */
const Pinned = ({ all, may, onGo }: { all: Quote[]; may: boolean; onGo: (id: number) => void }) => {
  const [n, setN] = useState(0)
  const at = n % all.length, m = all[at]
  return <div className="chat-pinned"><Pin size={16} aria-hidden="true" /><button aria-label={`Go to the pinned message: ${m.text || m.file}`} onClick={() => { onGo(m.id); setN(at + 1) }}><b>Pinned{all.length > 1 && ` ${at + 1} of ${all.length}`}</b><span>{m.text || m.file}</span></button>
    {may && <Tooltip title="Take the pin away"><IconButton size="small" aria-label="Take the pin away" onClick={() => pinMessage(m, false).catch(e => say(why(e), true))}><PinOff size={16} /></IconButton></Tooltip>}</div>
}

/** What the chat is about: how far the PO is, who buys, what is ordered, and until when the chat is there. */
const PoHead = ({ head, office }: { head: RoomHead; office: boolean }) => {
  const [marking, setMarking] = useState(false)
  return <section className="chat-po" aria-label="Purchase order">
    <div className="chat-row"><Status tone={head.status === 'Destroyed' ? 'bad' : head.status === 'Completed' ? 'good' : head.status.includes('pending') ? 'wait' : 'plain'}>{head.status}</Status>
      {head.hold && <Status tone="bad">Legal hold</Status>}<span className="chat-grow" />
      {office && shown('/po') && <Link to={`/po?open=${encodeURIComponent(head.order)}`} onClick={() => { if (matchMedia(PHONE).matches) showPanel(false); else setWide(false) }}>Open PO</Link>}
      {(head.mayMark || head.mayHold) && head.purchaser && <button className="link" onClick={() => setMarking(true)}>Dispute or hold</button>}</div>
    {!!head.lines?.length && <details><summary>{head.lines.length} {head.lines.length === 1 ? 'item' : 'items'}{office && head.purchaser && `, purchaser ${head.purchaser}`}</summary><ul>{head.lines.map((l, i) => <li key={i}>{withColour(l.name, l.colour)}: {showQty(l.qty)} {l.unit}</li>)}</ul></details>}
    {office && <small>{head.vendor} reads this chat.</small>}
    {head.deleteOn && <small>This chat will be deleted on <b>{dayOf(head.deleteOn)}</b>. Invoices and other documents stay.</small>}
    {head.deleted && <small>The chat of this PO was deleted on {dayOf(head.deleted)}, after the PO was completed.</small>}
    {marking && <MarkPo head={head} onClose={() => setMarking(false)} />}
  </section>
}

const FAR = 240
/** A message of the server, or one that is on its way. Both stand in one list with the same key, so nothing jumps when it is saved. */
type Line = { key: string; from: string; on: string; m?: Message; w?: Unsent }

const Log = ({ room, me, jump, onReply, onEdit }: { room: Room; me: string; jump: RefObject<(id: number) => void>; onReply?: (m: Message) => void; onEdit?: (m: Message) => void }) => {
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
  /** To a message that was answered, pinned or searched. */
  const find = useCallback(async (id: number) => {
    const there = () => box.current?.querySelector(`[data-id="${id}"]`)
    if (!there()) { await readUpTo(id).catch(e => say(why(e), true)); await new Promise(ok => setTimeout(ok, 50)) }
    const el = there()
    if (!el) return say('This message is too far up, or it was deleted')
    el.scrollIntoView({ block: 'center', behavior: 'smooth' })
    el.classList.remove('found'); void (el as HTMLElement).offsetWidth; el.classList.add('found')
  }, [])
  useEffect(() => { jump.current = find }, [jump, find])
  const lines: Line[] = [...messages.map(m => ({ key: m.form, from: m.from, on: m.on, m })), ...waiting.filter(w => !messages.some(m => m.form === w.form)).map(w => ({ key: w.form, from: me, on: w.on, w }))]
  const unseen = awayFrom === undefined ? 0 : messages.filter(m => m.id > awayFrom && m.from !== me).length
  return <div className="chat-space"><div ref={box} className="chat-log" onScroll={look} tabIndex={0} role="log" aria-label="Messages"><div>
    {older && <Waiting className="text-wait"><Bar w="55%" h={30} /><Bar w="40%" h={30} /></Waiting>}
    {!lines.length && head && <p className="chat-empty">{head.may ? 'No message yet. Write the first one.' : ''}</p>}
    {lines.map((x, i) => {
      const day = !i || dayOf(lines[i - 1].on) !== dayOf(x.on), start = day || lines[i - 1].from !== x.from || x.m?.id === newFrom
      const them = x.from !== me
      return <div key={x.key} className={`chat-line${start ? ' start' : ''}${them ? ' them' : ''}`}>
        {day && <p className="chat-day"><span>{dayName(x.on)}</span></p>}
        {!!newFrom && x.m?.id === newFrom && <p className="chat-new"><span>New messages</span></p>}
        <div className="chat-hold">{them && start && <Avatar name={x.m!.name} who={faceKey(x.from)} />}
          <Bubble m={x.m} w={x.w} me={me} mine={!them} come={!x.m || x.m.id > first} named={start && them} tick={!x.m ? 0 : x.m.id <= (head?.seen ?? 0) ? 2 : x.m.id <= (head?.delivered ?? 0) ? 1 : 0} keep={!!head?.mayMark} pinned={!!x.m && !!head?.pinned?.some(p => p.id === x.m!.id)} onReply={onReply} onEdit={onEdit} onFind={find} /></div>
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
  const inside = <><b>{q.from === me ? 'You' : q.name}</b><span>{q.deleted ? 'Message deleted' : q.text || q.file}</span></>
  return <div className="quoted">{onClick ? <button aria-label={`Go to the message: ${q.text || q.file}`} onClick={onClick}>{inside}</button> : <div>{inside}</div>}{onDrop && <IconButton size="small" aria-label="Do not answer this message" onClick={onDrop}><X size={16} /></IconButton>}</div>
}

const SWIPE = 56
interface BubbleProps { m?: Message; w?: Unsent; me: string; mine: boolean; come: boolean; named: boolean; /** 2: read, 1: it arrived, 0: the server has it. */ tick: 0 | 1 | 2; keep: boolean; pinned: boolean; onReply?: (m: Message) => void; /** Also: reactions, pins and so on are possible here. */ onEdit?: (m: Message) => void; onFind: (id: number) => void }
const Bubble = memo(({ m, w, me, mine, come, named, tick, keep, pinned, onReply, onEdit, onFind }: BubbleProps) => {
  const [moves] = useState(come) // once, so that it does not move again when it is saved
  const [menu, setMenu] = useState<Element | null>(null)
  const [asks, setAsks] = useState<'forward' | 'delete'>()
  const el = useRef<HTMLDivElement>(null)
  const from = useRef<{ x: number; y: number; go: number } | null>(null)
  const text = m?.text ?? w!.text, doc = m?.document, quote = m ? m.reply : w!.reply
  const close = (then?: () => void) => () => { setMenu(null); then?.() }
  const mark = async () => { try { await api('chat/keep', 'POST', { message: m!.id, on: !m!.kept }); say(m!.kept ? 'It goes with the chat now' : 'Kept. It stays when the chat is deleted') } catch (e) { say(why(e), true) } }
  const copy = () => navigator.clipboard.writeText(text).then(() => say('Copied'), () => say('The browser did not allow it', true))
  const does = (job: Promise<unknown>) => { job.catch(e => say(why(e), true)) }
  const held = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(held.current), [])
  // To the right with a finger: answer this message. Held down: what else can be done with it
  const touch = {
    onTouchStart: (e: TouchEvent) => { clearTimeout(held.current); if (!el.current!.contains(e.target as Node)) return; if (m) held.current = setTimeout(() => { from.current = null; setMenu(el.current) }, 450); from.current = m && onReply && e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY, go: 0 } : null },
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
  if (m?.deleted) return <div data-id={m.id} className={`bubble gone${mine ? ' mine' : ''}`}><p><Ban size={14} aria-hidden="true" />{mine ? 'You deleted this message' : 'Message deleted'}<small className="chat-time"><time dateTime={m.on}>{time(m.on)}</time></small></p></div>
  const faces = Object.entries(m?.reactions ?? {}), count = new Map<string, string[]>()
  faces.forEach(([who, [emoji, name]]) => count.set(emoji, [...(count.get(emoji) ?? []), who === me ? 'You' : name]))
  const big = !doc && !w?.file && !quote && ONLY_EMOJI.test(text)
  const foot = <small className="chat-time">{m?.kept && <span className="chat-kept"><Bookmark size={12} fill="currentColor" />Decision, kept by {m.kept}</span>}{pinned && <Pin size={12} aria-label="Pinned" />}{m?.edited && <span>Edited</span>}<time dateTime={m?.on ?? w!.on}>{time(m?.on ?? w!.on)}</time>
    {mine && (w ? <Clock size={13} aria-label={w.error ? 'Not sent' : 'Sending'} /> : tick ? <CheckCheck size={16} className={tick === 2 ? 'chat-read' : undefined} aria-label={tick === 2 ? 'Read' : 'Delivered'} /> : <Check size={16} aria-label="Sent" />)}</small>
  return <div ref={el} data-id={m?.id} {...touch} className={`bubble${mine ? ' mine' : ''}${m?.kept ? ' kept' : ''}${moves ? ' come' : ''}${big ? ' big' : ''}${count.size ? ' has-faces' : ''}`} onContextMenu={e => { if (matchMedia('(hover: none)').matches) e.preventDefault() }}>
    {named && <b className="chat-name">{m!.name}</b>}
    {m?.forwarded && <small className="chat-forwarded"><ForwardIcon size={13} aria-hidden="true" />Forwarded</small>}
    {quote && <Quoted q={quote} me={me} onClick={m ? () => quote.deleted || onFind(quote.id) : undefined} />}
    {doc ? isPhoto(doc) ? <Photo d={doc} /> : <DocCard d={doc} /> : w?.file && (w.file.url ? <div className="photo"><img src={w.file.url} alt={w.file.name} /></div> : <div className="doc"><Paperclip size={20} /><div><span>{w.file.name}</span><small>{w.file.kind}</small></div></div>)}
    {text ? <p>{withLinks(text)}{foot}</p> : foot}
    {w?.file && !w.error && <div className="chat-part"><i role="progressbar" aria-label="Sending the file" aria-valuenow={Math.round((w.part ?? 0) * 100)}><b style={{ transform: `scaleX(${w.part ?? 0})` }} /></i><small>{w.part === 1 ? 'Saving…' : `${Math.round((w.part ?? 0) * 100)}%`}</small><button className="link" onClick={() => stopUpload(w.form)}>Stop</button></div>}
    {w?.error && <small className="bad-text">{w.offline ? 'Waiting for the connection. It goes by itself.' : `Not sent. ${w.error}`} <button className="link" onClick={() => sendAgain(w)}>Send again</button> <button className="link" onClick={() => dropWaiting(w.form)}>Delete</button></small>}
    {m && <button className="chat-more-button" aria-label="What to do with this message" aria-haspopup="menu" onClick={e => setMenu(e.currentTarget)}><ChevronDown size={16} /></button>}
    {m && count.size > 0 && <div className="chat-faces-on">{[...count].map(([emoji, names]) => <Tooltip key={emoji} title={names.join(', ')}><button aria-label={`${emoji} ${names.join(', ')}`} aria-pressed={names.includes('You')} disabled={!onEdit} onClick={() => does(react(m, emoji))}>{emoji}{names.length > 1 && <span>{names.length}</span>}</button></Tooltip>)}</div>}
    {m && asks === 'forward' && <Forward m={m} vendor={now().room?.head?.vendor ?? ''} from={now().room?.head?.id ?? 0} onClose={() => setAsks(undefined)} />}
    {m && asks === 'delete' && <Delete m={m} onClose={() => setAsks(undefined)} />}
    {m && menu && <Menu anchorEl={menu} open onClose={close()}>
      {onEdit && <li className="chat-react" role="none">{REACTIONS.map(x => <button key={x} role="menuitem" aria-label={`React with ${x}`} className={m.reactions?.[me]?.[0] === x ? 'on' : ''} onClick={close(() => does(react(m, x)))}>{x}</button>)}</li>}
      {onReply && <MenuItem onClick={close(() => onReply(m))}><Reply size={18} />Reply</MenuItem>}
      {text && <MenuItem onClick={close(copy)}><Copy size={18} />Copy</MenuItem>}
      {onEdit && <MenuItem onClick={close(() => setAsks('forward'))}><ForwardIcon size={18} />Forward</MenuItem>}
      {onEdit && <MenuItem onClick={close(() => does(pinMessage(m, !pinned)))}>{pinned ? <PinOff size={18} /> : <Pin size={18} />}{pinned ? 'Take the pin away' : 'Pin'}</MenuItem>}
      {onEdit && mine && mayEdit(m) && <MenuItem onClick={close(() => onEdit(m))}><Pencil size={18} />Edit</MenuItem>}
      {keep && <MenuItem onClick={close(mark)}><Bookmark size={18} fill={m.kept ? 'currentColor' : 'none'} />{m.kept ? 'Do not keep' : 'Keep as decision'}</MenuItem>}
      {onEdit && mine && mayDelete(m) && <MenuItem className="bad-text" onClick={close(() => setAsks('delete'))}><Trash2 size={18} />Delete</MenuItem>}
    </Menu>}
  </div>
})

const EMOJI = ['👍', '👌', '🙏', '👏', '🤝', '💪', '✅', '❌', '😊', '😀', '😂', '😅', '🙂', '😉', '😍', '🤔', '😐', '😕', '😟', '😢', '😮', '😴', '🥳', '🎉', '❤️', '🔥', '⭐', '⚠️', '❓', '❗', '📦', '🚚', '🧵', '✂️', '👗', '📷', '📄', '💰', '📞', '⏰']

const Write = ({ room, reply, edit, me, onReply, onEdit, onFiles }: { room: Room; reply?: Quote; edit?: Message; me: string; onReply: (q?: Quote) => void; onEdit?: (m?: Message) => void; onFiles: (f: File[]) => void }) => {
  const key = draftKey(room)
  const [text, setText] = useState(() => edit?.text ?? now().drafts[key] ?? '')
  const [busy, setBusy] = useState(false)
  const [faces, setFaces] = useState<Element | null>(null)
  const pick = useRef<HTMLInputElement>(null), area = useRef<HTMLTextAreaElement>(null), typed = useRef(text)
  typed.current = text
  useEffect(() => () => { if (!edit) keepDraft(key, typed.current) }, [key, edit])
  useEffect(() => { if (reply || edit || matchMedia('(hover: hover)').matches) area.current?.focus() }, [reply, edit]) // on a phone the keyboard comes only with a press
  const save = async (t: string) => {
    if (t === edit!.text) return onEdit!()
    setBusy(true)
    try { await editMessage(edit!, t); onEdit!() } catch (e) { say(why(e), true); setBusy(false) }
  }
  const go = () => { const t = text.trim(); if (edit) { if (t || edit.document) save(t); return } if (!t) return; setText(''); sendNow(t, reply); onReply(undefined); area.current?.focus() }
  const press = (e: KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); go() }
    if (e.key === 'Escape' && (reply || edit)) { e.stopPropagation(); if (edit) onEdit!(); else onReply(undefined) }
    // As in Telegram: the arrow up in an empty box takes the last own message again
    if (e.key === 'ArrowUp' && !text && !edit && onEdit) { const last = room.messages.findLast(m => m.from === me && !m.deleted); if (last && mayEdit(last)) { e.preventDefault(); onEdit(last) } }
  }
  const paste = (e: ClipboardEvent) => { const f = [...e.clipboardData.files]; if (f.length && !edit && !e.clipboardData.getData('text')) { e.preventDefault(); onFiles(f) } }
  const face = (x: string) => {
    const a = area.current!, at = a.selectionStart ?? text.length
    setText(text.slice(0, at) + x + text.slice(a.selectionEnd ?? at)); setFaces(null)
    setTimeout(() => { a.focus(); a.setSelectionRange(at + x.length, at + x.length) })
  }
  return <form className="chat-write" onSubmit={e => { e.preventDefault(); go() }}>
    {reply && <Quoted q={reply} me={me} onDrop={() => onReply(undefined)} />}
    {edit && <div className="quoted"><div><b>Edit message</b><span>{edit.text || edit.document?.name}</span></div><IconButton size="small" aria-label="Do not edit" onClick={() => onEdit!()}><X size={16} /></IconButton></div>}
    <input ref={pick} type="file" multiple hidden aria-label="File to send" accept={FILES} onChange={e => { const f = [...(e.target.files ?? [])]; e.target.value = ''; onFiles(f) }} />
    <div>
      <span className="desk-only"><Tooltip title="Emoji"><IconButton aria-label="Emoji" aria-haspopup="menu" onClick={e => setFaces(e.currentTarget)}><Smile size={20} /></IconButton></Tooltip></span>
      {!edit && <Tooltip title="Send files"><IconButton aria-label="Send files" onClick={() => pick.current?.click()}><Paperclip size={20} /></IconButton></Tooltip>}
      <OutlinedInput size="small" fullWidth multiline maxRows={6} inputRef={area} value={text} onChange={e => { setText(e.target.value); if (!edit) typing() }} onKeyDown={press} onPaste={paste} placeholder="Write a message" inputProps={{ 'aria-label': 'Message', maxLength: 4000 }} />
      {/* The press does not take the focus, so the keyboard of a phone stays open */}
      <IconButton type="submit" className="chat-send" aria-label={edit ? 'Save' : 'Send'} disabled={busy || !text.trim() && !edit?.document} onMouseDown={e => e.preventDefault()}>{edit ? <Check size={18} /> : <SendHorizontal size={18} />}</IconButton>
    </div>
    <Menu anchorEl={faces} open={!!faces} onClose={() => setFaces(null)} anchorOrigin={{ vertical: 'top', horizontal: 'left' }} transformOrigin={{ vertical: 'bottom', horizontal: 'left' }} slotProps={{ list: { className: 'chat-faces' } }}>{EMOJI.map(x => <MenuItem key={x} onClick={() => face(x)}>{x}</MenuItem>)}</Menu>
  </form>
}
