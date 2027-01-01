import Badge from '@mui/material/Badge'
import IconButton from '@mui/material/IconButton'
import OutlinedInput from '@mui/material/OutlinedInput'
import Tooltip from '@mui/material/Tooltip'
import { ArrowLeft, Bookmark, Check, CheckCheck, MessagesSquare, Paperclip, Search, SendHorizontal, SquarePen, X } from 'lucide-react'
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { closeRoom, dropWaiting, findChats, loadList, moreChats, olderMessages, openRoom, readRoom, readSoon, sendAgain, sendText, showPanel, startLine, typing, useChat, type ChatRow, type Message, type Room, type RoomHead } from '../../api/chat'
import { say } from '../../api/store'
import { Btn, LoadError, Status } from '../../components/kit'
import { Bar, Waiting } from '../../components/wait'
import { showQty } from '../../domain/store'
import { withColour } from '../../domain/po'
import { api, why } from '../../login/server'
import { shown } from '../../navigation/modules'
import { MarkPo } from './MarkPo'
import { DocCard, SendDoc } from './documents'

/** The button in the top bar. It also keeps the line for new messages open, as long as somebody is logged in. */
export const ChatButton = ({ children }: { children?: ReactNode }) => {
  const { line, panel, fresh } = useChat()
  useEffect(startLine, [])
  if (line === 'off') return null
  const name = fresh ? `Chats, ${fresh} with new messages` : 'Chats'
  return <Tooltip title={children ? '' : 'Chats'}><button className="chat-button" aria-label={name} aria-expanded={panel} onClick={() => showPanel(!panel)}><Badge badgeContent={fresh} color="error"><MessagesSquare size={20} /></Badge>{children}</button></Tooltip>
}

const time = (on: string) => new Date(on).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })
const dayOf = (on: string) => new Date(on).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
const dayName = (on: string) => { const d = dayOf(on); return d === dayOf(new Date().toISOString()) ? 'Today' : d === dayOf(new Date(Date.now() - 86_400_000).toISOString()) ? 'Yesterday' : d }

/** At the right, beside the page. So a PO stays in sight while somebody writes about it. On a phone it takes the whole screen. */
export const ChatPanel = () => {
  const { panel, room, me } = useChat()
  const box = useRef<HTMLElement>(null)
  useEffect(() => { if (panel) box.current?.focus({ preventScroll: true }) }, [panel])
  useEffect(() => { document.body.classList.toggle('chat-open', panel); return () => document.body.classList.remove('chat-open') }, [panel])
  if (!panel) return null
  return <aside ref={box} className="chat-panel" aria-label="Chats" tabIndex={-1} onKeyDown={e => { if (e.key === 'Escape') showPanel(false) }}>
    {room ? <RoomView key={JSON.stringify(room.target)} room={room} me={me} /> : <ChatList />}
  </aside>
}
const Close = () => <IconButton aria-label="Close the chats" onClick={() => showPanel(false)}><X size={20} /></IconButton>

// All chats

