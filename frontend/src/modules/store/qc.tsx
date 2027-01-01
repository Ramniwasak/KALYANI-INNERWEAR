import Checkbox from '@mui/material/Checkbox'
import OutlinedInput from '@mui/material/OutlinedInput'
import { CheckCheck } from 'lucide-react'
import { useMemo, useState } from 'react'
import { say } from '../../api/store'
import { DataTable, Table } from '../../components/DataTable'
import { Btn, Facts, Form, FormView, LoadError, Page, plural, useParam } from '../../components/kit'
import { RecordWait } from '../../components/wait'
import { qtyByUnit } from '../../domain/po'
import { add, clean, fillCheck, grouped, isTyped, itemName, lastSaved, qcStatus, showQty, type Check, type TypedCheck } from '../../domain/store'
import { Documents } from '../chat/documents'
import { ItemCell, Mark, Qty, Record, Trail, useStorePage, WithReason, type Act } from './common'

const key = (c: Check) => `${c.id} ${c.savedOn}`
const given = (rows: Check[]) => rows.map(c => ({ id: c.id, savedOn: c.savedOn }))
const Round = ({ c }: { c: Check }) => (c.round > 1 ? <small>Check {c.round}, after a hold</small> : null)

export const QcCheck = () => {
  const { data, error, loading, reload, act, busy, may, older } = useStorePage<{ checks: Check[] }>('qc')
  const [open, setOpen] = useParam('open')
  const groups = useMemo(() => data && grouped(data.checks), [data])
  const current = groups?.find(g => g.id === open)
  const of = (s: Check['status']) => [...(current?.rows ?? [])].filter(c => c.status === s).sort((a, b) => a.id - b.id)
  const pending = of('Pending'), submitted = of('Submitted'), done = [...of('Approved'), ...of('Reversed')]
  return (
    <Page about="Every MR comes here by itself. Check the rolls and submit. After the approval the accepted quantity can be given to production.">
      <LoadError error={error} old={!!data} loading={loading} retry={reload} />
      {(data || !error) && <DataTable quick="Status" tick name="QC check" rows={groups} id={g => g.id} empty="Nothing to check. A confirmed MR comes here by itself." onOpen={g => setOpen(g.id)} cols={[
        { label: 'QC No', val: g => g.id }, { label: 'From', val: g => g.rows[0].source }, { label: 'Party Name', val: g => g.rows[0].vendor, filter: true },
        { label: 'Items', val: g => [...new Set(g.rows.map(itemName))].join(', ') }, { label: 'Item Type', filter: true, val: g => [...new Set(g.rows.map(r => r.itemType))].filter(Boolean).join(', ') }, { label: 'Rolls', num: true, val: g => new Set(g.rows.map(r => r.stock)).size }, { label: 'Qty', num: true, val: g => qtyByUnit(g.rows.filter(r => r.status !== 'Reversed')) },
        { label: 'Status', filter: true, order: ['Pending', 'Submitted', 'Approved', 'Reversed'], val: g => qcStatus(g.rows), cell: g => <Mark status={qcStatus(g.rows)} /> },
        { label: 'Checked by', val: g => [...new Set(g.rows.map(r => r.checkedBy))].filter(Boolean).join(', ') }, { label: 'Approved by', val: g => [...new Set(g.rows.map(r => r.approvedBy))].filter(Boolean).join(', ') },
      ]} />}
      {older}
      {open && !data && !error && <FormView plain title="QC check" onClose={() => setOpen('')}><RecordWait /></FormView>}
      {current && <FormView plain title={current.id} mark={<Mark status={qcStatus(current.rows)} />} onClose={() => setOpen('')}>
        <Record side={<><Documents page="qc" code={current.id} /><Trail id={current.id} at={lastSaved(current.rows)} /></>}>
          <div className="panel"><Facts facts={[['Party Name', current.rows[0].vendor], ['PO', current.rows[0].order], ['From', current.rows[0].source], ['Checked by', [...new Set(current.rows.map(r => r.checkedBy))].filter(Boolean).join(', ')], ['Approved by', [...new Set(current.rows.map(r => r.approvedBy))].filter(Boolean).join(', ')]]} /></div>
          {pending.length > 0 && (may('update') ? <ToCheck key={pending.map(key).join()} rows={pending} act={act} busy={busy} /> : <div className="panel"><h2>To check</h2><Rows rows={pending} /></div>)}
          {submitted.length > 0 && <ToApprove key={submitted.map(key).join()} rows={submitted} act={act} busy={busy} admin={may('admin')} />}
          {done.length > 0 && <Done rows={done} act={act} admin={may('admin')} />}
        </Record>
      </FormView>}
    </Page>
  )
}

