import { Download, KeyRound, Pencil, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Navigate, useParams } from 'react-router-dom'
import { deleteRows, saveAndMail } from '../../api/masters'
import { say, useData, useMasters } from '../../api/store'
import { DataTable } from '../../components/DataTable'
import { downloadExcel } from '../../components/excel'
import { can, HOME, shown } from '../../navigation/modules'
import { base64, Btn, byField, Check, Form, FormView, Page, plural, PopUp, ReportLink, RowBtn, Status, toWrong, useParam } from '../../components/kit'
import { fieldText, masterDef, PRICES, rowProblems, toCorrect, type FieldDef, type MasterDef } from '../../domain/masters'
import { withColour } from '../../domain/po'
import type { Row } from '../../domain/types'
import { missingPages, PAGES, withoutLogin } from '../../domain/vendor'
import { why } from '../../login/server'
import { NewArticle } from './article'
import { ItemForm } from './item'
import { FieldInput } from './field-input'
import { chosen, Documents, SendPassword, Shared, ShareWith, VendorPages, type Files, type Sent } from './vendor-form'

/** Masters whose number is shown, with the name of that number. */
const CODE: Record<string, string> = { vendor: 'Vendor ID', item: 'Item Code', article: 'Item Code', cup: 'Cup Code', colour: 'Colour Code' }

/** The field whose values are buttons above the list. */
const QUICK: Record<string, string> = { vendor: 'Work', item: 'Item Type', article: 'Type' }

/** Year first, so that a list sorts right. */
const when = (iso: string | undefined) => (iso ? new Date(iso).toLocaleString('sv-SE', { dateStyle: 'short', timeStyle: 'short' }) : '')

export const MasterPage = () => {
  const { key = '' } = useParams()
  return shown(`/masters/${key}`) ? <Master key={key} def={masterDef(key)} /> : <Navigate to={HOME} replace />
}

const Master = ({ def }: { def: MasterDef }) => {
  const s = useData()
  const [open, setOpen] = useParam('open')
  const ready = useMasters()
  const editing = !ready ? undefined : open === 'new' ? 'new' : s.masters[def.key].find(r => r.id === open)
  const [making, setMaking] = useState(false)
  const [deleting, setDeleting] = useState<Row>()
  const [sending, setSending] = useState<Row>()
  const [sent, setSent] = useState<Sent>()
  const may = (right: 'add' | 'update' | 'delete') => !def.readOnly && can(`/masters/${def.key}`, right)
  const cols = def.fields.filter(f => !f.page)
  const vendor = def.key === 'vendor'
  const rows = s.masters[def.key]
  const wrong = ready && def.key === 'item' ? toCorrect(s) : []
  const plain = (f: FieldDef, r: Row) => f.kind === 'number' && r[f.key] ? Number(r[f.key]) : fieldText(s, f, r)
  /** The Excel button of the list gives the columns of the list. This one also has the other pages of a vendor. */
  const allDetails = () => { setMaking(true); downloadExcel(`${def.name} all details`, def.fields.map(f => ({ key: f.key, label: f.label })), rows.map(r => Object.fromEntries(def.fields.map(f => [f.key, fieldText(s, f, r)]))))
    .then(() => say('The file has the bank and owner details of all vendors. Keep it safe.'), () => say('Excel file could not be made. Try again.', true)).finally(() => setMaking(false)) }
  return (
    <Page about={def.note ? `${def.no}. ${def.note}` : def.no} action={<>
      {vendor && may('update') && <Btn icon={<Download size={16} />} disabled={!ready} busy={making} onClick={allDetails}>Excel with all details</Btn>}
      {may('add') && <Btn kind="primary" disabled={!ready} icon={<Plus size={18} />} onClick={() => setOpen('new')}>Add new</Btn>}
    </>}>
      {def.key === 'msl' && shown('/reports/msl-check') && <div className="report-links"><ReportLink id="msl-check" /><ReportLink id="all-godown" /></div>}
      {wrong.length > 0 && <details className="note"><summary>{plural(wrong.length, 'fabric needs', 'fabrics need')} the right GSM or Width (IN) for KG, MTR and YD</summary><ul>{wrong.map(i => <li key={i.id}>{may('update') ? <button type="button" className="link" onClick={() => setOpen(i.id)}>{withColour(i.name, fieldText(s, def.fields.find(f => f.key === 'colour')!, i))}</button> : i.name}: GSM {i.gsm || 'missing'}, Width {i.width || 'missing'}</li>)}</ul></details>}
      <DataTable tick quick={QUICK[def.key]} first={may('add') && <Btn kind="primary" icon={<Plus size={18} />} onClick={() => setOpen('new')}>Add new</Btn>} name={def.name} rows={ready ? rows : undefined} id={r => r.id} empty="This master is empty." onOpen={may('update') ? r => setOpen(r.id) : undefined}
        action={may('update') || may('delete') ? r => <>
          {may('update') && <RowBtn label="Update" icon={<Pencil size={16} />} onClick={() => setOpen(r.id)} />}
          {vendor && may('update') && <RowBtn short label="Send password" icon={<KeyRound size={16} />} onClick={() => setSending(r)} />}
          {may('delete') && <RowBtn short danger label="Delete" icon={<Trash2 size={16} />} onClick={() => setDeleting(r)} />}
        </> : undefined}
        cols={[...(CODE[def.key] ? [{ label: CODE[def.key], val: (r: Row) => r.itemCode ?? r.id }] : []), ...cols.map(f => ({ label: f.label, num: f.kind === 'number', filter: f.kind === 'ref' || f.kind === 'choice' || f.kind === 'name', val: (r: Row) => plain(f, r), ...(f.key === 'active' && { cell: (r: Row) => r.active && <Status tone={r.active === 'Active' ? 'good' : 'plain'}>{r.active}</Status> }) })), ...(vendor ? [{ label: 'Coordinator', val: (r: Row) => r.c1Name }, { label: 'Coordinator Mobile', val: (r: Row) => r.c1Phone },
          // Only those who may update get the bank and the owner from the server
          ...(may('update') ? [{ label: 'Still to fill', val: (r: Row) => missingPages(r).join(', ') }] : []), { label: 'No password yet', val: (r: Row) => withoutLogin(r).map(p => p.name).join(', ') }, { label: 'Password sent', val: (r: Row) => when(r.passwordSent) || 'Not sent' }] : []), { label: 'Saved by', filter: true, val: (r: Row) => r.savedBy }, { label: 'Saved on', val: (r: Row) => when(r.savedOn) }]} />
      {editing === 'new' && !may('add') || editing && editing !== 'new' && !may('update') ? null : def.key === 'article' && editing === 'new' ? <NewArticle def={def} onClose={() => setOpen('')} /> : editing && def.key === 'item' ? <ItemForm key={open} def={def} row={editing} onClose={() => setOpen('')} /> : editing && <Edit key={open} def={def} row={editing} onSent={setSent} onClose={() => setOpen('')} />}
      {deleting && <Delete def={def} row={deleting} onClose={() => setDeleting(undefined)} />}
      {sending && <SendPassword row={sending} onSent={setSent} onClose={() => setSending(undefined)} />}
      {sent && <Shared {...sent} onClose={() => setSent(undefined)} />}
    </Page>
  )
}