const ChatList = () => {
  const { chats, more, ready, error, me, line } = useChat()
  const [text, setText] = useState('')
  const [found, setFound] = useState<ChatRow[]>()
  const [people, setPeople] = useState(false)
  const words = text.trim()
  useEffect(() => {
    if (words.length < 2) return setFound(undefined)
    let here = true
    const t = setTimeout(() => findChats(words).then(x => { if (here) setFound(x) }, e => say(why(e), true)), 400)
    return () => { here = false; clearTimeout(t) }
  }, [words])
  const office = me.startsWith('u:'), rows = words.length < 2 ? chats : found
  return <>
    <header><h2>{people ? 'New chat' : 'Chats'}</h2>{office && !people && <Tooltip title="New chat"><IconButton aria-label="New chat" onClick={() => setPeople(true)}><SquarePen size={18} /></IconButton></Tooltip>}{people && <Btn onClick={() => setPeople(false)}>Back</Btn>}<Close /></header>
    {people ? <People /> : <>
      <div className="chat-find"><OutlinedInput size="small" fullWidth value={text} onChange={e => setText(e.target.value)} placeholder={office ? 'Search name, PO, vendor or message' : 'Search PO or message'} startAdornment={<Search size={16} />} inputProps={{ 'aria-label': 'Search in your chats' }} /></div>
      {ready && line === 'closed' && <p className="chat-off" role="status">Connecting again…</p>}
      <LoadError error={error} old={ready} loading={false} retry={loadList} />
      <ul className="chat-list">
        {!rows && !error && <ListRows />}
        {!ready && !error && !words && <ListRows />}
        {rows?.map(c => <li key={c.id}><button onClick={() => openRoom({ id: c.id! })}>
          <span className="chat-row"><b>{c.title}</b>{c.message && <small>{dayName(c.message.on) === 'Today' ? time(c.message.on) : dayName(c.message.on)}</small>}</span>
          {c.kind !== 'Private' && office && <small className={c.kind === 'PO vendor' ? 'chat-kind out' : 'chat-kind'}>{c.kind === 'PO vendor' ? c.vendor : 'Office only'}</small>}
          <span className="chat-row"><span className="chat-last">{c.message && `${c.message.from === me ? 'You: ' : c.kind === 'Private' ? '' : `${c.message.name}: `}${c.message.text || c.message.document?.name || ''}`}</span>{c.unread > 0 && <i className="badge" aria-label={`${c.unread} new`}>{c.unread > 99 ? '99+' : c.unread}</i>}</span>
        </button></li>)}
      </ul>
      {ready && rows && !rows.length && <p className="chat-empty">{words ? 'Nothing found.' : office ? 'No chat yet. Press the pen to write to a user, or open a PO and press Chat with vendor.' : 'No chat yet. Press Chat in one of your orders.'}</p>}
      {more && rows === chats && <div className="chat-more"><Btn onClick={() => moreChats().catch(e => say(why(e), true))}>Older chats</Btn></div>}
    </>}
  </>
}
const ListRows = () => <li><Waiting className="text-wait chat-wait">{[60, 80, 45, 70, 55, 75].map((w, i) => <Bar key={i} w={`${w}%`} h={i % 2 ? 10 : 14} />)}</Waiting></li>

const People = () => {
  const [list, setList] = useState<{ name: string; online: boolean }[]>()
  const [text, setText] = useState('')
  useEffect(() => { api<{ people: NonNullable<typeof list> }>('chat/people').then(x => setList(x.people), e => say(why(e), true)) }, [])
  const some = list?.filter(p => p.name.includes(text.trim().toLowerCase()))
  return <>
    <div className="chat-find"><OutlinedInput size="small" fullWidth autoFocus value={text} onChange={e => setText(e.target.value)} placeholder="Search a user" startAdornment={<Search size={16} />} inputProps={{ 'aria-label': 'Search a user' }} /></div>
    <ul className="chat-list">{!some ? <ListRows /> : some.map(p => <li key={p.name}><button onClick={() => openRoom({ to: p.name })}><span className="chat-row"><b>{p.name}</b>{p.online && <small className="online">Online</small>}</span></button></li>)}</ul>
    {some && !some.length && <p className="chat-empty">No other user with this name can log in.</p>}
  </>
}

// One chat

