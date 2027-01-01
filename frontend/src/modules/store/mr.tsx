import IconButton from '@mui/material/IconButton'
import OutlinedInput from '@mui/material/OutlinedInput'
import NativeSelect from '@mui/material/NativeSelect'
import { Barcode, Pencil, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { say } from '../../api/store'
import { DataTable, Table } from '../../components/DataTable'
import { Btn, Facts, Form, FormView, Labels, LoadError, Page, plural, Section, showDate, Steps, Text, useParam } from '../../components/kit'
import { RecordWait } from '../../components/wait'
import { today } from '../../domain/actions'
import { qtyByUnit } from '../../domain/po'
import { add, clean, itemName, showQty, type Gate, type Receipt, type TypedRoll } from '../../domain/store'
import { Documents } from '../chat/documents'
import { CancelBtn, CancelDoc, ItemCell, Mark, Other, Qty, Record, Trail, useFormKey, useStorePage, type Act } from './common'

interface Data { receipts: Receipt[]; entries: Gate[]; pending: Record<string, string>; bins: { id: string; name: string }[] }

export const MaterialReceipt = () => {
  const { data, error, loading, reload, act, busy, may, older } = useStorePage<Data>('mr')
  const [open, setOpen] = useParam('open')
  const [cancelling, setCancelling] = useState(false)
  const [labels, setLabels] = useState(false)
  const receipts = data?.receipts ?? [], current = receipts.find(r => r.id === open), editing = receipts.find(r => `edit:${r.id}` === open)
  const entry = data?.entries.find(e => `new:${e.id}` === open)
  return (
    <Page about="Count what really came. Every roll or lot gets its own number and barcode. After Confirm it waits for QC by itself.">
      <LoadError error={error} old={!!data} loading={loading} retry={reload} />
      {!!data?.entries.length && may('add') && <section className="panel"><h2>{plural(data.entries.length, 'delivery waits', 'deliveries wait')} at the gate</h2>
        <Table rows={data.entries} id={e => e.id} empty="" cols={[{ label: 'Gate Entry No', cell: e => <b>{e.id}</b> }, { label: 'Date', cell: e => showDate(e.date) }, { label: 'Party Name', cell: e => e.vendor }, { label: 'PO', cell: e => e.order }, { label: 'Challan Qty', num: true, cell: e => qtyByUnit(e.lines) }, { label: '', cell: e => <Btn kind="primary" onClick={() => setOpen(`new:${e.id}`)}>Make MR</Btn> }]} />
      </section>}
      {(data || !error) && <DataTable tick quick="Status" name="Material receipt" rows={data?.receipts} id={r => r.id} empty="No MR yet. First make a Gate entry." onOpen={r => setOpen(r.id)} cols={[
        { label: 'MR No', val: r => r.id }, { label: 'Date', val: r => r.date, date: true }, { label: 'Party Name', val: r => r.vendor, filter: true }, { label: 'PO', val: r => r.order }, { label: 'Gate Entry No', val: r => r.entry }, { label: 'Vendor Challan No', val: r => r.challanNo },
        { label: 'Items', val: r => r.lines.map(itemName).join(', ') }, { label: 'Received Qty', num: true, val: r => (r.status === 'Draft' ? '' : qtyByUnit(r.rolls)) }, { label: 'Rolls', num: true, val: r => r.rolls.length || null },
        { label: 'Status', filter: true, order: ['Draft', 'QC pending', 'Partly checked', 'Completed', 'Cancelled'], val: r => r.status, cell: r => <Mark status={r.status} /> }, { label: 'Made by', val: r => r.madeBy, filter: true },
      ]} />}
      {older}
      {open && !data && !error && <FormView plain title="Material receipt" onClose={() => setOpen('')}><RecordWait /></FormView>}
      {data && (entry && may('add') || editing?.status === 'Draft' && may('update')) && <MrForm key={open} from={entry ?? editing!} receipt={editing} data={data} act={act} busy={busy} onClose={() => setOpen('')} onDone={setOpen} />}
      {current && <FormView plain title={current.id} mark={<Mark status={current.status} />} onClose={() => setOpen('')} action={<>
        {current.status === 'Draft' && may('update') && <Btn kind="primary" icon={<Pencil size={16} />} onClick={() => setOpen(`edit:${current.id}`)}>Go on counting</Btn>}
        {current.rolls.length > 0 && current.status !== 'Cancelled' && <Btn icon={<Barcode size={16} />} onClick={() => setLabels(true)}>Print barcodes</Btn>}
      </>}>
        <Record side={<>
          <section className="panel"><h2>Progress</h2><Steps steps={current.status === 'Cancelled' ? [{ name: 'Cancelled', state: 'bad' }] : [
            { name: 'Counted', state: current.status === 'Draft' ? 'next' : 'done', more: `by ${current.madeBy}` }, { name: 'QC', state: current.status === 'Completed' ? 'done' : current.status === 'Draft' ? 'later' : 'next', more: current.status === 'Partly checked' && 'a part is checked' }, { name: 'Completed', state: current.status === 'Completed' ? 'done' : 'later' }]} /></section>
          <Documents page="mr" code={current.id} />
          <Trail id={current.id} at={current.savedOn} />
          {current.status !== 'Cancelled' && may('delete') && <Other><CancelBtn onClick={() => setCancelling(true)} /></Other>}
        </>}>
          <div className="panel">
            <Facts facts={[['Party Name', current.vendor], ['PO', current.order], ['Gate Entry No', current.entry], ['MR date', showDate(current.date)], ['Vendor Challan No', current.challanNo], ['Remarks', current.remarks]]} />
            {current.status === 'Draft' ? <p className="note">This is a draft. Nothing is in the stock yet.</p> : <>
              <Table rows={current.lines} id={l => String(l.line)} empty="" cols={[{ label: 'Item', cell: l => <ItemCell i={l} /> }, { label: 'Challan Qty', num: true, cell: l => <Qty n={l.qty} unit={l.unit} /> }, { label: 'Received Qty', num: true, cell: l => <Qty n={add(current.rolls.filter(r => r.line === l.line).map(r => r.qty))} unit={l.unit} /> }]} />
              <h2>Rolls and lots</h2>
              <Table rows={current.rolls} id={r => r.id} empty="" cols={[{ label: 'Roll ID', cell: r => <b>{r.id}</b> }, { label: 'Item', cell: r => itemName(r) }, { label: 'Vendor Roll No', cell: r => r.vendorRoll }, { label: 'Qty', num: true, cell: r => <Qty n={r.qty} unit={r.unit} /> }, { label: 'Place', cell: r => [r.binName, r.warehouse].filter(Boolean).join(', ') }]} />
            </>}
          </div>
        </Record>
      </FormView>}
      {current && labels && <Labels onClose={() => setLabels(false)} labels={current.rolls.map(r => ({ code: r.id, lines: [itemName(r), `${showQty(r.qty)} ${r.unit}`] }))} />}
      {current && cancelling && <CancelDoc id={current.id} savedOn={current.savedOn} act={act} onClose={() => setCancelling(false)} text="Its rolls go out of the stock, and the PO waits for this quantity again. The delivery can then be counted again." />}
    </Page>
  )
}

interface Counted extends TypedRoll { key: number }
const roll = (line: number, more: Partial<TypedRoll> = {}): Counted => ({ key: Math.random(), line, qty: '', vendorRoll: '', bin: '', ...more })

const MrForm = ({ from, receipt, data, act, busy, onClose, onDone }: { from: Gate | Receipt; receipt?: Receipt; data: Data; act: Act; busy: string; onClose: () => void; onDone: (id: string) => void }) => {
  const form = useFormKey()
  const [date, setDate] = useState(receipt?.date ?? today())
  const [remarks, setRemarks] = useState(receipt?.remarks ?? '')
  const [confirm, setConfirm] = useState(false)
  // A new MR starts with the quantity of the challan as one lot
  const [rolls, setRolls] = useState<Counted[]>(() => from.lines.flatMap(l => { const old = receipt?.draft.filter(r => r.line === l.line) ?? []; return old.length ? old.map(r => roll(l.line, r)) : [roll(l.line, receipt ? {} : { qty: l.qty })] }))
  const change = (key: number, patch: Partial<TypedRoll>) => setRolls(rs => rs.map(r => (r.key === key ? { ...r, ...patch } : r)))
  const more = (line: number) => setRolls(rs => { const last = rs.findLastIndex(r => r.line === line), next = [...rs]; next.splice(last + 1, 0, roll(line, { bin: rs[last]?.bin ?? '' })); return next })
  const save = async (now: boolean) => {
    setConfirm(now)
    const id = await act('save', { form, confirm: now, entry: receipt ? undefined : from.id, id: receipt?.id, savedOn: receipt?.savedOn, date, remarks, rolls: rolls.map(({ key: _, ...r }) => r) }, x => (now ? `${x} is confirmed` : `${x} is kept as a draft`))
    if (id) onDone(id)
  }
  return (
    <FormView title={receipt ? `Count ${receipt.id}` : `New MR for ${from.id}`} onClose={onClose}>
      <div className="po-form" onKeyDown={e => {
        // Enter in a quantity goes to the next roll, and never saves a receipt that is half counted
        if (e.key !== 'Enter' || !(e.target instanceof HTMLInputElement)) return
        e.preventDefault()
        const all = [...e.currentTarget.querySelectorAll<HTMLInputElement>('input[data-roll-qty]')]
        all[all.indexOf(e.target) + 1]?.focus()
      }}>
        <Form submit="Confirm receipt" busy={busy === 'save' && confirm} disabled={!!busy} more={<Btn busy={busy === 'save' && !confirm} disabled={!!busy} onClick={() => save(false)}>Save draft</Btn>} onSubmit={() => (rolls.some(r => Number(r.qty)) ? save(true) : say('Type the quantity that you received', true))}>
          <Facts facts={[['Party Name', from.vendor], ['PO', from.order], ['Vendor Challan No', from.challanNo]]} />
          <div className="grid"><Text label="MR date" need type="date" max={today()} value={date} onChange={setDate} /><Text label="Remarks" value={remarks} onChange={setRemarks} /></div>
          {from.lines.map(l => {
            const mine = rolls.filter(r => r.line === l.line), total = add(mine.map(r => r.qty)), diff = clean(total - Number(l.qty)), pending = data.pending[`${from.order} ${l.line}`]
            return <Section key={l.line} title={itemName(l)}>
              <p className="hint">Challan {showQty(l.qty)} {l.unit}{pending !== undefined && `, PO pending ${showQty(Math.max(0, Number(pending)))} ${l.unit}`}. Type each roll on its own line. Loose material is one line.</p>
              <div className="po-lines roll-lines"><table>
                <thead><tr><th>No</th><th className="num">Qty ({l.unit})</th><th>Vendor Roll No</th><th>Bin</th><th><span className="sr">Remove</span></th></tr></thead>
                <tbody>{mine.map((r, n) => <tr key={r.key}><td>{n + 1}</td>
                  <td data-label={`Qty (${l.unit})`}><OutlinedInput size="small" fullWidth type="number" value={r.qty} onChange={e => change(r.key, { qty: e.target.value })} slotProps={{ input: { 'aria-label': `Qty, roll ${n + 1}`, 'data-roll-qty': '', inputMode: 'decimal', min: 0, step: 'any' } as object }} /></td>
                  <td data-label="Vendor Roll No"><OutlinedInput size="small" fullWidth value={r.vendorRoll} onChange={e => change(r.key, { vendorRoll: e.target.value })} slotProps={{ input: { 'aria-label': `Vendor Roll No, roll ${n + 1}` } }} /></td>
                  <td data-label="Bin"><NativeSelect fullWidth input={<OutlinedInput size="small" />} value={r.bin} inputProps={{ 'aria-label': `Bin, roll ${n + 1}` }} onChange={e => change(r.key, { bin: e.target.value })}><option value="">No bin</option>{data.bins.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</NativeSelect></td>
                  <td className="po-remove">{mine.length > 1 && <IconButton aria-label={`Remove roll ${n + 1}`} onClick={() => setRolls(rs => rs.filter(x => x.key !== r.key))}><Trash2 size={16} /></IconButton>}</td></tr>)}</tbody>
              </table></div>
              <div className="roll-end"><Btn icon={<Plus size={16} />} onClick={() => more(l.line)}>Add roll</Btn><p>Received <b>{showQty(total)} {l.unit}</b>{diff !== 0 && <span className="bad-text">, {showQty(Math.abs(diff))} {diff < 0 ? 'less' : 'more'} than the challan</span>}</p></div>
            </Section>
          })}
        </Form>
      </div>
    </FormView>
  )
}
