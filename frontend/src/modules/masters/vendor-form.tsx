import Tab from '@mui/material/Tab'
import Tabs from '@mui/material/Tabs'
import { FileText, MessageCircle } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { sendPassword, vendorFile, type Mail } from '../../api/masters'
import { say } from '../../api/store'
import { Btn, Check, PopUp } from '../../components/kit'
import type { FieldDef } from '../../domain/masters'
import type { Row } from '../../domain/types'
import { DOCUMENTS, PAGES, people, type DocumentKey, withoutLogin } from '../../domain/vendor'
import { why } from '../../login/server'
import { FieldInput } from './field-input'

type Values = Record<string, string>

/** The four pages of a vendor. They are one form with one Save, so nothing typed is lost between them. */
export const VendorPages = ({ fields, v, onChange, wrong, page, onPage, documents }: { fields: FieldDef[]; v: Values; onChange: (key: string, value: string) => void; wrong: Record<string, string>; page: string; onPage: (page: string) => void; documents: ReactNode }) => {
  const here = fields.filter(f => (f.page ?? PAGES[0]) === page)
  const next = PAGES[PAGES.indexOf(page as typeof PAGES[number]) + 1]
  return <>
    <Tabs className="form-pages" value={page} onChange={(_, to: string) => onPage(to)} variant="scrollable" scrollButtons={false} aria-label="Pages of the vendor">
      {PAGES.map((p, i) => <Tab key={p} id={`vendor-tab-${i}`} aria-controls="vendor-page" value={p} label={fields.some(f => (f.page ?? PAGES[0]) === p && wrong[f.key]) ? <span>{p} <b className="bad-text">!</b></span> : p} />)}
    </Tabs>
    <div id="vendor-page" role="tabpanel" aria-labelledby={`vendor-tab-${PAGES.indexOf(page as typeof PAGES[number])}`}>
      {[...new Set(here.map(f => f.part))].map(part => (
        <fieldset key={part ?? ''} className="form-part">
          {part && part !== page && <legend>{part}</legend>}
          <div className="grid">{here.filter(f => f.part === part).map(f => <FieldInput key={f.key} f={f} master="vendor" value={v[f.key]} error={wrong[f.key]} onChange={x => onChange(f.key, x)} />)}</div>
        </fieldset>
      ))}
      {page === 'Bank' && documents}
      {here.every(f => f.optional) && <p className="hint">You can fill this page now or later.</p>}
      {next && <div className="next-page"><Btn onClick={() => onPage(next)}>Next: {next}</Btn></div>}
    </div>
  </>
}

/** undefined: nothing changed. A file: attach it. null: take the old one away. */
type Chosen = File | null | undefined
export type Files = Partial<Record<DocumentKey, Chosen>>

export const Documents = ({ row, files, onFiles }: { row: Values; files: Files; onFiles: (files: Files) => void }) => (
  <fieldset className="form-part"><legend>Documents</legend>
    {DOCUMENTS.map(([key, name]) => <OneDocument key={key} id={key} name={name} row={row} file={files[key]} onFile={f => onFiles({ ...files, [key]: f })} />)}
    <p className="hint">One file for each: PDF, JPG or PNG, 5 MB at most. Can be added later too.</p>
  </fieldset>
)

