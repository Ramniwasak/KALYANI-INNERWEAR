import { FileSpreadsheet, FileText, Image, Plus } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { sendFile, useChat, type ChatKind, type Doc } from '../../api/chat'
import { say } from '../../api/store'
import { base64, Btn, Check, Form, LoadError, PopUp, Select, Text } from '../../components/kit'
import { TextWait } from '../../components/wait'
import { api, getFile, why } from '../../login/server'
import { can } from '../../navigation/modules'

/** The same as KINDS in backend/chat/models.py. A chat file goes with its chat, all others stay. */
export const KINDS = ['Invoice', 'Purchase order', 'Delivery challan', 'Gate entry', 'GRN', 'QC report', 'Material specification', 'Quotation', 'Photo', 'Other document']
const CHAT_FILE = 'Chat file'
const BIGGEST = 10 * 1024 * 1024
const sizeOf = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`)
const IMAGES = ['jpg', 'png', 'webp']

/** One file: its name opens it. It is asked for only then. */
export const DocCard = ({ d, more }: { d: Doc; more?: string }) => {
  const [busy, setBusy] = useState(false)
  const [picture, setPicture] = useState('')
  useEffect(() => () => { if (picture) URL.revokeObjectURL(picture) }, [picture])
  const open = async () => {
    setBusy(true)
    try {
      const url = URL.createObjectURL(await getFile(`chat/documents/file?id=${d.id}`))
      if (IMAGES.includes(d.type)) setPicture(url)
      else save(url)
    } catch (e) { say(why(e), true) }
    setBusy(false)
  }
  const save = (url: string) => { const a = document.createElement('a'); a.href = url; a.download = d.name; a.click(); setTimeout(() => { if (url !== picture) URL.revokeObjectURL(url) }, 60_000) }
  const Icon = IMAGES.includes(d.type) ? Image : d.type === 'pdf' ? FileText : FileSpreadsheet
  return <div className="doc">
    <Icon size={22} strokeWidth={1.5} aria-hidden="true" />
    <div>{d.status === 'Ready' ? <button className="link" disabled={busy} onClick={open}>{d.name}</button> : <span>{d.name}</span>}
      <small>{[d.kind, sizeOf(d.size), more].filter(Boolean).join(' · ')}</small>
      {d.status === 'Scanning' ? <small>Checking for viruses…</small> : d.status === 'Blocked' ? <small className="bad-text">A virus was found. It cannot be opened.</small> : !d.scanned && <small className="wait-text">Not virus checked</small>}</div>
    {picture && <PopUp wide title={d.name} onClose={() => setPicture('')}><img className="doc-picture" src={picture} alt={d.name} /><div className="form-end"><Btn kind="primary" onClick={() => save(picture)}>Download</Btn></div></PopUp>}
  </div>
}

/** Asks what kind of document it is before it goes. */
export const SendDoc = ({ file, inChat, page, code, share, onDone, onClose }: { file: File; inChat?: ChatKind; page?: string; code?: string; /** The vendor can get it too. */ share?: string; onDone?: () => void; onClose: () => void }) => {
  const [kind, setKind] = useState(inChat ? CHAT_FILE : '')
  const [text, setText] = useState('')
  const [out, setOut] = useState(false)
  const [error, setError] = useState(file.size > BIGGEST ? 'The file is too big. It can have 10 MB at most.' : '')
  const [busy, setBusy] = useState(false)
  const [form] = useState(() => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`)
  const go = async () => {
    if (!kind) return setError('Choose the type')
    if (file.size > BIGGEST) return
    setBusy(true); setError('')
    try {
      const body = { name: file.name, kind, data: await base64(file), text, form }
      if (inChat) await sendFile(body)
      else { await api('chat/documents', 'POST', { ...body, page, code, share: out }); say(`${file.name} is saved`) }
      onDone?.(); onClose()
    } catch (e) { setError(why(e)); setBusy(false) }
  }
  return <PopUp title="Send a document" onClose={onClose}><Form submit={inChat ? 'Send' : 'Save'} busy={busy} disabled={file.size > BIGGEST} onSubmit={go}>
    {error && <p className="note bad" role="alert">{error}</p>}
    <p><b>{file.name}</b>, {sizeOf(file.size)}</p>
    <Select label="Type" need value={kind} onChange={setKind} options={[...(inChat ? [{ id: CHAT_FILE, name: inChat === 'Private' ? 'Chat file' : 'Chat file (deleted with the chat)' }] : []), ...KINDS.map(id => ({ id, name: id }))]} hint={inChat && inChat !== 'Private' ? 'An invoice, quotation and so on stays at the PO, also after the chat is deleted.' : undefined} />
    {inChat && <Text label="Message" value={text} onChange={setText} />}
    {share && <Check checked={out} onChange={setOut}>{share} may see it too</Check>}
  </Form></PopUp>
}

