import Button from '@mui/material/Button'
import OutlinedInput from '@mui/material/OutlinedInput'
import { Pencil, Plus } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { DataTable, Table } from '../../components/DataTable'
import { Btn, Facts, Form, FormView, LoadError, Page, Section, Select, showDate, Steps, Text, useParam } from '../../components/kit'
import { RecordWait } from '../../components/wait'
import { today } from '../../domain/actions'
import { qtyByUnit } from '../../domain/po'
import { itemName, showQty, type Gate, type OpenPo } from '../../domain/store'
import { can } from '../../navigation/modules'
import { Documents } from '../chat/documents'
import { CancelBtn, CancelDoc, ItemCell, Mark, Other, Qty, Record, Trail, useFormKey, useStorePage, type Act } from './common'

const MakeMr = ({ id }: { id: string }) => (can('/store/mr', 'add') ? <Button component={Link} variant="contained" to={`/store/mr?open=new:${encodeURIComponent(id)}`}>Make MR</Button> : null)

export const GateEntry = () => {
  const { data, error, loading, reload, act, busy, may, older } = useStorePage<{ entries: Gate[]; orders: OpenPo[] | null }>('gate')
  const [open, setOpen] = useParam('open')
  const [cancelling, setCancelling] = useState(false)
  const entries = data?.entries ?? [], current = entries.find(e => e.id === open), editing = entries.find(e => `edit:${e.id}` === open)
  const free = (e: Gate) => e.status === 'At gate' && !e.mr
  const fresh = <Btn kind="primary" icon={<Plus size={18} />} disabled={!data} onClick={() => setOpen('new')}>New Gate entry</Btn>
  return (
    <Page about="Write down each delivery when it comes. Choose the PO, and the vendor and items come by themselves." action={may('add') && fresh}>
      <LoadError error={error} old={!!data} loading={loading} retry={reload} />
      {(data || !error) && <DataTable tick quick="Status" name="Gate entry" rows={data?.entries} id={e => e.id} empty="No gate entry yet." first={may('add') && fresh} onOpen={e => setOpen(e.id)} cols={[
        { label: 'Gate Entry No', val: e => e.id }, { label: 'Date', val: e => e.date, date: true }, { label: 'Party Name', val: e => e.vendor, filter: true }, { label: 'PO', val: e => e.order }, { label: 'Vendor Challan No', val: e => e.challanNo },
        { label: 'Items', val: e => e.lines.map(itemName).join(', ') }, { label: 'Challan Qty', num: true, val: e => qtyByUnit(e.lines) },
        { label: 'Status', filter: true, order: ['At gate', 'Received', 'Completed', 'Cancelled'], val: e => e.status, cell: e => <Mark status={e.status} /> },
        { label: 'MR', val: e => e.mr, cell: e => e.mr || (free(e) ? <MakeMr id={e.id} /> : null) }, { label: 'Made by', val: e => e.madeBy, filter: true },
      ]} />}
      {older}
      {open && !data && !error && <FormView plain title="Gate entry" onClose={() => setOpen('')}><RecordWait /></FormView>}
      {data?.orders && (open === 'new' && may('add') || editing && free(editing) && may('update')) && <GateForm key={open} entry={editing} orders={data.orders} act={act} busy={!!busy} onClose={() => setOpen('')} onDone={setOpen} />}
      {current && <FormView plain title={current.id} mark={<Mark status={current.status} />} onClose={() => setOpen('')} action={<>
        {free(current) && may('update') && <Btn icon={<Pencil size={16} />} onClick={() => setOpen(`edit:${current.id}`)}>Update</Btn>}
        {free(current) && <MakeMr id={current.id} />}
      </>}>
        <Record side={<>
          <section className="panel"><h2>Progress</h2><Steps steps={current.status === 'Cancelled' ? [{ name: 'Cancelled', state: 'bad' }] : [
            { name: 'At gate', state: 'done', more: `by ${current.madeBy}` }, { name: 'Received (MR)', state: current.status === 'At gate' ? 'next' : 'done', more: current.mr }, { name: 'QC completed', state: current.status === 'Completed' ? 'done' : current.status === 'Received' ? 'next' : 'later' }]} /></section>
          <Documents page="gate" code={current.id} />
          <Trail id={current.id} at={current.savedOn} />
          {free(current) && may('delete') && <Other><CancelBtn onClick={() => setCancelling(true)} /></Other>}
        </>}>
          <div className="panel">
            <Facts facts={[['Party Name', current.vendor], ['PO', current.order], ['Gate date', showDate(current.date)], ['Vendor Challan No', current.challanNo], ['Challan date', showDate(current.challanDate)], ['Vehicle No', current.vehicleNo], ['Packages', current.packages], ['Remarks', current.remarks]]} />
            <Table rows={current.lines} id={l => String(l.line)} empty="No item" cols={[{ label: 'Item', cell: l => <ItemCell i={l} /> }, { label: 'Challan Qty', num: true, cell: l => <Qty n={l.qty} unit={l.unit} /> }]} />
          </div>
        </Record>
      </FormView>}
      {current && cancelling && <CancelDoc id={current.id} savedOn={current.savedOn} act={act} onClose={() => setCancelling(false)} text="It stays in the list as Cancelled. The PO can get a new gate entry." />}
    </Page>
  )
}

