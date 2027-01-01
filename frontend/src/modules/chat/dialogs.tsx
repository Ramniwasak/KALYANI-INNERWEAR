import { useEffect, useRef, useState } from 'react'
import { deleteMessage, faceKey, findChats, forward, setPicture, useChat, type ChatRow, type Message } from '../../api/chat'
import { say } from '../../api/store'
import { base64, Btn, Form, PopUp, Text } from '../../components/kit'
import { why } from '../../login/server'
import { Avatar } from './parts'
import { square } from './photo'

const MOST = 5
/** Into the chats of other POs. The server has the same rule: what belongs to one vendor never reaches another. */
export const Forward = ({ m, vendor, from, onClose }: { m: Message; vendor: string; from: number; onClose: () => void }) => {
  const { chats } = useChat()
  const [text, setText] = useState('')
  const [found, setFound] = useState<ChatRow[]>()
  const [to, setTo] = useState<ChatRow[]>([])
  const [busy, setBusy] = useState(false)
  const [form] = useState(() => `w${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`)
  const words = text.trim(), oneVendor = !!m.document || !m.from.startsWith('u:')
  useEffect(() => {
    if (words.length < 2) return setFound(undefined)
    let here = true
    const t = setTimeout(() => findChats(words).then(x => { if (here) setFound(x) }, e => say(why(e), true)), 400)
    return () => { here = false; clearTimeout(t) }
  }, [words])
  const rows = (words.length < 2 ? chats : found ?? []).filter(c => c.id !== from && (!oneVendor || c.vendor === vendor) && !['Completed', 'Destroyed'].includes(c.state ?? ''))
  const all = [...to, ...rows.filter(c => !to.some(t => t.id === c.id))]
  const go = async () => {
    setBusy(true)
    try { await forward(m, to.map(c => c.id!), form); say(to.length === 1 ? `Forwarded to ${to[0].title}` : `Forwarded to ${to.length} chats`); onClose() } catch (e) { say(why(e), true); setBusy(false) }
  }
  return <PopUp title="Forward to" onClose={onClose}><Form submit="Forward" busy={busy} disabled={!to.length} onSubmit={go}>
    <Text label="Search PO or vendor" value={text} onChange={setText} />
    {oneVendor && <p className="hint">{m.document ? 'A file' : 'What a vendor wrote'} can only go to other POs of {vendor}.</p>}
    <ul className="chat-to">{all.map(c => { const on = to.some(t => t.id === c.id); return <li key={c.id}><label>
      <input type="checkbox" checked={on} disabled={!on && to.length >= MOST} onChange={() => setTo(on ? to.filter(t => t.id !== c.id) : [...to, c])} />
      <span><b>{c.title}</b><small>{c.vendor}</small></span></label></li> })}</ul>
    {!all.length && <p className="hint">No other open chat.</p>}
  </Form></PopUp>
}

export const Delete = ({ m, onClose }: { m: Message; onClose: () => void }) => {
  const [busy, setBusy] = useState(false)
  const go = async () => { setBusy(true); try { await deleteMessage(m); onClose() } catch (e) { say(why(e), true); setBusy(false) } }
  return <PopUp title="Delete this message?" onClose={onClose}>
    <p>It goes for everybody in this chat. In its place stands “Message deleted”.{m.document && m.document.kind !== 'Chat file' && ` The document stays at the PO as ${m.document.kind}.`}</p>
    <div className="form-end"><Btn onClick={onClose}>Cancel</Btn><Btn kind="danger" busy={busy} onClick={go}>Delete</Btn></div>
  </PopUp>
}

export const MyPicture = ({ office, onClose }: { office: boolean; onClose: () => void }) => {
  const { me, faces } = useChat()
  const [busy, setBusy] = useState(false)
  const pick = useRef<HTMLInputElement>(null), who = faceKey(me)
  const save = async (file?: File) => {
    setBusy(true)
    try { await setPicture(file ? await base64(await square(file)) : ''); say(file ? 'Your picture is saved' : 'Your picture is taken away') } catch (e) { say(why(e), true) }
    setBusy(false)
  }
  return <PopUp title={office ? 'Your picture' : 'Picture of your company'} onClose={onClose}>
    <div className="chat-picture"><Avatar name={me.split(':')[office ? 1 : 2] || 'V'} who={who} /><p>{office ? 'Vendors and users see it in the chats.' : 'Kalyani sees it in your chats. It is the same for all persons of your company.'}</p></div>
    <input ref={pick} type="file" hidden aria-label="Your picture" accept="image/jpeg,image/png,image/webp" onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) save(f) }} />
    <div className="form-end">{faces[who] && <Btn onClick={() => save()} disabled={busy}>Take away</Btn>}<Btn kind="primary" busy={busy} onClick={() => pick.current?.click()}>Choose a photo</Btn></div>
  </PopUp>
}