interface Listed extends Doc { by: string; on: string; shared: string; links?: { page: string; code: string }[] }

/** The documents of a PO, a gate entry, an MR and so on. Closed at first, and read from the server only when it is opened. */
export const Documents = ({ page, code, vendor }: { page: string; code: string; /** Name of the vendor, when the office may share with it. */ vendor?: string }) => {
  const { line, me, files } = useChat()
  const [open, setOpen] = useState(false)
  const [list, setList] = useState<Listed[]>()
  const [error, setError] = useState('')
  const [file, setFile] = useState<File>()
  const [change, setChange] = useState<Listed>()
  const pick = useRef<HTMLInputElement>(null)
  const office = me.startsWith('u:'), news = page === 'po' ? files[code] : 0
  const read = useCallback(() => api<{ documents: Listed[] }>(`chat/documents?page=${page}&code=${encodeURIComponent(code)}`).then(x => { setList(x.documents); setError('') }, e => setError(why(e))), [page, code])
  useEffect(() => { if (open) read() }, [open, read, news])
  // A file that is being checked for viruses is ready after some seconds
  const checking = !!list?.some(d => d.status === 'Scanning')
  useEffect(() => { if (!checking) return; const t = setTimeout(read, 5000); return () => clearTimeout(t) }, [checking, list, read])
  if (line === 'off') return null
  return <section className="panel documents" aria-label="Documents">
    <h2><button aria-expanded={open} onClick={() => setOpen(!open)}>Documents{list && ` (${list.length})`}<small>{open ? 'Hide' : 'Show'}</small></button></h2>
    {open && <>
      <LoadError error={error} old={!!list} loading={false} retry={read} />
      {!list && !error && <TextWait lines={2} />}
      {list && !list.length && <p className="hint">No document yet.</p>}
      {!!list?.length && <ul>{list.map(d => <li key={d.id}><DocCard d={d} more={`${d.by}, ${new Date(d.on).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`} />
        {office && page === 'po' && <div className="doc-more"><small>{d.shared ? `${d.shared} sees it` : 'Office only'}{d.links?.filter(l => l.page !== 'po').map(l => `, ${l.code}`)}</small>{(can('/po', 'update') || can('/po', 'add') || can('/po', 'admin')) && <button className="link" onClick={() => setChange(d)}>Change</button>}</div>}</li>)}</ul>}
      <input ref={pick} type="file" hidden aria-label="Document to add" accept=".pdf,.xlsx,.xls,.jpg,.jpeg,.png,.webp" onChange={e => { setFile(e.target.files?.[0]); e.target.value = '' }} />
      <Btn icon={<Plus size={16} />} onClick={() => pick.current?.click()}>Add document</Btn>
      {file && <SendDoc file={file} page={page} code={code} share={vendor} onDone={read} onClose={() => setFile(undefined)} />}
      {change && <ChangeDoc d={change} onDone={read} onClose={() => setChange(undefined)} />}
    </>}
  </section>
}

const ChangeDoc = ({ d, onDone, onClose }: { d: Listed; onDone: () => void; onClose: () => void }) => {
  const [kind, setKind] = useState(KINDS.includes(d.kind) ? d.kind : '')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const go = async (step: 'type' | 'remove', done: string) => {
    setBusy(true)
    try { await api(`chat/documents/${step}`, 'POST', { id: d.id, kind, reason }); say(done); onDone(); onClose() } catch (e) { say(why(e), true); setBusy(false) }
  }
  return <PopUp title={d.name} onClose={onClose}>
    <Form submit="Save type" busy={busy} disabled={!kind || kind === d.kind} onSubmit={() => go('type', 'Saved')}>
      {d.kind === CHAT_FILE && <p>This is a chat file, so it is deleted with the chat. Give it a type to keep it.</p>}
      <Select label="Type" value={kind} onChange={setKind} options={KINDS.map(id => ({ id, name: id }))} />
    </Form>
    {can('/po', 'admin') && <form className="doc-remove" noValidate onSubmit={e => { e.preventDefault(); go('remove', 'The document is taken away') }}>
      <Text label="Was it wrong? Reason" value={reason} onChange={setReason} /><div className="form-end"><Btn type="submit" kind="danger" disabled={!reason.trim() || busy}>Take away</Btn></div>
    </form>}
  </PopUp>
}
