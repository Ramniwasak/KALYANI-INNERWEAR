import Checkbox from '@mui/material/Checkbox'
import OutlinedInput from '@mui/material/OutlinedInput'
import { Printer } from 'lucide-react'
import { useMemo, useState } from 'react'
import { DataTable, Table } from '../../components/DataTable'
import { Btn, Facts, Form, FormView, LoadError, Page, plural, showDate, Text, useParam } from '../../components/kit'
import { RecordWait } from '../../components/wait'
import { today } from '../../domain/actions'
import { qtyByUnit, showMoney } from '../../domain/po'
import { grouped, itemName, lastSaved, showQty, type RejectedRoll, type SupplierReturn, type Way } from '../../domain/store'
import { Documents } from '../chat/documents'
import { CancelBtn, CancelDoc, ItemCell, Mark, Other, Qty, Record, Trail, useFormKey, useStorePage, type Act } from './common'

const sum = (rows: SupplierReturn[]) => rows.reduce((n, r) => n + Number(r.amount), 0)
const withGst = (rows: SupplierReturn[]) => rows.reduce((n, r) => n + Number(r.amount) * (1 + Number(r.gst) / 100), 0)

export const QcRejected = () => {
  const { data, error, loading, reload, act, busy, may, older } = useStorePage<{ waiting: RejectedRoll[]; returns: SupplierReturn[] }>('rejected')
  const [open, setOpen] = useParam('open')
  const [on, setOn] = useState<string[]>([])
  const [way, setWay] = useState<Way>()
  const [cancelling, setCancelling] = useState(false)
  const groups = useMemo(() => data && grouped(data.returns), [data])
  const waiting = data?.waiting ?? [], ticked = waiting.filter(r => on.includes(r.stock)), vendor = ticked[0]?.vendor
  const current = groups?.find(g => g.id === open), first = current?.rows[0]
  return (
    <Page about="What QC rejected stays here until you decide: send it back with a debit note, or keep it at a new price.">
      <LoadError error={error} old={!!data} loading={loading} retry={reload} />
      {waiting.length > 0 && <section className="panel"><h2>{plural(waiting.length, 'rejected roll waits', 'rejected rolls wait')} for a decision</h2>
        <div className="table-wrap"><table>
          <thead><tr>{may('add') && <th><span className="sr">Tick</span></th>}<th>Roll ID</th><th>Party Name</th><th>Item</th><th className="num">Rejected</th><th className="num">PO rate</th><th>Reason</th><th>MR</th></tr></thead>
          <tbody>{waiting.map(r => <tr key={r.stock}>{may('add') && <td data-label="Tick"><Checkbox size="small" checked={on.includes(r.stock)} disabled={!!vendor && vendor !== r.vendor} onChange={e => setOn(e.target.checked ? [...on, r.stock] : on.filter(x => x !== r.stock))} slotProps={{ input: { 'aria-label': r.stock } }} /></td>}
            <td data-label="Roll ID"><b>{r.stock}</b></td><td data-label="Party Name">{r.vendor}</td><td data-label="Item"><div><ItemCell i={r} /></div></td><td className="num" data-label="Rejected"><Qty n={r.qty} unit={r.unit} /></td><td className="num" data-label="PO rate">{showMoney(r.rate)}</td><td data-label="Reason">{r.reason}</td><td data-label="MR">{r.mr}</td></tr>)}</tbody>
        </table></div>
        {may('add') && <div className="form-end"><Btn disabled={!ticked.length} onClick={() => setWay('New price')}>Keep at new price</Btn><Btn kind="primary" disabled={!ticked.length} onClick={() => setWay('Debit note')}>Debit note</Btn></div>}
      </section>}
      {(data || !error) && <DataTable tick quick="Status" name="QC rejected" rows={groups} id={g => g.id} empty={waiting.length ? 'No debit note and no new price yet.' : 'Nothing is rejected.'} onOpen={g => setOpen(g.id)} cols={[
        { label: 'No', val: g => g.id }, { label: 'Date', val: g => g.rows[0].date, date: true }, { label: 'Type', val: g => g.rows[0].way, filter: true }, { label: 'Party Name', val: g => g.rows[0].vendor, filter: true },
        { label: 'Items', val: g => [...new Set(g.rows.map(itemName))].join(', ') }, { label: 'Qty', num: true, val: g => qtyByUnit(g.rows) }, { label: 'Amount', num: true, val: g => sum(g.rows), cell: g => showMoney(String(sum(g.rows))) },
        { label: 'Status', filter: true, order: ['Needs approval', 'Approved', 'Cancelled'], val: g => g.rows[0].status, cell: g => <Mark status={g.rows[0].status} /> }, { label: 'Made by', val: g => g.rows[0].madeBy, filter: true },
      ]} />}
      {older}
      {way && ticked.length > 0 && <Decide way={way} rows={ticked} act={act} busy={!!busy} onClose={() => setWay(undefined)} onDone={id => { setWay(undefined); setOn([]); setOpen(id) }} />}
      {open && !data && !error && <FormView plain title="QC rejected" onClose={() => setOpen('')}><RecordWait /></FormView>}
      {current && first && <FormView plain title={`${first.way} ${current.id}`} mark={<Mark status={first.status} />} onClose={() => setOpen('')} action={<>
        <Btn icon={<Printer size={16} />} onClick={() => window.print()}>Print</Btn>
        {first.status === 'Needs approval' && may('admin') && <Btn kind="primary" busy={busy === 'approve'} disabled={!!busy} onClick={() => act('approve', { id: current.id, savedOn: lastSaved(current.rows) }, x => `${x} is approved. The stock is updated.`)}>Approve</Btn>}
      </>}>
        <Record side={<><Documents page="rejected" code={current.id} /><Trail id={current.id} at={lastSaved(current.rows)} />{first.status !== 'Cancelled' && (first.status === 'Approved' ? may('admin') : may('delete')) && <Other><CancelBtn onClick={() => setCancelling(true)} /></Other>}</>}>
          <div className="panel">
            <Facts facts={[['Party Name', first.vendor], ['Date', showDate(first.date)], ['Made by', first.madeBy], ['Approved by', first.approvedBy], ['Remarks', first.remarks]]} />
            {first.status === 'Needs approval' && <p className="note">{first.way === 'Debit note' ? 'The rejected goods leave the stock when an admin approves it.' : 'The quantity can be used when an admin approves the new price.'}</p>}
            <Table rows={current.rows} id={r => String(r.id)} empty="" cols={[{ label: 'Roll ID', cell: r => <b>{r.stock}</b> }, { label: 'Item', cell: r => <ItemCell i={r} /> }, { label: 'PO', cell: r => r.order }, { label: 'MR', cell: r => r.mr }, { label: 'Qty', num: true, cell: r => <Qty n={r.qty} unit={r.unit} /> },
              ...(first.way === 'New price' ? [{ label: 'PO rate', num: true, cell: (r: SupplierReturn) => showMoney(r.oldRate) }] : []), { label: first.way === 'New price' ? 'New rate' : 'Rate', num: true, cell: r => showMoney(r.rate) }, { label: 'Gst(%)', num: true, cell: r => showQty(r.gst) }, { label: 'Amount', num: true, cell: r => showMoney(r.amount) }]} />
            <p className="sum">Amount <b>₹ {showMoney(String(sum(current.rows)))}</b>, with GST <b>₹ {showMoney(String(withGst(current.rows)))}</b></p>
          </div>
        </Record>
      </FormView>}
      {current && cancelling && <CancelDoc id={current.id} savedOn={lastSaved(current.rows)} act={act} onClose={() => setCancelling(false)} text="The quantity waits for a decision again." />}
    </Page>
  )
}

