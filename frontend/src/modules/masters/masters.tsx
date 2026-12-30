import { KeyRound, MessageCircle, Pencil, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Navigate, useParams } from 'react-router-dom'
import { deleteRows, saveAndMail, saveRows, sendPassword, type Mail } from '../../api/masters'
import { say, useData } from '../../api/store'
import { DataTable, Table } from '../../components/DataTable'
import { readExcel } from '../../components/excel'
import { can, HOME, shown } from '../../navigation/modules'
import { Btn, Check, Form, FormView, Num, Page, plural, PopUp, ReportLink, Select, Status, Text, useParam } from '../../components/kit'
import { checkUpload, fieldText, masterDef, PRICES, rowErrors, uploadRows, type FieldDef, type MasterDef, type UploadRow } from '../../domain/masters'
import type { Row } from '../../domain/types'
import { why } from '../../login/server'
import { NewArticle } from './article'

/** Masters whose number is shown, with the name of that number. */
const CODE: Record<string, string> = { vendor: 'Vendor ID', item: 'Item Code', article: 'Item Code', cup: 'Cup Code', colour: 'Colour Code' }

const HINTS: Record<string, string> = { mobile: '10 digits. It is the user name for the vendor login.', mail: 'The password and the OTP go to this address.' }

/** Year first, so that a list sorts right. */
const when = (iso: string | undefined) => (iso ? new Date(iso).toLocaleString('sv-SE', { dateStyle: 'short', timeStyle: 'short' }) : '')

export const MasterPage = () => {
  const { key = '' } = useParams()
  return shown(`/masters/${key}`) ? <Master key={key} def={masterDef(key)} /> : <Navigate to={HOME} replace />
}

const Master = ({ def }: { def: MasterDef }) => {
  const s = useData()
  const [open, setOpen] = useParam('open')
  const editing = open === 'new' ? 'new' : s.masters[def.key].find(r => r.id === open)
  const [uploading, setUploading] = useState(false)
  const [deleting, setDeleting] = useState<Row>()
  const [sending, setSending] = useState<Row>()
  const [sent, setSent] = useState<Sent>()
  const may = (right: 'add' | 'update' | 'delete') => !def.readOnly && can(`/masters/${def.key}`, right)
  const cols = def.fields
  const vendor = def.key === 'vendor'
  const rows = s.masters[def.key]
  const plain = (f: FieldDef, r: Row) => f.kind === 'number' && r[f.key] ? Number(r[f.key]) : fieldText(s, f, r)
  return (
    <Page about={def.note ? `${def.no}. ${def.note}` : def.no} action={<>
      {(may('add') || may('update')) && <Btn onClick={() => setUploading(true)}>Upload Excel</Btn>}
      {may('add') && <Btn kind="primary" onClick={() => setOpen('new')}>Add new</Btn>}
    </>}>
      {def.key === 'msl' && shown('/reports/msl-check') && <div className="report-links"><ReportLink id="msl-check" /><ReportLink id="all-godown" /></div>}
      <DataTable name={def.name} rows={rows} id={r => r.id} empty="This master is empty." onOpen={may('update') ? r => setOpen(r.id) : undefined}
        action={may('update') || may('delete') ? r => <>
          {may('update') && <Btn icon={<Pencil size={16} />} onClick={() => setOpen(r.id)}>Update</Btn>}
          {vendor && may('update') && <Btn icon={<KeyRound size={16} />} onClick={() => setSending(r)}>Send password</Btn>}
          {may('delete') && <Btn kind="danger" icon={<Trash2 size={16} />} onClick={() => setDeleting(r)}>Delete</Btn>}
        </> : undefined}
        cols={[...(CODE[def.key] ? [{ label: CODE[def.key], val: (r: Row) => r.itemCode ?? r.id }] : []), ...cols.map(f => ({ label: f.label, num: f.kind === 'number', filter: f.kind === 'ref' || f.kind === 'choice', val: (r: Row) => plain(f, r) })), ...(vendor ? [{ label: 'Password sent', val: (r: Row) => when(r.passwordSent) || 'Not sent' }] : []), { label: 'Saved by', filter: true, val: (r: Row) => r.savedBy }, { label: 'Saved on', val: (r: Row) => when(r.savedOn) }]} />
      {editing === 'new' && !may('add') || editing && editing !== 'new' && !may('update') ? null : def.key === 'article' && editing === 'new' ? <NewArticle def={def} onClose={() => setOpen('')} /> : editing && <Edit key={open} def={def} row={editing} onSent={setSent} onClose={() => setOpen('')} />}
      {deleting && <Delete def={def} row={deleting} onClose={() => setDeleting(undefined)} />}
      {sending && <SendPassword row={sending} onSent={setSent} onClose={() => setSending(undefined)} />}
      {sent && <OnWhatsApp {...sent} onClose={() => setSent(undefined)} />}
      {uploading && <Upload def={def} onClose={() => setUploading(false)} />}
    </Page>
  )
}

