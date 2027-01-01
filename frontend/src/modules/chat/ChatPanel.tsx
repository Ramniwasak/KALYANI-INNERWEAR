import Badge from '@mui/material/Badge'
import IconButton from '@mui/material/IconButton'
import OutlinedInput from '@mui/material/OutlinedInput'
import Tooltip from '@mui/material/Tooltip'
import { Image, MessagesSquare, Paperclip, Search, SquarePen } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { closeRoom, findChats, loadList, moreChats, now, openRoom, showPanel, startLine, useChat, type ChatRow } from '../../api/chat'
import { say } from '../../api/store'
import { Btn, LoadError } from '../../components/kit'
import { Bar, Waiting } from '../../components/wait'
import { api, why } from '../../login/server'
import { isPhoto } from './documents'
import { Avatar, Close, dayName, PHONE, time } from './parts'
import { RoomView } from './Room'

/** The button in the top bar. It also keeps the line for new messages open, as long as somebody is logged in. */
export const ChatButton = ({ children }: { children?: ReactNode }) => {
  const { line, panel, fresh } = useChat()
  useEffect(startLine, [])
  useTitle(fresh)
  if (line === 'off') return null
  const name = fresh ? `Chats, ${fresh} with new messages` : 'Chats'
  return <Tooltip title={children ? '' : 'Chats'}><button className="chat-button" aria-label={name} aria-expanded={panel} onClick={() => showPanel(!panel)}><Badge badgeContent={fresh} color="error"><MessagesSquare size={20} /></Badge>{children}</button></Tooltip>
}

/** The number of chats with something new stands in the name of the browser tab too. */
const useTitle = (fresh: number) => useEffect(() => {
  const bare = () => document.title.replace(/^\(\d+\) /, '')
  const put = () => { const want = fresh ? `(${fresh}) ${bare()}` : bare(); if (document.title !== want) document.title = want }
  put()
  const watch = new MutationObserver(put), title = document.querySelector('title')
  if (title) watch.observe(title, { childList: true })
  return () => { watch.disconnect(); document.title = bare() }
}, [fresh])

/** On a phone the chat is a page of its own: "back" goes from a chat to the list and from there out of it, and the keyboard never covers the message that is written. */
const usePhone = (box: RefObject<HTMLElement | null>, panel: boolean) => {
  useEffect(() => {
    if (!panel || !matchMedia(PHONE).matches) return
    const mark = () => history.pushState({ ...history.state, chat: true }, '')
    const back = () => {
      if (history.state?.chat) return
      if (now().room) { closeRoom(); mark() } else showPanel(false)
    }
    const view = window.visualViewport
    const fit = () => { const b = box.current; if (b && view) { b.style.height = `${view.height}px`; b.style.top = `${view.offsetTop}px` } }
    mark(); fit()
    window.addEventListener('popstate', back)
    view?.addEventListener('resize', fit); view?.addEventListener('scroll', fit)
    return () => {
      window.removeEventListener('popstate', back)
      view?.removeEventListener('resize', fit); view?.removeEventListener('scroll', fit)
      // Closed with the button: the mark goes too, unless another page was opened meanwhile
      setTimeout(() => { if (history.state?.chat && !now().panel) history.back() })
    }
  }, [panel, box])
}

/** At the right, beside the page. So a PO stays in sight while somebody writes about it. On a phone it takes the whole screen. */
export const ChatPanel = () => {
  const { panel, room, me } = useChat()
  const box = useRef<HTMLElement>(null)
  useEffect(() => { if (panel) box.current?.focus({ preventScroll: true }) }, [panel])
  useEffect(() => { document.body.classList.toggle('chat-open', panel); return () => document.body.classList.remove('chat-open') }, [panel])
  usePhone(box, panel)
  if (!panel) return null
  return <aside ref={box} className="chat-panel" aria-label="Chats" tabIndex={-1} onKeyDown={e => { if (e.key === 'Escape') showPanel(false) }}>
    {room ? <RoomView key={JSON.stringify(room.target)} room={room} me={me} /> : <ChatList />}
  </aside>
}

