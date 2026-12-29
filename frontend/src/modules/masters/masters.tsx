import { useState } from 'react'
import { Navigate, useParams } from 'react-router-dom'
import { saveRows } from '../../api/masters'
import { say, useData } from '../../api/store'
import { DataTable, Table } from '../../components/DataTable'
import { readExcel } from '../../components/excel'
import { HOME, shown } from '../../navigation/modules'
import { Btn, Check, Form, FormView, Num, Page, plural, ReportLink, Select, Status, Text, useParam } from '../../components/kit'
import { checkUpload, eachRow, fieldText, masterDef, rowErrors, sizeNumber, SIZES, uploadRows, type FieldDef, type MasterDef, type UploadRow } from '../../domain/masters'
import type { Row, State } from '../../domain/types'
import { why } from '../../login/server'

/** Masters whose number is shown, with the name of that number. */
const CODE: Record<string, string> = { vendor: 'Vendor ID', item: 'Item Code', article: 'Article Code' }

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
  const cols = def.fields.filter(f => f.key !== 'password')
  const rows = s.masters[def.key]
  const plain = (f: FieldDef, r: Row) => f.kind === 'number' && r[f.key] ? Number(r[f.key]) : fieldText(s, f, r)
  return (
    <Page about={def.note ? `${def.no}. ${def.note}` : def.no} action={<>
      {!def.readOnly && <><Btn onClick={() => setUploading(true)}>Upload Excel</Btn><Btn kind="primary" onClick={() => setOpen('new')}>Add new</Btn></>}
    </>}>
      {def.key === 'msl' && shown('/reports/msl-check') && <div className="report-links"><ReportLink id="msl-check" /><ReportLink id="all-godown" /></div>}
      <DataTable name={def.name} rows={rows} id={r => r.id} empty="This master is empty." onOpen={def.readOnly ? undefined : r => setOpen(r.id)}
        cols={[...(CODE[def.key] ? [{ label: CODE[def.key], val: (r: Row) => r.id }] : []), ...(def.key === 'article' ? [{ label: 'FG Code (M)', val: (r: Row) => r.mCode }] : []), ...cols.map(f => ({ label: f.label, num: f.kind === 'number', filter: f.kind === 'ref' || f.kind === 'choice', val: (r: Row) => plain(f, r) })), { label: 'Saved by', filter: true, val: (r: Row) => r.savedBy }, { label: 'Saved on', val: (r: Row) => when(r.savedOn) }]} />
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
    const rows = row === 'new' ? eachRow(def, v) : [v]
    for (const r of rows) {
      const errors = rowErrors(def, r, s.masters[def.key])
      if (errors.length) return say((rows.length > 1 ? `${def.fields.filter(f => f.many && r[f.key]).map(f => fieldText(s, f, r as Row)).join(', ')}: ` : '') + errors.join('. '), true)
    }
    setBusy(true)
    try {
      const done = await saveRows(def.key, rows), [made] = done
      say(done.length > 1 ? `${plural(done.length, 'line')} saved in the database` : row === 'new' ? `Saved in the database. The ${CODE[def.key] ?? 'code'} is ${made.id}${made.mCode ? `, and ${made.mCode} for finished goods` : ''}.` : made ? 'Saved in the database' : 'Nothing was changed')
      onClose()
    } catch (e) { say(why(e), true); setBusy(false) }
  }
  return (
    <FormView title={row === 'new' ? `Add to ${def.name}` : `Edit ${def.name}`} onClose={onClose}>
      <Form submit={busy ? 'Saving…' : 'Save'} disabled={busy} onSubmit={save}>
        <div className={def.fields.length > 7 ? 'grid' : undefined}>
        {def.fields.map(f => {
          const p = { label: f.optional ? `${f.label} (optional)` : f.label, value: v[f.key] ?? '', onChange: (x: string) => setV({ ...v, [f.key]: x }) }
          if (f.many && row === 'new') return <Several key={f.key} f={f} s={s} value={p.value} label={p.label} onChange={p.onChange} />
          if (f.kind === 'sizes') return <Sizes key={f.key} value={p.value} label={p.label} onChange={p.onChange} />
          if (f.kind === 'ref') return <Select key={f.key} {...p} options={s.masters[f.to!].map(o => ({ id: o.id, name: f.to === 'bin' ? `${o.name}` : o.name }))} />
          if (f.kind === 'choice') return <Select key={f.key} {...p} options={f.choices!.map(c => ({ id: c, name: c }))} />
          if (f.kind === 'number') return <Num key={f.key} {...p} />
          return <Text key={f.key} {...p} suggest={f.suggest ? [...new Set(s.masters[def.key].map(r => r[f.key]).filter(Boolean))] : undefined} hint={f.secret && row !== 'new' ? 'Leave it blank to keep the old one.' : f.hint} />
        })}
        </div>
        {row === 'new' && def.fields.some(f => f.many) && <p className="hint" aria-live="polite">{def.fields.some(f => f.many && !f.optional && !v[f.key]) ? 'Each colour and cup that you tick makes its own line.' : `This makes ${plural(eachRow(def, v).length, 'line')}, one for each colour and cup.`}</p>}
      </Form>
      {row !== 'new' && row.savedBy && <p className="hint">Last saved by {row.savedBy}, {when(row.savedOn)}</p>}
    </FormView>
  )
}

/** Boxes to tick, for a field where a new row can have several. */
const Several = ({ f, s, value, label, onChange }: { f: FieldDef; s: State; value: string; label: string; onChange: (v: string) => void }) => {
  const on = value.split(',').filter(Boolean), all = s.masters[f.to!]
  return (
    <fieldset className="several">
      <legend>{label}</legend>
      <div>{all.map(o => <Check key={o.id} checked={on.includes(o.id)} onChange={yes => onChange((yes ? [...on, o.id] : on.filter(id => id !== o.id)).join(','))}>{o.name}</Check>)}</div>
      {!all.length && <small>Nothing here yet. Add it in the {masterDef(f.to!).name} master first.</small>}
    </fieldset>
  )
}

/** Bra sizes or panty sizes to tick. After the first tick the other kind is closed, until all ticks are gone. */
const Sizes = ({ value, label, onChange }: { value: string; label: string; onChange: (v: string) => void }) => {
  const on = value.split(',').map(x => x.trim()).filter(Boolean)
  const groups = Object.entries(SIZES)
  const other = on.filter(x => !groups.some(([, all]) => all.includes(x)))  // typed in an older version: can only be unticked
  const kind = groups.find(([, all]) => on.some(x => all.includes(x)))?.[0]
  const set = (sizes: string[]) => onChange(sizes.join(', '))
  return (
    <fieldset className="several">
      <legend>{label}</legend>
      {groups.map(([name, all]) => (
        <fieldset key={name} disabled={!!kind && kind !== name} className="size-row">
          <legend>{name}</legend>
          <div>
            <Check checked={all.every(x => on.includes(x))} onChange={yes => set(yes ? all : [])}><b>All</b></Check>
            {all.map(x => <Check key={x} checked={on.includes(x)} onChange={yes => set(yes ? all.filter(y => y === x || on.includes(y)) : on.filter(y => y !== x))}>{name === 'Panty' ? `${x} (${sizeNumber(x)})` : x}</Check>)}
          </div>
        </fieldset>
      ))}
      {other.map(x => <Check key={x} checked onChange={() => set(on.filter(y => y !== x))}>{x} (not in the list)</Check>)}
    </fieldset>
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