const Edit = ({ def, row, onSent, onClose }: { def: MasterDef; row: Row | 'new'; onSent: (sent: Sent) => void; onClose: () => void }) => {
  const s = useData()
  const [v, setV] = useState<Record<string, string>>(row === 'new' ? Object.fromEntries(def.fields.flatMap(f => (f.start ? [[f.key, f.start]] : []))) : row)
  const [busy, setBusy] = useState(false)
  const [everywhere, setEverywhere] = useState(false)
  const article = def.key === 'article' && row !== 'new' ? row : undefined
  const alike = article ? s.masters.article.filter(r => r.id !== article.id && r.name === article.name && r.type === article.type && r.size === article.size) : []
  const save = async () => {
    const errors = rowErrors(def, v, s.masters[def.key])
    if (errors.length) return say(errors.join('. '), true)
    const rows = [v, ...(everywhere ? alike.map(r => ({ ...r, ...Object.fromEntries(PRICES.map(k => [k, v[k] ?? ''])) })) : [])]
    setBusy(true)
    try {
      const { rows: done, mail } = await saveAndMail(def.key, rows), [made] = done
      if (mail?.whatsapp) { onSent({ row: made, mail }); return onClose() }
      if (mail) { say(mail.sent ? `${made.name} is saved as ${made.id}. The password was sent to ${mail.sent}.` : `${made.name} is saved as ${made.id}, but the password was not sent. ${mail.problem}`, !mail.sent); return onClose() }
      say(done.length > 1 ? `${plural(done.length, 'line')} saved in the database` : row === 'new' ? `Saved in the database. The ${CODE[def.key] ?? 'code'} is ${made.id}.` : made ? 'Saved in the database' : 'Nothing was changed')
      onClose()
    } catch (e) { say(why(e), true); setBusy(false) }
  }
  return (
    <FormView title={row === 'new' ? `Add to ${def.name}` : `Edit ${def.name}`} onClose={onClose}>
      <Form submit={busy ? 'Saving…' : 'Save'} disabled={busy} onSubmit={save}>
        <div className={def.fields.length > 7 ? 'grid' : undefined}>
        {def.fields.map(f => {
          const p = { label: f.optional ? `${f.label} (optional)` : f.label, value: v[f.key] ?? '', onChange: (x: string) => setV({ ...v, [f.key]: x }) }
          if (f.kind === 'ref') return <Select key={f.key} {...p} options={s.masters[f.to!].map(o => ({ id: o.id, name: f.to === 'bin' ? `${o.name}` : o.name }))} />
          if (f.kind === 'choice') return <Select key={f.key} {...p} options={f.choices!.map(c => ({ id: c, name: c }))} />
          if (f.kind === 'number') return <Num key={f.key} {...p} />
          return <Text key={f.key} {...p} suggest={f.suggest ? [...new Set(s.masters[def.key].map(r => r[f.key]).filter(Boolean))] : undefined} hint={HINTS[f.check ?? '']} />
        })}
        </div>
        {def.key === 'vendor' && <p className="hint">{row === 'new' ? 'When you save, the software makes a strong password and sends it to this Gmail. Then you can send it on WhatsApp too.' : 'The password stays as it is. For a new one, press Send password in the list.'}</p>}
        {article && <p className="hint">Barcode, Size, MRP, WSP and Box MRP are only for this size. Article Name, Type, Brand, Article Category and HSN Code change on the whole article. All other details change on every size of {article.itemCode}.</p>}
        {!!alike.length && <Check checked={everywhere} onChange={setEverywhere}>Use these prices for size {article!.size} in all colours and cups of {article!.name}</Check>}
      </Form>
      {row !== 'new' && row.savedBy && <p className="hint">Last saved by {row.savedBy}, {when(row.savedOn)}</p>}
    </FormView>
  )
}

