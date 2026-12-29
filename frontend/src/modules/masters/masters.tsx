import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { historyOfRow, saveRows } from '../../api/masters'
import { say, useData } from '../../api/store'
import { DataTable, Table } from '../../components/DataTable'
import { readExcel } from '../../components/excel'
import { shown } from '../../navigation/modules'
import { Btn, Form, FormView, Num, Page, plural, ReportLink, Select, Status, Text, useParam } from '../../components/kit'
import { checkUpload, fieldText, label, MASTERS, masterDef, rowErrors, uploadRows, type FieldDef, type MasterDef, type UploadRow } from '../../domain/masters'
import type { Row } from '../../domain/types'
import { why } from '../../login/server'

/** Year first, so that a list sorts right. */
const when = (iso: string | undefined) => (iso ? new Date(iso).toLocaleString('sv-SE', { dateStyle: 'short', timeStyle: 'short' }) : '')

export const MasterPage = () => {
  const { key = '' } = useParams()
  return MASTERS.some(m => m.key === key) ? <Master key={key} def={masterDef(key)} /> : <Page title="Master not found"><p className="empty">Choose a master from the tabs above.</p></Page>
}

const Master = ({ def }: { def: MasterDef }) => {
  const s = useData()
  const [open, setOpen] = useParam('open')
  const editing = open === 'new' ? 'new' : s.masters[def.key].find(r => r.id === open)
  const [uploading, setUploading] = useState(false)
  const cols = def.fields.filter(f => f.key !== 'password')
  const rows = s.masters[def.key]
  const plain = (f: FieldDef, r: Row) => f.kind === 'number' && r[f.key] ? Number(r[f.key]) : fieldText(s, f, r)
  return (
    <Page about={def.note ? `${def.no}. ${def.note}` : def.no} action={<>
      {!def.readOnly && <><Btn onClick={() => setUploading(true)}>Upload Excel</Btn><Btn kind="primary" onClick={() => setOpen('new')}>Add new</Btn></>}
    </>}>
      {def.key === 'msl' && shown('/reports/msl-check') && <div className="report-links"><ReportLink id="msl-check" /><ReportLink id="all-godown" /></div>}
      <DataTable name={def.name} rows={rows} id={r => r.id} empty="This master is empty." onOpen={def.readOnly ? undefined : r => setOpen(r.id)}
        cols={[...(def.key === 'vendor' || def.key === 'item' ? [{ label: def.key === 'item' ? 'Item Code' : 'Vendor ID', val: (r: Row) => r.id }] : []), ...cols.map(f => ({ label: f.label, num: f.kind === 'number', filter: f.kind === 'ref' || f.kind === 'choice', val: (r: Row) => plain(f, r) })), { label: 'Saved by', filter: true, val: (r: Row) => r.savedBy }, { label: 'Saved on', val: (r: Row) => when(r.savedOn) }]} />
      {def.key === 'article' && <>
        <h2>Item codes</h2>
        <p className="hint">One item code is one article in one colour and cup.</p>
        <DataTable name="Item codes" rows={s.masters.itemCode} id={c => c.id} empty="No item code." cols={[
          { label: 'Item code', val: c => c.id }, { label: 'Article', val: c => label(s, 'article', c.article), filter: true }, { label: 'Colour', val: c => label(s, 'fgColour', c.colour), filter: true }, { label: 'Cup', val: c => label(s, 'cup', c.cup) || 'No cup', filter: true },
        ]} />
      </>}
      {editing && <Edit key={open} def={def} row={editing} onClose={() => setOpen('')} />}
      {uploading && <Upload def={def} onClose={() => setUploading(false)} />}
    </Page>
  )
}