const Rows = ({ rows }: { rows: Check[] }) => <Table rows={rows} id={c => String(c.id)} empty="" cols={[
  { label: 'Roll ID', cell: c => <><b>{c.stock}</b><Round c={c} /></> }, { label: 'Item', cell: c => <ItemCell i={c} /> }, { label: 'To check', num: true, cell: c => <Qty n={c.qty} unit={c.unit} /> }]} />

/** Type what is wrong; the rest is accepted by itself. Rolls that are left blank stay for later. */
const ToCheck = ({ rows, act, busy }: { rows: Check[]; act: Act; busy: string }) => {
  const [typed, setTyped] = useState<Record<number, TypedCheck>>(() => Object.fromEntries(rows.map(c => [c.id, { accepted: Number(c.accepted) || c.checkedBy && Number(c.rejected) + Number(c.hold) ? c.accepted : '', rejected: Number(c.rejected) ? c.rejected : '', hold: Number(c.hold) ? c.hold : '', reason: c.reason }])))
  const [submit, setSubmit] = useState(false)
  const change = (c: Check, patch: Partial<TypedCheck>) => setTyped({ ...typed, [c.id]: fillCheck(c.qty, typed[c.id], patch) })
  const ready = rows.filter(c => isTyped(typed[c.id]))
  const save = (now: boolean) => {
    if (!ready.length) return say('Type the accepted, rejected or hold quantity first', true)
    setSubmit(now)
    act('check', { submit: now, rows: ready.map(c => ({ id: c.id, savedOn: c.savedOn, ...typed[c.id] })) }, () => (now ? `${plural(ready.length, 'roll')} sent for approval` : 'Saved. Submit it when the check is done.'))
  }
  const box = (c: Check, k: 'accepted' | 'rejected' | 'hold', name: string) => <OutlinedInput size="small" fullWidth type="number" value={typed[c.id][k]} onChange={e => change(c, { [k]: e.target.value })} slotProps={{ input: { 'aria-label': `${name}, ${c.stock}`, inputMode: 'decimal', min: 0, step: 'any' } }} />
  return (
    <div className="panel po-form"><div className="head-line"><h2>To check</h2><Btn icon={<CheckCheck size={16} />} onClick={() => setTyped(Object.fromEntries(rows.map(c => [c.id, isTyped(typed[c.id]) ? typed[c.id] : { ...typed[c.id], accepted: c.qty }])))}>All others are good</Btn></div>
      <Form submit={`Submit${ready.length ? ` (${ready.length})` : ''}`} busy={busy === 'check' && submit} disabled={!!busy} more={<Btn busy={busy === 'check' && !submit} disabled={!!busy} onClick={() => save(false)}>Save for later</Btn>} onSubmit={() => save(true)}>
        <div className="po-lines"><table>
          <thead><tr><th>Roll ID</th><th>Item</th><th className="num">To check</th><th className="num">Accepted</th><th className="num">Rejected</th><th className="num">On hold</th><th>Reason</th></tr></thead>
          <tbody>{rows.map(c => {
            const t = typed[c.id], left = clean(Number(c.qty) - add([t.accepted, t.rejected, t.hold]))
            return <tr key={c.id}><td><b>{c.stock}</b><Round c={c} />{c.vendorRoll && <small>{c.vendorRoll}</small>}</td><td data-label="Item" className="po-article"><ItemCell i={c} /></td><td data-label="To check" className="num"><Qty n={c.qty} unit={c.unit} />{isTyped(t) && left !== 0 && <small className="bad-text">{showQty(Math.abs(left))} {left > 0 ? 'left' : 'too much'}</small>}</td>
              <td data-label="Accepted">{box(c, 'accepted', 'Accepted')}</td><td data-label="Rejected">{box(c, 'rejected', 'Rejected')}</td><td data-label="On hold">{box(c, 'hold', 'On hold')}</td>
              <td data-label="Reason" className="po-article"><OutlinedInput size="small" fullWidth value={t.reason} onChange={e => change(c, { reason: e.target.value })} error={!t.reason && !!(Number(t.rejected) || Number(t.hold))} slotProps={{ input: { 'aria-label': `Reason, ${c.stock}` } }} /></td></tr>
          })}</tbody>
        </table></div>
        <p className="hint">Type only what is rejected or on hold, the rest is accepted by itself. A reject or hold needs a reason.</p>
      </Form>
    </div>
  )
}