/** Asks before it deletes. An article can go size by size, or with all its lines. */
const Delete = ({ def, row, onClose }: { def: MasterDef; row: Row; onClose: () => void }) => {
  const s = useData()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [part, setPart] = useState('size')
  const article = def.key === 'article'
  const all = s.masters[def.key]
  const parts = article ? [
    { id: 'size', name: `Only size ${row.size} of ${row.itemCode}`, rows: [row] },
    { id: 'item', name: `All sizes of ${row.itemCode}`, rows: all.filter(r => r.itemCode === row.itemCode) },
    { id: 'article', name: `The whole article ${row.name} (${row.type})`, rows: all.filter(r => r.name === row.name && r.type === row.type) },
  ] : [{ id: 'size', name: row.name, rows: [row] }]
  const { rows } = parts.find(p => p.id === part)!
  const go = async () => {
    setBusy(true); setError('')
    try { await deleteRows(def.key, rows); say(article ? `${plural(rows.length, 'line')} deleted` : `${row.name} is deleted`); onClose() } catch (e) { setError(why(e)); setBusy(false) }
  }
  return (
    <PopUp title={`Delete from ${def.name}?`} onClose={onClose}>
      {article ? <fieldset className="choices"><legend>What should be deleted?</legend>
        {parts.map(p => <label key={p.id}><input type="radio" name="part" checked={part === p.id} onChange={() => { setPart(p.id); setError('') }} />{p.name}, {plural(p.rows.length, 'line')}</label>)}
      </fieldset> : <p><b>{row.name}</b>{CODE[def.key] && ` (${row.id})`}</p>}
      <p>It is removed from the database and cannot be brought back.</p>
      {article && <p className="hint">Are its barcode labels printed already? Then use Update and make it Deactive. A deleted number can be given to another article later.</p>}
      {error && <p className="note bad" role="alert">{error}</p>}
      <div className="form-end"><Btn onClick={onClose}>Cancel</Btn><Btn kind="danger" disabled={busy} onClick={go}>{busy ? 'Deleting…' : `Delete ${article ? plural(rows.length, 'line') : ''}`}</Btn></div>
    </PopUp>
  )
}

/** Asks first, because the password that the vendor has now stops working. */
const SendPassword = ({ row, onSent, onClose }: { row: Row; onSent: (sent: Sent) => void; onClose: () => void }) => {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const go = async () => {
    setBusy(true); setError('')
    try { const { mail } = await sendPassword(row.id); if (mail?.whatsapp) onSent({ row, mail }); else say(`A new password was sent to ${mail?.sent}`); onClose() } catch (e) { setError(why(e)); setBusy(false) }
  }
  return (
    <PopUp title="Send a new password?" onClose={onClose}>
      <p><b>{row.name}</b> ({row.id}){row.email && <> gets a mail at <b>{row.email}</b></>}</p>
      <p>The software makes a new strong password. {row.passwordSent && 'The old password stops working.'}</p>
      {error && <p className="note bad" role="alert">{error}</p>}
      <div className="form-end"><Btn onClick={onClose}>Cancel</Btn><Btn kind="primary" disabled={busy} onClick={go}>{busy ? 'Sending…' : 'Send password'}</Btn></div>
    </PopUp>
  )
}

interface Sent { row: Row; mail: Mail }