const RoomView = ({ room, me }: { room: Room; me: string }) => {
  const { head, messages, error } = room, office = me.startsWith('u:')
  const side = head && head.kind !== 'Private' && office
  return <>
    <header>
      <IconButton aria-label="Back to all chats" onClick={closeRoom}><ArrowLeft size={20} /></IconButton>
      <div className="chat-title"><h2>{head?.title ?? ('order' in room.target ? room.target.order : 'to' in room.target ? room.target.to : 'Chat')}</h2>
        <small role="status">{room.typing ? `${room.typing} is typing…` : head && [head.kind === 'PO vendor' && (office ? head.vendor : 'Kalyani'), head.kind !== 'PO team' && (head.online ? 'Online' : 'Not online')].filter(Boolean).join(' · ')}</small></div>
      <Close />
    </header>
    {side && <nav className="chat-sides" aria-label="Who reads it">
      <button aria-pressed={head.kind === 'PO vendor'} onClick={() => openRoom({ order: head.order, side: 'vendor' })}>With vendor</button>
      <button aria-pressed={head.kind === 'PO team'} onClick={() => openRoom({ order: head.order, side: 'team' })}>Office only</button>
    </nav>}
    {head?.order && <PoHead head={head} office={office} />}
    {error && <LoadError error={error} old={messages.length > 0} loading={false} retry={readRoom} />}
    {!head && !error ? <div className="chat-log"><Waiting className="text-wait chat-wait">{[50, 70, 40, 64, 52].map((w, i) => <Bar key={i} w={`${w}%`} h={34} />)}</Waiting></div> : <Log room={room} me={me} />}
    {head && (head.may ? <Write room={room} /> : <p className="chat-closed">{head.why}</p>)}
  </>
}

/** What the chat is about: how far the PO is, who buys, what is ordered, and until when the chat is there. */
const PoHead = ({ head, office }: { head: RoomHead; office: boolean }) => {
  const [marking, setMarking] = useState(false)
  return <section className="chat-po" aria-label="Purchase order">
    <div className="chat-row"><Status tone={head.status === 'Destroyed' ? 'bad' : head.status === 'Completed' ? 'good' : head.status.includes('pending') ? 'wait' : 'plain'}>{head.status}</Status>
      {head.hold && <Status tone="bad">Legal hold</Status>}<span className="chat-grow" />
      {office && shown('/po') && <Link to={`/po?open=${encodeURIComponent(head.order)}`} onClick={() => { if (!matchMedia('(min-width: 801px)').matches) showPanel(false) }}>Open PO</Link>}
      {(head.mayMark || head.mayHold) && head.kind === 'PO vendor' && head.purchaser && <button className="link" onClick={() => setMarking(true)}>Dispute or hold</button>}</div>
    {!!head.lines?.length && <details><summary>{head.lines.length} {head.lines.length === 1 ? 'item' : 'items'}{office && head.purchaser && `, purchaser ${head.purchaser}`}</summary><ul>{head.lines.map((l, i) => <li key={i}>{withColour(l.name, l.colour)}: {showQty(l.qty)} {l.unit}</li>)}</ul></details>}
    {head.kind === 'PO team' ? <small>Only the office reads this. The vendor never sees it.</small> : office && <small>{head.vendor} reads this chat.</small>}
    {head.deleteOn && <small>This chat will be deleted on <b>{dayOf(head.deleteOn)}</b>. Invoices and other documents stay.</small>}
    {head.deleted && <small>The chat of this PO was deleted on {dayOf(head.deleted)}, after the PO was completed.</small>}
    {marking && <MarkPo head={head} onClose={() => setMarking(false)} />}
  </section>
}

const Log = ({ room, me }: { room: Room; me: string }) => {
  const { messages, waiting, more, older, head } = room
  const box = useRef<HTMLDivElement>(null)
  const last = messages.at(-1)?.id
  // The box stands on its end (column-reverse), so older messages that come in at the top do not move what is being read
  useEffect(() => { const b = box.current; if (b && (b.scrollTop > -160 || messages.at(-1)?.from === me)) b.scrollTop = 0; readSoon() }, [last]) // eslint-disable-line
  const look = () => { const b = box.current!; if (b.scrollHeight - b.clientHeight + b.scrollTop < 120) olderMessages() }
  useEffect(() => { if (more) look() }, [more, last]) // a short page does not scroll, so the next one is read at once
  const sending = waiting.filter(w => !messages.some(m => m.form === w.form))
  return <div ref={box} className="chat-log" onScroll={look} tabIndex={0} role="log" aria-label="Messages"><div>
    {older && <Waiting className="text-wait"><Bar w="55%" h={30} /><Bar w="40%" h={30} /></Waiting>}
    {!messages.length && !sending.length && head && <p className="chat-empty">{head.may ? 'No message yet.' : ''}</p>}
    {messages.map((m, i) => <div key={m.id}>
      {(!i || dayOf(messages[i - 1].on) !== dayOf(m.on)) && <p className="chat-day">{dayName(m.on)}</p>}
      <Bubble m={m} mine={m.from === me} named={m.from !== me && head?.kind !== 'Private' && messages[i - 1]?.from !== m.from} seen={m.id <= (head?.seen ?? 0)} keep={!!head?.mayMark} />
    </div>)}
    {sending.map(w => <div key={w.form} className="bubble mine wait"><p>{w.text}</p>{w.error ? <small className="bad-text">Not sent. {w.error} <button className="link" onClick={() => sendAgain(w)}>Send again</button> <button className="link" onClick={() => dropWaiting(w.form)}>Delete</button></small> : <small>Sending…</small>}</div>)}
  </div></div>
}