const Edit = ({ def, row, onSent, onClose }: { def: MasterDef; row: Row | 'new'; onSent: (sent: Sent) => void; onClose: () => void }) => {
  const s = useData()
  const [v, setV] = useState<Record<string, string>>(row === 'new' ? Object.fromEntries(def.fields.flatMap(f => (f.start ? [[f.key, f.start]] : []))) : row)
  const [wrong, setWrong] = useState<Record<string, string>>({})
  const change = (key: string, x: string) => { setV(old => ({ ...old, [key]: x })); setWrong(({ [key]: _, ...rest }) => rest) }
  const [busy, setBusy] = useState(false)
  const [everywhere, setEverywhere] = useState(false)
  const [page, setPage] = useState<string>(PAGES[0])
  const [off, setOff] = useState<string[]>([])
  const [files, setFiles] = useState<Files>({})
  const vendor = def.key === 'vendor'
  const article = def.key === 'article' && row !== 'new' ? row : undefined
  const alike = article ? s.masters.article.filter(r => r.id !== article.id && r.name === article.name && r.type === article.type && r.size === article.size) : []
  const save = async () => {
    const problems = rowProblems(def, v, s.masters[def.key]), [first] = problems
    if (first) {
      const at = first.page ?? PAGES[0], here = problems.filter(p => (p.page ?? PAGES[0]) === at)
      setPage(at) // the first page with a problem
      setWrong(byField(problems)); toWrong()
      return say(here.length === 1 ? first.text : `${here.length} fields are not right yet. They are marked.`, true)
    }
    setWrong({})
    const to = vendor && row === 'new' ? chosen(v, off) : undefined
    if (to && !to.length) return say('Tick who gets a password', true)
    const rows = [v, ...(everywhere ? alike.map(r => ({ ...r, ...Object.fromEntries(PRICES.map(k => [k, v[k] ?? ''])) })) : [])]
    setBusy(true)
    try {
      const { rows: done, mail } = await saveAndMail(def.key, rows, { share: to, ...Object.fromEntries(await Promise.all(Object.entries(files).map(async ([k, f]) => [k, f ? await base64(f) : f === null ? '' : undefined]))) }), [made] = done
      if (mail?.people) { onSent({ row: made, mail }); return onClose() }
      if (mail) { say(`${made.name} is saved as ${made.id}, but the password was not sent. ${mail.problem}`, true); return onClose() }
      say(done.length > 1 ? `${plural(done.length, 'line')} saved in the database` : row === 'new' ? `Saved in the database. The ${CODE[def.key] ?? 'code'} is ${made.id}.` : made ? 'Saved in the database' : 'Nothing was changed')
      onClose()
    } catch (e) { say(why(e), true); setBusy(false) }
  }
  return (
    <FormView small={def.fields.length < 4} title={row === 'new' ? `Add to ${def.name}` : `Update ${vendor ? row.name : article ? `${row.name}, size ${row.size}` : def.name}`} onClose={onClose}>
      <Form submit="Save" busy={busy} onSubmit={save}>
        {vendor ? <VendorPages fields={def.fields} v={v} onChange={change} wrong={wrong} page={page} onPage={setPage} documents={<Documents row={v} files={files} onFiles={setFiles} />} />
          : <div className={def.fields.length > 7 ? 'grid' : undefined}>{def.fields.map((f, i) => <FieldInput key={f.key} f={f} auto={!i && def.fields.length < 4} master={def.key} value={v[f.key]} error={wrong[f.key]} onChange={x => change(f.key, x)} />)}</div>}
        {vendor && (row === 'new' ? <ShareWith row={v} off={off} onOff={setOff} /> : <p className="hint">Passwords stay as they are. For a new person, save first and then press Send password in the list. A new mobile number of a coordinator or the owner ends that person&apos;s old login.</p>)}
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
      <div className="form-end"><Btn onClick={onClose}>Cancel</Btn><Btn kind="danger" busy={busy} onClick={go}>{`Delete ${article ? plural(rows.length, 'line') : ''}`}</Btn></div>
    </PopUp>
  )
}