const Decide = ({ way, rows, act, busy, onClose, onDone }: { way: Way; rows: RejectedRoll[]; act: Act; busy: boolean; onClose: () => void; onDone: (id: string) => void }) => {
  const form = useFormKey()
  const [date, setDate] = useState(today()), [remarks, setRemarks] = useState('')
  const [v, setV] = useState<Record<string, { qty: string; rate: string }>>(() => Object.fromEntries(rows.map(r => [r.stock, { qty: r.qty, rate: '' }])))
  const box = (r: RejectedRoll, k: 'qty' | 'rate', name: string) => <OutlinedInput size="small" fullWidth type="number" value={v[r.stock][k]} onChange={e => setV({ ...v, [r.stock]: { ...v[r.stock], [k]: e.target.value } })} slotProps={{ input: { 'aria-label': `${name}, ${r.stock}`, inputMode: 'decimal', min: 0, step: 'any' } }} />
  const save = async () => { const id = await act('save', { form, way, date, remarks, rows: rows.map(r => ({ stock: r.stock, ...v[r.stock] })) }, x => `${x} is saved. It needs approval.`); if (id) onDone(id) }
  return <FormView title={way === 'Debit note' ? `Debit note for ${rows[0].vendor}` : `New price from ${rows[0].vendor}`} onClose={onClose}><div className="po-form"><Form submit="Save" busy={busy} onSubmit={save}>
    <div className="grid"><Text label="Date" need type="date" max={today()} value={date} onChange={setDate} /><Text label="Remarks" value={remarks} onChange={setRemarks} /></div>
    <div className="po-lines"><table>
      <thead><tr><th>Roll ID</th><th>Item</th><th className="num">PO rate</th><th className="num">Qty</th>{way === 'New price' && <th className="num">New rate</th>}</tr></thead>
      <tbody>{rows.map(r => <tr key={r.stock}><td><b>{r.stock}</b></td><td className="po-article" data-label="Item"><ItemCell i={r} /></td><td className="num" data-label="PO rate">{showMoney(r.rate)}</td><td data-label={`Qty (${r.unit})`}>{box(r, 'qty', 'Qty')}</td>{way === 'New price' && <td data-label="New rate">{box(r, 'rate', 'New rate')}</td>}</tr>)}</tbody>
    </table></div>
  </Form></div></FormView>
}