/** The mail is gone. The same message for WhatsApp is ready in this pop-up only, because the server keeps no password. */
const OnWhatsApp = ({ row, mail, onClose }: Sent & { onClose: () => void }) => {
  const { to, text } = mail.whatsapp!
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); say('Message copied') } catch { say('Could not copy. Press Open WhatsApp.', true) }
  }
  return (
    <PopUp title="Send it on WhatsApp too" onClose={onClose}>
      <p><b>{row.name}</b> ({row.id})</p>
      <p className="note good" role="status">The password was sent to {mail.sent}</p>
      <p>Open WhatsApp opens the chat with +91 {to.slice(2)}. The message with the user name and password is already written. Press send there.</p>
      <p className="hint">Do it before you close this box. Later you need Send password again, and that makes a new password.</p>
      <div className="form-end">
        <Btn onClick={onClose}>Close</Btn>
        <Btn onClick={copy}>Copy message</Btn>
        <Btn kind="primary" icon={<MessageCircle size={16} />} onClick={() => window.open(`https://wa.me/${to}?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer')}>Open WhatsApp</Btn>
      </div>
    </PopUp>
  )
}

const TONE = { New: 'good', Changed: 'wait', Same: 'plain', Wrong: 'bad' } as const

/** Choose a file, see the check report, then save. */
const Upload = ({ def, onClose }: { def: MasterDef; onClose: () => void }) => {
  const s = useData()
  const [rows, setRows] = useState<UploadRow[]>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const store = async () => {
    setBusy(true); setError('')
    try { const done = await saveRows(def.key, uploadRows(s, def.key, rows!)); say(`${plural(done.length, 'line')} saved in the database`); onClose() } catch (e) { setError(why(e)); setBusy(false) }
  }
  const pick = async (file: File | undefined) => {
    setRows(undefined); setError('')
    if (!file) return
    let sheet: unknown[][]
    try { sheet = await readExcel(file) } catch { return setError('This file could not be read. Save it as .xlsx and try again.') }
    const may = (right: 'add' | 'update') => can(`/masters/${def.key}`, right)
    try {
      setRows(checkUpload(s, def.key, sheet).map(r => (r.result === 'New' && !may('add') ? { ...r, result: 'Wrong', message: 'You do not have the right to add' }
        : r.result === 'Changed' && !may('update') ? { ...r, result: 'Wrong', message: 'You do not have the right to update' } : r)))
    } catch (e) { setError((e as Error).message) }
  }
  const n = (r: UploadRow['result']) => rows?.filter(x => x.result === r).length ?? 0
  const save = n('New') + n('Changed')
  return (
    <FormView title={`Upload ${def.name}`} onClose={onClose}>
      <p>Columns needed: {def.fields.map(f => f.optional ? `${f.label} (optional)` : f.label).join(', ')}.{def.key === 'vendor' && ' New vendors from Excel get their password when you press Send password in the list.'} The Excel button of the list gives a sheet with these names.</p>
      <div className="field"><label htmlFor="file">Excel file (.xlsx)</label><input id="file" type="file" accept=".xlsx" onChange={e => pick(e.target.files?.[0])} /></div>
      {error && <p className="note bad" role="alert">{error}</p>}
      {rows && <>
        <h3>Check before saving</h3>
        <p>{n('New')} new, {n('Changed')} changed, {n('Same')} same, {n('Wrong')} wrong. Wrong lines are not saved.</p>
        <Table rows={[...rows].sort((a, b) => Number(b.result === 'Wrong') - Number(a.result === 'Wrong')).slice(0, 200)} id={r => String(r.line)} empty="The sheet has no lines." cols={[
          { label: 'Excel row', num: true, cell: r => r.line }, { label: 'Result', cell: r => <Status tone={TONE[r.result]}>{r.result}</Status> },
          { label: 'Line', cell: r => def.fields.map(f => r.cells[f.key]).filter(Boolean).join(', ') }, { label: 'Problem or change', cell: r => r.message },
        ]} />
        {rows.length > 200 && <p className="hint">First 200 lines are shown.</p>}
        <div className="form-end"><Btn kind="primary" disabled={!save || busy} onClick={store}>{busy ? 'Saving…' : `Save ${plural(save, 'line')}`}</Btn></div>
      </>}
    </FormView>
  )
}
