import OutlinedInput from '@mui/material/OutlinedInput'
import { Plus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { DataTable, Table } from '../../components/DataTable'
import { Btn, Check, Facts, Form, FormView, LoadError, Page, Select, showDate, Text, useParam } from '../../components/kit'
import { RecordWait } from '../../components/wait'
import { today } from '../../domain/actions'
import { qtyByUnit } from '../../domain/po'
import { grouped, itemName, lastSaved, type Issue, type IssueLine, type ProductionReturn } from '../../domain/store'
import { inUnit, kindOf, type Kind } from '../../domain/units'
import { Documents } from '../chat/documents'
import { CancelBtn, CancelDoc, ItemCell, Mark, Other, Qty, Record, Trail, useFormKey, useStorePage, type Act } from './common'
import { Also, UnitPick } from './units'

export const ProductionReturns = () => {
  const { data, error, loading, reload, act, busy, may, older } = useStorePage<{ issues: Issue[]; returns: ProductionReturn[] }>('return')
  const [open, setOpen] = useParam('open')
  const [cancelling, setCancelling] = useState(false)
  const groups = useMemo(() => data && grouped(data.returns), [data])
  const current = groups?.find(g => g.id === open), first = current?.rows[0]
  const fresh = <Btn kind="primary" icon={<Plus size={18} />} disabled={!data} onClick={() => setOpen('new')}>New return</Btn>
  return (
    <Page about="Material that production or a vendor gives back. It goes into the same roll again, at once or after a QC check." action={may('add') && fresh}>
      <LoadError error={error} old={!!data} loading={loading} retry={reload} />
      {(data || !error) && <DataTable tick quick="Status" name="Production return" rows={groups} id={g => g.id} empty="Nothing came back yet." first={may('add') && fresh} onOpen={g => setOpen(g.id)} cols={[
        { label: 'Return No', val: g => g.id }, { label: 'Date', val: g => g.rows[0].date, date: true }, { label: 'From', val: g => g.rows[0].from, filter: true }, { label: 'Issue No', val: g => g.rows[0].issue }, { label: 'Items', val: g => [...new Set(g.rows.map(itemName))].join(', ') },
        { label: 'Qty', num: true, val: g => qtyByUnit(g.rows) }, { label: 'Reason', val: g => g.rows[0].reason }, { label: 'Status', filter: true, order: ['QC pending', 'Completed', 'Cancelled'], val: g => g.rows[0].status, cell: g => <Mark status={g.rows[0].status} /> }, { label: 'Made by', val: g => g.rows[0].madeBy, filter: true },
      ]} />}
      {older}
      {open === 'new' && data && may('add') && <ReturnForm issues={data.issues} act={act} busy={!!busy} onClose={() => setOpen('')} onDone={setOpen} />}
      {open && !data && !error && <FormView plain title="Production return" onClose={() => setOpen('')}><RecordWait /></FormView>}
      {current && first && <FormView plain title={current.id} mark={<Mark status={first.status} />} onClose={() => setOpen('')}>
        <Record side={<><Documents page="return" code={current.id} /><Trail id={current.id} at={lastSaved(current.rows)} />{first.status !== 'Cancelled' && may('delete') && <Other><CancelBtn onClick={() => setCancelling(true)} /></Other>}</>}><div className="panel">
          <Facts facts={[['From', first.from], ['Issue No', first.issue], ['Date', showDate(first.date)], ['Reason', first.reason], ['QC check', first.check ? 'Yes' : 'No'], ['Made by', first.madeBy]]} />
          <Table rows={current.rows} id={r => String(r.id)} empty="" cols={[{ label: 'Roll ID', cell: r => <b>{r.stock}</b> }, { label: 'Item', cell: r => <ItemCell i={r} /> }, { label: 'Qty', num: true, cell: r => <Qty n={r.qty} unit={r.unit} /> }]} />
        </div></Record>
      </FormView>}
      {current && cancelling && <CancelDoc id={current.id} savedOn={lastSaved(current.rows)} act={act} onClose={() => setCancelling(false)} text="The quantity goes out of the stock again and is with production." />}
    </Page>
  )
}

const ReturnForm = ({ issues, act, busy, onClose, onDone }: { issues: Issue[]; act: Act; busy: boolean; onClose: () => void; onDone: (id: string) => void }) => {
  const form = useFormKey()
  const [issue, setIssue] = useState(''), [date, setDate] = useState(today()), [reason, setReason] = useState(''), [check, setCheck] = useState(false)
  const [qty, setQty] = useState<Record<number, string>>({})
  const [units, setUnits] = useState<Record<number, Kind>>({})
  const unitOf = (l: IssueLine) => units[l.id] ?? kindOf(l, l.unit)
  /** What is still there, in the unit that is chosen. */
  const leftOf = (l: IssueLine) => (unitOf(l) === kindOf(l, l.unit) ? l.left : inUnit(l, l.stockLeft, l.kind, unitOf(l)))
  const from = issues.find(i => i.id === issue)
  const save = async () => { const id = await act('save', { form, issue, date, reason, check, lines: from?.lines.map(l => ({ id: l.id, qty: qty[l.id] ?? '', unit: unitOf(l) })) ?? [] }, x => `${x} is saved. The stock is updated.`); if (id) onDone(id) }
  return <FormView title="New Production return" onClose={onClose}><div className="po-form"><Form submit="Save" busy={busy} disabled={!from} onSubmit={save}>
    <div className="grid">
      <Select label="Material issue" need value={issue} onChange={x => { setIssue(x); setQty({}); setUnits({}) }} options={issues.map(i => ({ id: i.id, name: `${i.id} · ${i.vendor || i.to}${i.article && ` · ${i.article}`}` }))} hint={issues.length ? undefined : 'Production has no material. Rolls for cutting must be scanned there first.'} />
      <Text label="Date" need type="date" max={today()} value={date} onChange={setDate} /><Text label="Reason" need value={reason} onChange={setReason} suggest={['Left over', 'Wrong material', 'Damaged']} />
    </div>
    {from && <><div className="po-lines"><table>
      <thead><tr><th>Roll ID</th><th>Item</th><th className="num">With production</th><th className="num">Comes back</th><th>Unit</th></tr></thead>
      <tbody>{from.lines.map(l => <tr key={l.id}><td><b>{l.stock}</b></td><td className="po-article" data-label="Item"><ItemCell i={l} /></td><td className="num" data-label="With production">{unitOf(l) === kindOf(l, l.unit) ? <Qty n={l.left} unit={l.unit} /> : <Qty n={leftOf(l)} unit={unitOf(l)} />}</td>
        <td data-label="Comes back"><OutlinedInput size="small" fullWidth type="number" value={qty[l.id] ?? ''} error={Number(qty[l.id]) > Number(leftOf(l))} onChange={e => setQty({ ...qty, [l.id]: e.target.value })} slotProps={{ input: { 'aria-label': `Comes back, ${l.stock}`, inputMode: 'decimal', min: 0, step: 'any' } }} /><Also i={l} qty={qty[l.id] ?? ''} unit={unitOf(l)} /></td>
        {l.kind && inUnit(l, '1', 'KG', 'MTR') ? <td data-label="Unit"><UnitPick i={l} value={unitOf(l)} onChange={u => setUnits({ ...units, [l.id]: u })} label={`Unit, ${l.stock}`} /></td> : <td className="po-unit">{l.unit}</td>}</tr>)}</tbody>
    </table></div>
    <Check checked={check} onChange={setCheck}>QC must check it before it can be used again</Check></>}
  </Form></div></FormView>
}