const Edit = ({ def, row, onClose }: { def: MasterDef; row: Row | 'new'; onClose: () => void }) => {
  const s = useData()
  const [v, setV] = useState<Record<string, string>>(row === 'new' ? Object.fromEntries(def.fields.flatMap(f => (f.start ? [[f.key, f.start]] : []))) : row)
  const [busy, setBusy] = useState(false)
  const save = async () => {
    const errors = rowErrors(def, v, s.masters[def.key])
    if (errors.length) return say(errors.join('. '), true)
    setBusy(true)
    try {
      const [made] = await saveRows(def.key, [v])
      say(row === 'new' ? `Saved in the database. The ${def.key === 'vendor' ? 'vendor ID' : def.key === 'item' ? 'Item Code' : 'code'} is ${made.id}.` : made ? 'Saved in the database' : 'Nothing was changed')
      onClose()
    } catch (e) { say(why(e), true); setBusy(false) }
  }
  return (
    <FormView title={row === 'new' ? `Add to ${def.name}` : `Edit ${def.name}`} onClose={onClose}>
      <Form submit={busy ? 'Saving…' : 'Save'} disabled={busy} onSubmit={save}>
        <div className={def.fields.length > 8 ? 'grid' : undefined}>
        {def.fields.map(f => {
          const p = { label: f.optional ? `${f.label} (optional)` : f.label, value: v[f.key] ?? '', onChange: (x: string) => setV({ ...v, [f.key]: x }) }
          if (f.kind === 'ref') return <Select key={f.key} {...p} options={s.masters[f.to!].map(o => ({ id: o.id, name: f.to === 'bin' ? `${o.name}` : o.name }))} />
          if (f.kind === 'choice') return <Select key={f.key} {...p} options={f.choices!.map(c => ({ id: c, name: c }))} />
          if (f.kind === 'number') return <Num key={f.key} {...p} />
          return <Text key={f.key} {...p} suggest={f.suggest ? [...new Set(s.masters[def.key].map(r => r[f.key]).filter(Boolean))] : undefined} hint={f.secret && row !== 'new' ? 'Leave it blank to keep the old one.' : undefined} />
        })}
        </div>
      </Form>
      {row !== 'new' && <RowHistory master={def.key} id={row.id} />}
    </FormView>
  )
}

/** Who changed what in this row, from the database. */
const RowHistory = ({ master, id }: { master: string; id: string }) => {
  const [list, setList] = useState<Awaited<ReturnType<typeof historyOfRow>>>()
  const [error, setError] = useState('')
  useEffect(() => { historyOfRow(master, id).then(setList, e => setError(why(e))) }, [master, id])
  return (
    <section className="history"><h2>History</h2>
      {error && <p className="hint">{error}</p>}
      {list && <ol>{list.map((h, i) => <li key={i}><time dateTime={h.at}>{when(h.at)}</time><span><b>{h.by}</b>: {h.text}</span></li>)}</ol>}
    </section>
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
    try { setRows(checkUpload(s, def.key, sheet)) } catch (e) { setError((e as Error).message) }
  }
  const n = (r: UploadRow['result']) => rows?.filter(x => x.result === r).length ?? 0
  const save = n('New') + n('Changed')
  return (
    <FormView title={`Upload ${def.name}`} onClose={onClose}>
      <p>Columns needed: {def.fields.map(f => f.optional || f.key === 'password' ? `${f.label}${f.optional ? ' (optional)' : ''}` : f.label).join(', ')}. The Excel button of the list gives a sheet with these names.</p>
      <div className="field"><label htmlFor="file">Excel file (.xlsx)</label><input id="file" type="file" accept=".xlsx" onChange={e => pick(e.target.files?.[0])} /></div>
      {error && <p className="note bad" role="alert">{error}</p>}
      {rows && <>
        <h3>Check before saving</h3>
        <p>{n('New')} new, {n('Changed')} changed, {n('Same')} same, {n('Wrong')} wrong. Wrong lines are not saved.</p>
        <Table rows={[...rows].sort((a, b) => Number(b.result === 'Wrong') - Number(a.result === 'Wrong')).slice(0, 200)} id={r => String(r.line)} empty="The sheet has no lines." cols={[
          { label: 'Excel row', num: true, cell: r => r.line }, { label: 'Result', cell: r => <Status tone={TONE[r.result]}>{r.result}</Status> },
          { label: 'Line', cell: r => def.fields.filter(f => f.key !== 'password').map(f => r.cells[f.key]).filter(Boolean).join(', ') }, { label: 'Problem or change', cell: r => r.message },
        ]} />
        {rows.length > 200 && <p className="hint">First 200 lines are shown.</p>}
        <div className="form-end"><Btn kind="primary" disabled={!save || busy} onClick={store}>{busy ? 'Saving…' : `Save ${plural(save, 'line')}`}</Btn></div>
      </>}
    </FormView>
  )
}
