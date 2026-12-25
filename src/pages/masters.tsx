import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import * as act from '../domain/actions'
import { skuName } from '../domain/logic'
import { checkUpload, fieldText, label, MASTERS, masterDef, type MasterDef, type UploadRow } from '../domain/masters'
import { masterSheet } from '../domain/reports'
import type { Row } from '../domain/types'
import { run, say, useData } from '../store'
import { downloadExcel, readExcel } from '../ui/excel'
import { Form, Modal, Num, Page, plural, ReportLink, Select, showNum, Status, Table, Text } from '../ui/kit'

export const MasterList = () => {
  const s = useData()
  return (
    <Page title="Masters" about="Names and rates that every step uses. M numbers are the same as in the workflow diagram.">
      {[...new Set(MASTERS.map(m => m.group))].map(g => (
        <section key={g}><h2>{g}</h2><ul className="master-list">
          {MASTERS.filter(m => m.group === g).map(m => <li key={m.key}><Link to={`/masters/${m.key}`}><small>{m.no}</small><b>{m.name}</b><span>{showNum(s.masters[m.key].length)}</span></Link></li>)}
        </ul></section>
      ))}
    </Page>
  )
}

export const MasterPage = () => {
  const { key = '' } = useParams()
  return MASTERS.some(m => m.key === key) ? <Master key={key} def={masterDef(key)} /> : <Page title="Master not found"><p className="empty"><Link to="/masters">See all masters</Link></p></Page>
}

const Master = ({ def }: { def: MasterDef }) => {
  const s = useData()
  const [search, setSearch] = useState('')
  const [editing, setEditing] = useState<Row | 'new'>()
  const [uploading, setUploading] = useState(false)
  const cols = def.fields.filter(f => f.key !== 'password')
  const rows = s.masters[def.key].filter(r => !search || `${r.id} ${cols.map(f => fieldText(s, f, r)).join(' ')}`.toLowerCase().includes(search.toLowerCase()))
  const download = () => { const x = masterSheet(s, def.key); downloadExcel(def.name, x.columns, x.rows).then(() => say('Excel file downloaded'), () => say('Excel file could not be made. Try again.', true)) }
  return (
    <Page title={`${def.no} ${def.name}`} about={def.note} action={<>
      <button onClick={download}>Download Excel</button>
      {!def.readOnly && <><button onClick={() => setUploading(true)}>Upload Excel</button><button className="primary" onClick={() => setEditing('new')}>Add new</button></>}
    </>}>
      {def.key === 'msl' && <div className="report-links"><ReportLink id="msl-check" /><ReportLink id="all-godown" /></div>}
      <div className="search"><Text label="Search" value={search} onChange={setSearch} /></div>
      <Table rows={rows} id={r => r.id} empty={search ? 'Nothing matches your search.' : 'This master is empty.'}
        cols={[...(def.key === 'vendor' ? [{ label: 'Vendor ID', cell: (r: Row) => <b>{r.id}</b> }] : []), ...cols.map(f => ({ label: f.label, num: f.kind === 'number', cell: (r: Row) => fieldText(s, f, r) }))]}
        action={def.readOnly ? undefined : r => <button onClick={() => setEditing(r)}>Edit</button>} />
      {def.key === 'article' && <>
        <h2>Item codes</h2>
        <p className="hint">One item code is one article in one colour and cup.</p>
        <Table rows={s.masters.itemCode.filter(c => !search || `${c.id} ${skuName(s, { article: c.article, colour: c.colour, cup: c.cup })}`.toLowerCase().includes(search.toLowerCase())).slice(0, 200)} id={c => c.id} empty="No item code matches." cols={[
          { label: 'Item code', cell: c => <b>{c.id}</b> }, { label: 'Article', cell: c => label(s, 'article', c.article) }, { label: 'Colour', cell: c => label(s, 'fgColour', c.colour) }, { label: 'Cup', cell: c => label(s, 'cup', c.cup) || 'No cup' },
        ]} />
      </>}
      {editing && <Edit def={def} row={editing} onClose={() => setEditing(undefined)} />}
      {uploading && <Upload def={def} onClose={() => setUploading(false)} />}
    </Page>
  )
}

const Edit = ({ def, row, onClose }: { def: MasterDef; row: Row | 'new'; onClose: () => void }) => {
  const s = useData()
  const [v, setV] = useState<Record<string, string>>(row === 'new' ? {} : row)
  return (
    <Modal title={row === 'new' ? `Add to ${def.name}` : `Edit ${def.name}`} onClose={onClose}>
      <Form submit="Save" onSubmit={() => { if (run(d => act.saveMaster(d, def.key, v), id => row === 'new' && def.key === 'vendor' ? `Saved. The vendor ID is ${id}.` : 'Saved')) onClose() }}>
        {def.fields.map(f => {
          const p = { label: f.optional ? `${f.label} (optional)` : f.label, value: v[f.key] ?? '', onChange: (x: string) => setV({ ...v, [f.key]: x }) }
          if (f.kind === 'ref') return <Select key={f.key} {...p} options={s.masters[f.to!].map(o => ({ id: o.id, name: f.to === 'bin' ? `${o.name}` : o.name }))} />
          if (f.kind === 'choice') return <Select key={f.key} {...p} options={f.choices!.map(c => ({ id: c, name: c }))} />
          if (f.kind === 'number') return <Num key={f.key} {...p} />
          return <Text key={f.key} {...p} />
        })}
      </Form>
    </Modal>
  )
}

const TONE = { New: 'good', Changed: 'wait', Same: 'plain', Wrong: 'bad' } as const

/** Choose a file, see the check report, then save. */
const Upload = ({ def, onClose }: { def: MasterDef; onClose: () => void }) => {
  const s = useData()
  const [rows, setRows] = useState<UploadRow[]>()
  const [error, setError] = useState('')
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
    <Modal title={`Upload ${def.name}`} onClose={onClose} wide>
      <p>Columns needed: {def.fields.map(f => f.optional || f.key === 'password' ? `${f.label}${f.optional ? ' (optional)' : ''}` : f.label).join(', ')}. Download Excel gives a sheet with these names.</p>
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
        <div className="form-end"><button className="primary" disabled={!save} onClick={() => { if (run(d => act.saveUpload(d, def.key, rows), k => `${plural(k, 'line')} saved`)) onClose() }}>Save {plural(save, 'line')}</button></div>
      </>}
    </Modal>
  )
}
