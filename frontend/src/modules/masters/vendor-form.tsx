import Tab from '@mui/material/Tab'
import Tabs from '@mui/material/Tabs'
import { MessageCircle } from 'lucide-react'
import { useState } from 'react'
import { sendPassword, type Mail } from '../../api/masters'
import { say } from '../../api/store'
import { Btn, Check, PopUp } from '../../components/kit'
import type { FieldDef } from '../../domain/masters'
import type { Row } from '../../domain/types'
import { PAGES, people } from '../../domain/vendor'
import { why } from '../../login/server'
import { FieldInput } from './field-input'

type Values = Record<string, string>

/** The four pages of a vendor. They are one form with one Save, so nothing typed is lost between them. */
export const VendorPages = ({ fields, v, onChange, page, onPage }: { fields: FieldDef[]; v: Values; onChange: (v: Values) => void; page: string; onPage: (page: string) => void }) => {
  const here = fields.filter(f => (f.page ?? PAGES[0]) === page)
  const next = PAGES[PAGES.indexOf(page as typeof PAGES[number]) + 1]
  return <>
    <Tabs className="form-pages" value={page} onChange={(_, to: string) => onPage(to)} variant="scrollable" scrollButtons={false} aria-label="Pages of the vendor">
      {PAGES.map((p, i) => <Tab key={p} id={`vendor-tab-${i}`} aria-controls="vendor-page" value={p} label={p} />)}
    </Tabs>
    <div id="vendor-page" role="tabpanel" aria-labelledby={`vendor-tab-${PAGES.indexOf(page as typeof PAGES[number])}`}>
      {[...new Set(here.map(f => f.part))].map(part => (
        <fieldset key={part ?? ''} className="form-part">
          {part && part !== page && <legend>{part}</legend>}
          <div className="grid">{here.filter(f => f.part === part).map(f => <FieldInput key={f.key} f={f} master="vendor" value={v[f.key]} onChange={x => onChange({ ...v, [f.key]: x })} />)}</div>
        </fieldset>
      ))}
      {here.every(f => f.optional) && <p className="hint">You can fill this page now or later.</p>}
      {next && <div className="next-page"><Btn onClick={() => onPage(next)}>Next: {next}</Btn></div>}
    </div>
  </>
}

/** Who gets the password. Only people who are filled in, each with a tick. */
export const ShareWith = ({ row, share, onShare }: { row: Values; share: string[]; onShare: (share: string[]) => void }) => {
  const list = people(row)
  return (
    <fieldset className="share-with"><legend>Who gets the password?</legend>
      {list.map(p => (
        <Check key={p.key} checked={share.includes(p.key)} onChange={on => onShare(on ? [...share, p.key] : share.filter(k => k !== p.key))}>
          <span><b>{p.name}</b> <small>{p.who}. {[p.phone && 'WhatsApp', p.email && 'Gmail'].filter(Boolean).join(' and ')}</small></span>
        </Check>
      ))}
      {!list.length && <p className="hint">Fill the name, phone and Gmail first.</p>}
      <p className="hint">All use the same login. The OTP comes only to the vendor&apos;s Gmail{row.email && ` ${row.email}`}.</p>
    </fieldset>
  )
}

/** The ticked people who are still in the form. */
export const chosen = (row: Values, share: string[]) => people(row).map(p => p.key).filter(k => share.includes(k))

/** Asks first, because the password that the vendor has now stops working. */
export const SendPassword = ({ row, onSent, onClose }: { row: Row; onSent: (sent: Sent) => void; onClose: () => void }) => {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [share, setShare] = useState(['vendor'])
  const to = chosen(row, share)
  const go = async () => {
    setBusy(true); setError('')
    try { const { mail } = await sendPassword(row.id, to); onSent({ row, mail: mail! }); onClose() } catch (e) { setError(why(e)); setBusy(false) }
  }
  return (
    <PopUp title="Send a new password?" onClose={onClose}>
      <p><b>{row.name}</b> ({row.id})</p>
      <p>The software makes a new strong password. {row.passwordSent && 'The old password stops working for everybody.'}</p>
      <ShareWith row={row} share={share} onShare={setShare} />
      {error && <p className="note bad" role="alert">{error}</p>}
      <div className="form-end"><Btn onClick={onClose}>Cancel</Btn><Btn kind="primary" disabled={busy || !to.length} onClick={go}>{busy ? 'Sending…' : 'Send password'}</Btn></div>
    </PopUp>
  )
}

export interface Sent { row: Row; mail: Mail }

/** The mails are gone. The same message for WhatsApp is ready in this pop-up only, because the server keeps no password. */
export const Shared = ({ row, mail, onClose }: Sent & { onClose: () => void }) => {
  const [opened, setOpened] = useState<string[]>([])
  const copy = async (text: string) => {
    try { await navigator.clipboard.writeText(text); say('Message copied') } catch { say('Could not copy. Press Open WhatsApp.', true) }
  }
  const open = (key: string, to: string, text: string) => {
    window.open(`https://wa.me/${to}?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer')
    setOpened([...opened, key])
  }
  return (
    <PopUp title="Send it on WhatsApp too" onClose={onClose}>
      <p><b>{row.name}</b> ({row.id})</p>
      <p>Open WhatsApp opens the chat of that person. The message with the user name and password is already written. Press send there.</p>
      <ul className="share-list">{mail.people!.map(p => (
        <li key={p.key}>
          <div><b>{p.name}</b> <small>{p.who}{p.to && `, +91 ${p.to.slice(2)}`}</small></div>
          {p.mailed ? <p className="note good" role="status">Mailed to {p.email}</p> : p.problem ? <p className="note bad" role="alert">The mail to {p.email} did not go. {p.problem}</p> : <p className="hint">No Gmail is saved, so only WhatsApp.</p>}
          <div className="form-end">
            <Btn onClick={() => copy(p.text)}>Copy message</Btn>
            {p.to && <Btn kind={opened.includes(p.key) ? undefined : 'primary'} icon={<MessageCircle size={16} />} onClick={() => open(p.key, p.to, p.text)}>{opened.includes(p.key) ? 'Open again' : 'Open WhatsApp'}</Btn>}
          </div>
        </li>
      ))}</ul>
      <p className="hint">Do it before you close this box. Later you need Send password again, and that makes a new password.</p>
      <div className="form-end"><Btn onClick={onClose}>Close</Btn></div>
    </PopUp>
  )
}
