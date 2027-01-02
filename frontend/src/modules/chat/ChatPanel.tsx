import Badge from '@mui/material/Badge'
import IconButton from '@mui/material/IconButton'
import OutlinedInput from '@mui/material/OutlinedInput'
import Tooltip from '@mui/material/Tooltip'
import { Ban, Image, MessagesSquare, Moon, Paperclip, Search, Sun } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { useLocation } from 'react-router-dom'
import { closeRoom, faceKey, findChats, loadList, moreChats, now, onNotice, openRoom, showPanel, startLine, useChat, type ChatRow } from '../../api/chat'
import { notice } from '../../api/notices'
import { say } from '../../api/store'
import { Btn, LoadError, Status } from '../../components/kit'
import { Bar, Waiting } from '../../components/wait'
import { why } from '../../login/server'
import { isPhoto } from './documents'
import { darkVariables, PHONE } from '../../app/tokens'
import { Avatar, Close, dayName, Night, setDark, Size, time, useDark, useWide } from './parts'
import { MyPicture } from './dialogs'
import { RoomView } from './Room'

/** Keeps the line open over which everything new comes, as long as somebody is logged in. */
const useLine = () => useEffect(() => { onNotice(notice); return startLine() }, [])
/** For somebody who has no chats. */
export const Line = () => { useLine(); return null }