const OneDocument = ({ id, name, row, file, onFile }: { id: DocumentKey; name: string; row: Values; file: Chosen; onFile: (file: Chosen) => void }) => {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const pick = (f: File | undefined) => {
    setError('')
    if (!f) return
    if (!/\.(pdf|jpe?g|png)$/i.test(f.name)) return setError('Choose a PDF, JPG or PNG file.')
    if (f.size > 5 * 1024 * 1024) return setError('This file is too big. It can have 5 MB at most.')
    onFile(f)
  }
  const open = async () => {
    // Opened at once, because a browser blocks a window that comes later
    const tab = window.open('', '_blank')
    setBusy(true); setError('')
    try {
      const url = await vendorFile(row.id, id)
      if (tab) tab.location.href = url
      else { const a = document.createElement('a'); a.href = url; a.download = row[id]; a.click() }
      setTimeout(() => URL.revokeObjectURL(url), 60_000)
    } catch (e) { tab?.close(); setError(why(e)) }
    setBusy(false)
  }
  const saved = !!row[id] && file === undefined
  return (
    <div className="certificate">
      <span className="cert-name">{name}</span>
      {file ? <span><FileText size={16} /> {file.name} <small>Saved when you press Save</small></span> : saved ? <span><FileText size={16} /> Attached</span> : <span className="hint">{file === null ? 'Removed when you press Save' : 'Not attached'}</span>}
      <div className="actions">
        {saved && <Btn busy={busy} onClick={open}>Open</Btn>}
        <Btn onClick={e => (e.currentTarget.parentElement!.querySelector('input') as HTMLInputElement).click()}>{file || saved ? 'Change' : 'Attach'}</Btn>
        <input type="file" hidden aria-label={name} accept=".pdf,.jpg,.jpeg,.png" onChange={e => { pick(e.target.files?.[0]); e.target.value = '' }} />
        {(file || saved) && <Btn kind="quiet" onClick={() => onFile(file ? undefined : null)}>Remove</Btn>}
        {file === null && <Btn kind="quiet" onClick={() => onFile(undefined)}>Keep it</Btn>}
      </div>
      {error && <p className="note bad" role="alert">{error}</p>}
    </div>
  )
}

/** Who gets a password: everybody who is filled in, until a tick is taken away. `off` are the keys without a tick. */
export const ShareWith = ({ row, off, onOff }: { row: Values; off: string[]; onOff: (off: string[]) => void }) => {
  const list = people(row), has = (row.logins ?? '').split(',')
  return (
    <fieldset className="share-with"><legend>Who gets a password?</legend>
      {list.map(p => (
        <Check key={p.key} checked={!off.includes(p.key)} onChange={on => onOff(on ? off.filter(k => k !== p.key) : [...off, p.key])}>
          <span><b>{p.name}</b> <small>{p.who}. {p.email ? 'WhatsApp and Gmail' : `Only WhatsApp. No Gmail, so the OTP goes to the vendor${row.email && `, ${row.email}`}`}{has.includes(p.key) && '. Has a login already'}</small></span>
        </Check>
      ))}
      {!list.length && <p className="hint">Fill the name and phone first.</p>}
      <p className="hint">Each person logs in with their own mobile number and password, and gets the OTP on their own Gmail. All see the same vendor page.</p>
    </fieldset>
  )
}

/** The ticked people who are still in the form. */
export const chosen = (row: Values, off: string[]) => people(row).map(p => p.key).filter(k => !off.includes(k))

/** Asks first, because the password that somebody has now stops working. Ticked are the people who have none yet. */
export const SendPassword = ({ row, onSent, onClose }: { row: Row; onSent: (sent: Sent) => void; onClose: () => void }) => {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [off, setOff] = useState(() => { const none = withoutLogin(row).map(p => p.key); return people(row).map(p => p.key).filter(k => !none.includes(k)) })
  const to = chosen(row, off)
  const again = to.some(k => (row.logins ?? '').split(',').includes(k))
  const go = async () => {
    setBusy(true); setError('')
    try { const { mail } = await sendPassword(row.id, to); onSent({ row, mail: mail! }); onClose() } catch (e) { setError(why(e)); setBusy(false) }
  }
  return (
    <PopUp title="Send passwords" onClose={onClose}>
      <p><b>{row.name}</b> ({row.id})</p>
      <ShareWith row={row} off={off} onOff={setOff} />
      {again ? <p className="note">Somebody you ticked has a login already. That old password stops working.</p> : !to.length && <p className="note">Everybody has a login. Tick who needs a new password.</p>}
      {error && <p className="note bad" role="alert">{error}</p>}
      <div className="form-end"><Btn onClick={onClose}>Cancel</Btn><Btn kind="primary" disabled={!to.length} busy={busy} onClick={go}>Send password</Btn></div>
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
      <p className="hint">Do it before you close this box. Later you need Send password again, and that makes new passwords.</p>
      <div className="form-end"><Btn onClick={onClose}>Close</Btn></div>
    </PopUp>
  )
}