const Result = ({ rows, tick, off }: { rows: Check[]; tick?: (c: Check) => void; off?: Set<number> }) => <div className="table-wrap"><table>
  <thead><tr>{tick && <th><span className="sr">Tick</span></th>}<th>Roll ID</th><th>Item</th><th className="num">Checked</th><th className="num">Accepted</th><th className="num">Rejected</th><th className="num">On hold</th><th>Reason</th>{!tick && <th>Status</th>}</tr></thead>
  <tbody>{rows.map(c => <tr key={c.id}>{tick && <td data-label="Tick"><Checkbox size="small" checked={!off!.has(c.id)} onChange={() => tick(c)} slotProps={{ input: { 'aria-label': c.stock } }} /></td>}
    <td data-label="Roll ID"><div><b>{c.stock}</b><Round c={c} /></div></td><td data-label="Item"><div><ItemCell i={c} /></div></td><td className="num" data-label="Checked"><Qty n={c.qty} unit={c.unit} /></td>
    <td className="num" data-label="Accepted">{showQty(c.accepted)}</td><td className="num" data-label="Rejected">{showQty(c.rejected)}</td><td className="num" data-label="On hold">{showQty(c.hold)}</td><td data-label="Reason">{c.reason}</td>
    {!tick && <td data-label="Status"><Mark status={c.status} /></td>}</tr>)}</tbody>
</table></div>

const ToApprove = ({ rows, act, busy, admin }: { rows: Check[]; act: Act; busy: string; admin: boolean }) => {
  const [off, setOff] = useState<Set<number>>(new Set())
  const [back, setBack] = useState(false)
  const ticked = rows.filter(c => !off.has(c.id))
  const tick = (c: Check) => setOff(old => { const next = new Set(old); if (!next.delete(c.id)) next.add(c.id); return next })
  return <div className="panel"><h2>Waits for approval</h2><Result rows={rows} tick={admin ? tick : undefined} off={off} />
    {admin ? <div className="form-end"><Btn disabled={!!busy || !ticked.length} onClick={() => setBack(true)}>Send back</Btn><Btn kind="primary" busy={busy === 'approve'} disabled={!!busy || !ticked.length} onClick={() => act('approve', { rows: given(ticked) }, () => `${plural(ticked.length, 'roll')} approved. The stock is updated.`)}>Approve ({ticked.length})</Btn></div>
      : <p className="hint">An admin of this page has to approve it.</p>}
    {back && <WithReason title="Send back to check?" yes="Send back" text={`${plural(ticked.length, 'roll')} will be checked again.`} onClose={() => setBack(false)} onYes={reason => act('back', { reason, rows: given(ticked) }, () => 'Sent back to check')} />}
  </div>
}

const Done = ({ rows, act, admin }: { rows: Check[]; act: Act; admin: boolean }) => {
  const [undo, setUndo] = useState(false)
  const approved = rows.filter(c => c.status === 'Approved')
  return <div className="panel"><div className="head-line"><h2>Done</h2>{admin && approved.length > 0 && <Btn onClick={() => setUndo(true)}>Undo approval</Btn>}</div><Result rows={rows} />
    {undo && <WithReason title="Undo the approval?" yes="Undo approval" text={`The stock of ${plural(approved.length, 'roll')} goes back to QC pending, and the check is done again. It is not possible when some of it was given out.`} onClose={() => setUndo(false)} onYes={reason => act('undo', { reason, rows: given(approved) }, () => 'The approval is undone')} />}
  </div>
}