const Bubble = ({ m, mine, named, seen, keep }: { m: Message; mine: boolean; named: boolean; seen: boolean; keep: boolean }) => {
  const mark = async () => { try { await api('chat/keep', 'POST', { message: m.id, on: !m.kept }); say(m.kept ? 'It goes with the chat now' : 'Kept. It stays when the chat is deleted') } catch (e) { say(why(e), true) } }
  return <div className={`bubble${mine ? ' mine' : ''}${m.kept ? ' kept' : ''}`}>
    {named && <b>{m.name}</b>}
    {m.document && <DocCard d={m.document} />}
    {m.text && <p>{m.text}</p>}
    <small>{m.kept && <span>Decision, kept by {m.kept}</span>}<time dateTime={m.on}>{time(m.on)}</time>{mine && (seen ? <CheckCheck size={14} aria-label="Read" /> : <Check size={14} aria-label="Sent" />)}
      {keep && <Tooltip title={m.kept ? 'Do not keep' : 'Keep as decision'}><button aria-label={m.kept ? 'Do not keep this message' : 'Keep this message as a decision'} aria-pressed={!!m.kept} onClick={mark}><Bookmark size={14} fill={m.kept ? 'currentColor' : 'none'} /></button></Tooltip>}</small>
  </div>
}

const Write = ({ room }: { room: Room }) => {
  const [text, setText] = useState('')
  const [file, setFile] = useState<File>()
  const pick = useRef<HTMLInputElement>(null)
  const go = () => { const t = text.trim(); if (!t) return; setText(''); sendText(t) }
  const key = (e: KeyboardEvent) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); go() } }
  return <form className="chat-write" onSubmit={e => { e.preventDefault(); go() }}>
    <input ref={pick} type="file" hidden aria-label="File to send" accept=".pdf,.xlsx,.xls,.jpg,.jpeg,.png,.webp" onChange={e => { setFile(e.target.files?.[0]); e.target.value = '' }} />
    <Tooltip title="Send a file"><IconButton aria-label="Send a file" onClick={() => pick.current?.click()}><Paperclip size={20} /></IconButton></Tooltip>
    <OutlinedInput size="small" fullWidth multiline maxRows={6} value={text} onChange={e => { setText(e.target.value); typing() }} onKeyDown={key} placeholder="Write a message" inputProps={{ 'aria-label': 'Message', maxLength: 4000 }} />
    <IconButton type="submit" aria-label="Send" color="primary" disabled={!text.trim()}><SendHorizontal size={20} /></IconButton>
    {file && <SendDoc file={file} inChat={room.head!.kind} onClose={() => setFile(undefined)} />}
  </form>
}

/** The button in a PO. It says how many messages of that chat are new. */
export const PoChatBtn = ({ order, side, children, primary }: { order: string; side: 'vendor' | 'team'; children: ReactNode; primary?: boolean }) => {
  const { chats, line } = useChat()
  if (line === 'off') return null
  const row = chats.find(c => c.order === order && c.kind === (side === 'vendor' ? 'PO vendor' : 'PO team'))
  return <Btn kind={primary ? 'primary' : undefined} icon={<MessagesSquare size={16} />} onClick={() => openRoom({ order, side })}>{children}{!!row?.unread && <i className="badge">{row.unread}</i>}</Btn>
}
