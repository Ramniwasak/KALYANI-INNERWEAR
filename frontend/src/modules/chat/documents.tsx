import IconButton from '@mui/material/IconButton'
import { FileSpreadsheet, FileText, Image, Plus, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { pictureOf, useChat, type Doc, type Sending } from '../../api/chat'
import { say } from '../../api/store'
import { base64, Btn, Check, Form, LoadError, PopUp, Select, Text } from '../../components/kit'
import { TextWait } from '../../components/wait'
import { api, getFile, why } from '../../login/server'
import { can } from '../../navigation/modules'
import { smaller } from './photo'

/** The same as KINDS in backend/chat/models.py. A chat file goes with its chat, all others stay. */
export const KINDS = ['Invoice', 'Purchase order', 'Delivery challan', 'Gate entry', 'GRN', 'QC report', 'Material specification', 'Quotation', 'Photo', 'Other document']
const CHAT_FILE = 'Chat file'
const BIGGEST = 10 * 1024 * 1024
const sizeOf = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`)
const IMAGES = ['jpg', 'png', 'webp']

/** What can be chosen from the computer or the phone. The server looks inside the file again. */
export const FILES = '.pdf,.xlsx,.xls,.docx,.jpg,.jpeg,.png,.webp'
export const isPhoto = (d: { type: string }) => IMAGES.includes(d.type)

const saveAs = (url: string, name: string) => { const a = document.createElement('a'); a.href = url; a.download = name; a.click() }
const Viewer = ({ d, url, onClose }: { d: Doc; url: string; onClose: () => void }) => (
  <PopUp wide title={d.name} onClose={onClose}><img className="doc-picture" src={url} alt={d.name} /><div className="form-end"><Btn kind="primary" onClick={() => saveAs(url, d.name)}>Download</Btn></div></PopUp>
)
const Checked = ({ d }: { d: Doc }) => d.status === 'Scanning' ? <small>Checking for viruses…</small> : d.status === 'Blocked' ? <small className="bad-text">A virus was found. It cannot be opened.</small> : d.scanned ? null : <small className="wait-text">Not virus checked</small>

/** One file: its name opens it. It is asked for only then. */
export const DocCard = ({ d, more }: { d: Doc; more?: string }) => {
  const [busy, setBusy] = useState(false)
  const [picture, setPicture] = useState('')
  const open = async () => {
    setBusy(true)
    try {
      if (isPhoto(d)) setPicture(await pictureOf(d.id))
      else { const url = URL.createObjectURL(await getFile(`chat/documents/file?id=${d.id}`)); saveAs(url, d.name); setTimeout(() => URL.revokeObjectURL(url), 60_000) }
    } catch (e) { say(why(e), true) }
    setBusy(false)
  }
  const Icon = isPhoto(d) ? Image : ['pdf', 'docx'].includes(d.type) ? FileText : FileSpreadsheet
  return <div className="doc">
    <Icon size={22} strokeWidth={1.5} aria-hidden="true" />
    <div>{d.status === 'Ready' ? <button className="link" disabled={busy} onClick={open}>{d.name}</button> : <span>{d.name}</span>}
      <small>{[d.kind, sizeOf(d.size), more].filter(Boolean).join(' · ')}</small><Checked d={d} /></div>
    {picture && <Viewer d={d} url={picture} onClose={() => setPicture('')} />}
  </div>
}

const BY_ITSELF = 1024 * 1024
/** A photo in a chat. It comes when it is scrolled into sight; a big one only with a press, because the link for others has a limit each month. */
export const Photo = ({ d }: { d: Doc }) => {
  const box = useRef<HTMLButtonElement>(null)
  const [url, setUrl] = useState('')
  const [asked, setAsked] = useState(d.size <= BY_ITSELF)
  const [near, setNear] = useState(false)
  const [open, setOpen] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    const watch = new IntersectionObserver(x => { if (x.some(y => y.isIntersecting)) { setNear(true); watch.disconnect() } }, { rootMargin: '300px' })
    watch.observe(box.current!)
    return () => watch.disconnect()
  }, [])
  useEffect(() => {
    if (!asked || !near || d.status !== 'Ready') return
    let here = true
    pictureOf(d.id).then(x => { if (here) { setUrl(x); setError('') } }, e => { if (here) { setAsked(false); setError(why(e)) } })
    return () => { here = false }
  }, [asked, near, d.id, d.status])
  return <>
    <button ref={box} type="button" className={url ? 'photo' : 'photo empty'} aria-label={`Photo ${d.name}`} disabled={d.status !== 'Ready'} onClick={() => (url ? setOpen(true) : setAsked(true))}>
      {url ? <img src={url} alt="" /> : <><Image size={28} strokeWidth={1.5} /><small>{d.status === 'Ready' && (error || !asked && `${sizeOf(d.size)}, press to see`)}</small></>}
    </button>
    {d.kind !== CHAT_FILE && <small>{d.kind}</small>}<Checked d={d} />
    {open && <Viewer d={d} url={url} onClose={() => setOpen(false)} />}
  </>
}

/** Shows what goes, and asks what kind of document it is. Into a chat several can go at once. */
export const SendDoc = ({ files: given, inChat, onSend, page, code, share, onDone, onClose }: { files: File[]; inChat?: boolean; /** Into a chat: it stands there at once. */ onSend?: (text: string, files: Sending[]) => void; page?: string; code?: string; /** The vendor can get it too. */ share?: string; onDone?: () => void; onClose: () => void }) => {
  const [kind, setKind] = useState(inChat ? CHAT_FILE : '')
  const [text, setText] = useState('')
  const [out, setOut] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [form] = useState(() => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`)
  const [files, setFiles] = useState(given)
  const isPicture = (f: File) => f.type.startsWith('image/')
  const file = files[0], photo = files.every(isPicture)
  const [urls, setUrls] = useState<string[]>([])
  useEffect(() => { const all = files.map(f => (isPicture(f) ? URL.createObjectURL(f) : '')); setUrls(all); return () => all.forEach(u => u && URL.revokeObjectURL(u)) }, [files])
  const go = async () => {
    if (!kind) return setError('Choose the type')
    setBusy(true); setError('')
    try {
      const all: Sending[] = []
      for (const f of files) {
        const sent = isPicture(f) && inChat && [CHAT_FILE, 'Photo'].includes(kind) ? await smaller(f) : f
        if (sent.size > BIGGEST) throw new Error(`${files.length > 1 ? f.name : 'The file'} is too big. It can have 10 MB at most.`)
        all.push({ name: sent.name, kind, data: await base64(sent), size: sent.size, type: sent.type, url: '' })
      }
      const [{ name, data }] = all
      if (onSend) onSend(text.trim(), all.map((x, i) => ({ ...x, url: isPicture(files[i]) ? URL.createObjectURL(new Blob([Uint8Array.from(atob(x.data), c => c.charCodeAt(0))], { type: x.type })) : '' })))
      else { const body = { name, kind, data }; await api('chat/documents', 'POST', { ...body, form, page, code, share: out }); say(`${file.name} is saved`) }
      onDone?.(); onClose()
    } catch (e) { setError(why(e)); setBusy(false) }
  }
  return <PopUp title={files.length > 1 ? `Send ${files.length} ${photo ? 'photos' : 'files'}` : photo ? 'Send a photo' : 'Send a document'} onClose={onClose}><Form submit={inChat ? 'Send' : 'Save'} busy={busy} onSubmit={go}>
    {error && <p className="note bad" role="alert">{error}</p>}
    {files.length > 1 ? <ul className="doc-many">{files.map((f, i) => <li key={`${f.name}${i}`}>{urls[i] ? <img src={urls[i]} alt="" /> : <FileText size={22} strokeWidth={1.5} />}<span>{f.name}<small>{sizeOf(f.size)}</small></span><IconButton size="small" aria-label={`Do not send ${f.name}`} onClick={() => setFiles(files.filter((_, n) => n !== i))}><X size={16} /></IconButton></li>)}</ul>
      : urls[0] ? <img className="doc-before" src={urls[0]} alt={file.name} /> : <p><b>{file.name}</b>, {sizeOf(file.size)}</p>}
    {inChat && <Text label="Message" value={text} onChange={setText} auto />}
    <Select label="Type" need value={kind} onChange={setKind} options={[...(inChat ? [{ id: CHAT_FILE, name: 'Chat file (deleted with the chat)' }] : []), ...KINDS.map(id => ({ id, name: id }))]} hint={inChat ? 'An invoice, quotation and so on stays at the PO, also after the chat is deleted.' : undefined} />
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
      <input ref={pick} type="file" hidden aria-label="Document to add" accept={FILES} onChange={e => { setFile(e.target.files?.[0]); e.target.value = '' }} />
      <Btn icon={<Plus size={16} />} onClick={() => pick.current?.click()}>Add document</Btn>
      {file && <SendDoc files={[file]} page={page} code={code} share={vendor} onDone={read} onClose={() => setFile(undefined)} />}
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