// All chats

const ChatList = () => {
  const { chats, more, ready, error, me, line, drafts } = useChat()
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
          <Avatar name={c.kind === 'PO vendor' && office ? c.vendor : c.title} kind={c.kind} order={!office} />
          <span className="chat-row"><b>{c.title}</b>{c.message && <small className={c.unread ? 'chat-fresh' : ''}>{dayName(c.message.on) === 'Today' ? time(c.message.on) : dayName(c.message.on)}</small>}</span>
          {c.kind !== 'Private' && office && <small className={c.kind === 'PO vendor' ? 'chat-kind out' : 'chat-kind'}>{c.kind === 'PO vendor' ? c.vendor : 'Office only'}</small>}
          <span className="chat-row"><span className={c.unread ? 'chat-last new' : 'chat-last'}><Last c={c} me={me} draft={drafts[`id=${c.id}`]} /></span>{c.unread > 0 && <i className="badge" aria-label={`${c.unread} new`}>{c.unread > 99 ? '99+' : c.unread}</i>}</span>
        </button></li>)}
      </ul>
      {ready && rows && !rows.length && <p className="chat-empty">{words ? 'Nothing found.' : office ? 'No chat yet. Press the pen to write to a user, or open a PO and press Chat with vendor.' : 'No chat yet. Press Chat in one of your orders.'}</p>}
      {more && rows === chats && <div className="chat-more"><Btn onClick={() => moreChats().catch(e => say(why(e), true))}>Older chats</Btn></div>}
    </>}
  </>
}
const Last = ({ c, me, draft }: { c: ChatRow; me: string; draft?: string }) => {
  if (draft) return <><em>Draft:</em> {draft}</>
  if (!c.message) return null
  const { from, name, text, document: d } = c.message
  return <>{from === me ? 'You: ' : c.kind === 'Private' ? '' : `${name}: `}{d && (isPhoto(d) ? <Image size={14} aria-hidden="true" /> : <Paperclip size={14} aria-hidden="true" />)}{text || (d && (isPhoto(d) ? 'Photo' : d.name))}</>
}
const ListRows = () => <li><Waiting className="text-wait chat-wait">{[60, 80, 45, 70, 55, 75].map((w, i) => <Bar key={i} w={`${w}%`} h={i % 2 ? 10 : 14} />)}</Waiting></li>

const People = () => {
  const [list, setList] = useState<{ name: string; online: boolean }[]>()
  const [text, setText] = useState('')
  useEffect(() => { api<{ people: NonNullable<typeof list> }>('chat/people').then(x => setList(x.people), e => say(why(e), true)) }, [])
  const some = list?.filter(p => p.name.includes(text.trim().toLowerCase()))
  return <>
    <div className="chat-find"><OutlinedInput size="small" fullWidth autoFocus value={text} onChange={e => setText(e.target.value)} placeholder="Search a user" startAdornment={<Search size={16} />} inputProps={{ 'aria-label': 'Search a user' }} /></div>
    <ul className="chat-list">{!some ? <ListRows /> : some.map(p => <li key={p.name}><button onClick={() => openRoom({ to: p.name })}><Avatar name={p.name} /><span className="chat-row"><b>{p.name}</b>{p.online && <small className="online">Online</small>}</span></button></li>)}</ul>
    {some && !some.length && <p className="chat-empty">No other user with this name can log in.</p>}
  </>
}

/** The button in a PO. It says how many messages of that chat are new. */
export const PoChatBtn = ({ order, side, children, primary }: { order: string; side: 'vendor' | 'team'; children: ReactNode; primary?: boolean }) => {
  const { chats, line } = useChat()
  if (line === 'off') return null
  const row = chats.find(c => c.order === order && c.kind === (side === 'vendor' ? 'PO vendor' : 'PO team'))
  return <Btn kind={primary ? 'primary' : undefined} icon={<MessagesSquare size={16} />} onClick={() => openRoom({ order, side })}>{children}{!!row?.unread && <i className="badge">{row.unread}</i>}</Btn>
}