/** The button in the top bar. */
export const ChatButton = ({ children }: { children?: ReactNode }) => {
  const { line, panel, fresh } = useChat()
  useLine()
  useTitle(fresh)
  if (line === 'off') return null
  const name = fresh ? `Chats, ${fresh} with new messages` : 'Chats'
  return <Tooltip title={children ? '' : 'Chats'}><button className="chat-button" aria-label={name} aria-expanded={panel} onClick={() => showPanel(!panel, true)}><Badge badgeContent={fresh} color="error"><MessagesSquare size={20} /></Badge>{children}</button></Tooltip>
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

/**
 * Small, it stands at the right beside the page, so a PO stays in sight while somebody writes about it. Big, it has all chats at
 * the left and the open one at the right. On a phone it takes the whole screen, with one of both at a time.
 */
export const ChatPanel = () => {
  const { panel, room, me } = useChat()
  const box = useRef<HTMLElement>(null), wide = useWide(), dark = useDark(), { pathname } = useLocation(), at = useRef(pathname)
  // Another page was chosen in the menu, so the big chat makes room for it
  useEffect(() => { if (at.current !== pathname) { at.current = pathname; if (wide && now().wide) showPanel(false) } }, [pathname, wide])
  useEffect(() => { if (panel) box.current?.focus({ preventScroll: true }) }, [panel])
  useEffect(() => { document.body.classList.toggle('chat-open', panel); document.body.classList.toggle('chat-big', panel && wide); return () => document.body.classList.remove('chat-open', 'chat-big') }, [panel, wide])
  usePhone(box, panel)
  if (!panel) return null
  const open = room && <RoomView key={JSON.stringify(room.target)} room={room} me={me} />
  return <Night><aside ref={box} className={`chat-panel${wide ? ' wide' : ''}${dark ? ' chat-dark' : ''}`} style={dark ? darkVariables : undefined} aria-label="Chats" tabIndex={-1} onKeyDown={e => { if (e.key === 'Escape') showPanel(false) }}>
    {wide ? <><div className="chat-side"><ChatList /></div>{open || <div className="chat-none"><MessagesSquare size={40} strokeWidth={1.2} /><p>Choose a chat at the left.</p></div>}</> : open || <ChatList />}
  </aside></Night>
}

// All chats

const ChatList = () => {
  const { chats, more, ready, error, me, line, drafts, room, newer } = useChat()
  const dark = useDark(), wide = useWide()
  const [mine, setMine] = useState(false)
  const [text, setText] = useState('')
  const [found, setFound] = useState<ChatRow[]>()
  const words = text.trim()
  useEffect(() => {
    if (words.length < 2) return setFound(undefined)
    let here = true
    const t = setTimeout(() => findChats(words).then(x => { if (here) setFound(x) }, e => say(why(e), true)), 400)
    return () => { here = false; clearTimeout(t) }
  }, [words])
  const office = me.startsWith('u:'), rows = words.length < 2 ? chats : found
  return <>
    <header>
      {newer && <Tooltip title={office ? 'Your picture' : 'Picture of your company'}><button className="chat-me" aria-label="Change your picture" onClick={() => setMine(true)}><Avatar name={me.split(':')[office ? 1 : 2] || 'V'} who={faceKey(me)} /></button></Tooltip>}
      <h2>Chats</h2>
      <Tooltip title={dark ? 'Light' : 'Dark'}><IconButton aria-label={dark ? 'Light chat' : 'Dark chat'} onClick={() => setDark(!dark)}>{dark ? <Sun size={19} /> : <Moon size={19} />}</IconButton></Tooltip>
      {!(wide && room) && <><Size /><Close /></>}
    </header>
    {mine && <MyPicture office={office} onClose={() => setMine(false)} />}
    <>
      <div className="chat-find"><OutlinedInput size="small" fullWidth value={text} onChange={e => setText(e.target.value)} placeholder={office ? 'Search PO, vendor or message' : 'Search PO or message'} startAdornment={<Search size={16} />} inputProps={{ 'aria-label': 'Search in your chats' }} /></div>
      {ready && line === 'closed' && <p className="chat-off" role="status">Connecting again…</p>}
      <LoadError error={error} old={ready} loading={false} retry={loadList} />
      <ul className="chat-list">
        {!rows && !error && <ListRows />}
        {!ready && !error && !words && <ListRows />}
        {rows?.map(c => <li key={c.id}><button aria-current={wide && (room?.head?.id === c.id || !!room && 'id' in room.target && room.target.id === c.id) ? 'true' : undefined} onClick={() => openRoom({ id: c.id! })}>
          <Avatar name={office ? c.vendor : c.title} order={!office} who={office && c.vendorCode ? `v:${c.vendorCode}` : undefined} />
          <span className="chat-row"><b>{c.title}</b>{c.message && <small className={c.unread ? 'chat-fresh' : ''}>{dayName(c.message.on) === 'Today' ? time(c.message.on) : dayName(c.message.on)}</small>}</span>
          <span className="chat-row"><small className="chat-kind">{office ? c.vendor : 'Kalyani'}</small>{c.state && <Status tone={c.state === 'Completed' ? 'good' : c.state === 'Destroyed' ? 'bad' : 'plain'}>{c.state}</Status>}</span>
          <span className="chat-row"><span className={c.unread ? 'chat-last new' : 'chat-last'}><Last c={c} me={me} draft={drafts[`id=${c.id}`]} /></span>{c.unread > 0 && <i className="badge" aria-label={`${c.unread} new`}>{c.unread > 99 ? '99+' : c.unread}</i>}</span>
        </button></li>)}
      </ul>
      {ready && rows && !rows.length && <p className="chat-empty">{words ? 'Nothing found.' : office ? 'No chat yet. Open an approved PO and press Chat with vendor.' : 'No chat yet. Press Chat in one of your orders.'}</p>}
      {more && rows === chats && <div className="chat-more"><Btn onClick={() => moreChats().catch(e => say(why(e), true))}>Older chats</Btn></div>}
    </>
  </>
}
const Last = ({ c, me, draft }: { c: ChatRow; me: string; draft?: string }) => {
  if (draft) return <><em>Draft:</em> {draft}</>
  if (!c.message) return null
  const { from, name, text, document: d } = c.message
  if (c.message.deleted) return <><Ban size={14} aria-hidden="true" />Message deleted</>
  return <>{from === me ? 'You: ' : `${name}: `}{d && (isPhoto(d) ? <Image size={14} aria-hidden="true" /> : <Paperclip size={14} aria-hidden="true" />)}{text || (d && (isPhoto(d) ? 'Photo' : d.name))}</>
}
const ListRows = () => <li><Waiting className="text-wait chat-wait">{[60, 80, 45, 70, 55, 75].map((w, i) => <Bar key={i} w={`${w}%`} h={i % 2 ? 10 : 14} />)}</Waiting></li>

/** The button in a PO. It says how many messages of that chat are new. */
export const PoChatBtn = ({ order, children }: { order: string; children: ReactNode }) => {
  const { chats, line } = useChat()
  if (line === 'off') return null
  const row = chats.find(c => c.order === order)
  return <Btn icon={<MessagesSquare size={16} />} onClick={() => openRoom({ order }, false)}>{children}{!!row?.unread && <i className="badge">{row.unread}</i>}</Btn>
}