const GateForm = ({ entry, orders, act, busy, onClose, onDone }: { entry?: Gate; orders: OpenPo[]; act: Act; busy: boolean; onClose: () => void; onDone: (id: string) => void }) => {
  const form = useFormKey()
  const [order, setOrder] = useState(entry?.order ?? '')
  const [v, setV] = useState({ date: entry?.date ?? today(), challanNo: entry?.challanNo ?? '', challanDate: entry?.challanDate ?? '', vehicleNo: entry?.vehicleNo ?? '', packages: entry?.packages ?? '', remarks: entry?.remarks ?? '' })
  const [qty, setQty] = useState<Record<number, string>>(() => Object.fromEntries((entry?.lines ?? []).map(l => [l.line, l.qty])))
  const po = orders.find(o => o.id === order)
  const p = (key: keyof typeof v) => ({ value: v[key], onChange: (x: string) => setV(old => ({ ...old, [key]: x })) })
  const pick = (id: string) => {
    setOrder(id)
    // What the vendor marked as dispatched is the quantity on the challan
    setQty(Object.fromEntries((orders.find(o => o.id === id)?.lines ?? []).filter(l => Number(l.onTheWay)).map(l => [l.line, l.onTheWay])))
  }
  // A PO whose material came in full is not in the list any more, but its gate entry can still be corrected
  const lines = po?.lines ?? entry?.lines.map(l => ({ ...l, ordered: '', pending: '' })) ?? []
  const save = async () => {
    const id = await act('save', { ...v, form, order, id: entry?.id, savedOn: entry?.savedOn, lines: lines.map(l => ({ line: l.line, qty: qty[l.line] ?? '' })) }, x => `${x} is saved`)
    if (id) onDone(id)
  }
  return (
    <FormView title={entry ? `Update ${entry.id}` : 'New Gate entry'} onClose={onClose}>
      <div className="po-form"><Form submit="Save" busy={busy} disabled={!order} onSubmit={save}>
        <Section title="Delivery"><div className="grid">
          {entry ? <Text label="PO" value={entry.order} onChange={() => {}} /> : <Select label="PO" need value={order} onChange={pick} options={orders.map(o => ({ id: o.id, name: `${o.id} · ${o.vendor}` }))} hint={orders.length ? undefined : 'No approved PO waits for material.'} />}
          <Text label="Gate date" need type="date" max={today()} {...p('date')} /><Text label="Vendor Challan No" need {...p('challanNo')} /><Text label="Challan date" type="date" {...p('challanDate')} />
          <Text label="Vehicle No" {...p('vehicleNo')} /><Text label="Packages" hint="Rolls, bags or boxes" {...p('packages')} /><Text label="Remarks" {...p('remarks')} />
        </div></Section>
        {lines.length > 0 && <Section title={`Items from ${po?.vendor ?? entry?.vendor}`}>
          <div className="po-lines"><table>
            <thead><tr><th>No</th><th className="po-item">Item</th><th className="num">Ordered</th><th className="num">Pending</th><th className="num">Challan Qty</th><th>Unit</th></tr></thead>
            <tbody>{lines.map((l, n) => <tr key={l.line}><td>{n + 1}</td><td className="po-item" data-label="Item"><ItemCell i={l} /></td><td className="num" data-label="Ordered">{l.ordered && showQty(l.ordered)}</td><td className="num" data-label="Pending">{l.pending && showQty(l.pending)}</td>
              <td data-label={`Challan Qty (${l.unit})`}><OutlinedInput size="small" fullWidth type="number" value={qty[l.line] ?? ''} onChange={e => setQty({ ...qty, [l.line]: e.target.value })} slotProps={{ input: { 'aria-label': `Challan Qty, ${itemName(l)}`, inputMode: 'decimal', min: 0, step: 'any' } }} /></td><td className="po-unit">{l.unit}</td></tr>)}</tbody>
          </table></div>
          <p className="hint">Leave an item blank when it did not come.</p>
        </Section>}
      </Form></div>
    </FormView>
  )
}
