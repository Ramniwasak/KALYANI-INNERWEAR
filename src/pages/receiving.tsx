import { useState } from 'react'
import * as act from '../domain/actions'
import { days, FLOW, lineName, lineUnit, total } from '../domain/logic'
import { label } from '../domain/masters'
import type { FlowType, Inward, InwardStage, State } from '../domain/types'
import { run, useData } from '../store'
import { Form, Labels, Modal, Num, Page, QtyInput, QtyView, Select, showDate, showNum, Status, Table, Text, zero, type Col, type LabelData } from '../ui/kit'
import { DirectGate } from './orders'

const lineOf = (s: State, i: Inward) => s.orders.find(o => o.id === i.order)!.lines[i.line]
const goods = (s: State, i: Inward) => lineName(s, i.type, lineOf(s, i))
const unit = (s: State, i: Inward) => lineUnit(s, i.type, lineOf(s, i))
const waited = (since: string) => { const n = days(since, act.today()); return n === 0 ? 'Today' : n === 1 ? '1 day' : `${n} days` }

const cols = (s: State): Col<Inward>[] => [
  { label: 'Gate entry', cell: i => <><b>{i.id}</b><small>{showDate(i.date)}</small></> },
  { label: 'Type', cell: i => FLOW[i.type] },
  { label: 'Vendor', cell: i => <>{label(s, 'vendor', i.vendor)}<small>{i.order}, challan {i.vendorChallan}</small></> },
  { label: 'Goods', cell: i => goods(s, i) },
  { label: 'Qty', num: true, cell: i => <QtyView q={i.q} unit={unit(s, i)} /> },
  { label: 'Waiting', cell: i => waited(i.since) },
]

const TypeTabs = ({ rows, value, onChange }: { rows: { type: FlowType }[]; value: string; onChange: (v: string) => void }) => (
  <div className="tabs" role="group" aria-label="Type">
    {(['', 'raw', 'job', 'stitch', 'fg'] as const).map(t => (
      <button key={t} aria-pressed={value === t} onClick={() => onChange(t)}>{t ? FLOW[t] : 'All'} <span>{rows.filter(r => !t || r.type === t).length}</span></button>
    ))}
  </div>
)

export const GateEntry = () => {
  const s = useData()
  const [type, setType] = useState('')
  const [open, setOpen] = useState<{ order: string; dispatch: string }>()
  const [direct, setDirect] = useState(false)
  const [challan, setChallan] = useState('')
  const waiting = s.orders.flatMap(o => o.dispatches.filter(d => !d.entered).map(d => ({ type: o.type, o, d })))
  const recent = s.inwards.filter(i => !type || i.type === type).slice(-8).reverse()
  return (
    <Page about="Goods that vendors have dispatched. Make the gate entry when they arrive." action={<button onClick={() => setDirect(true)}>Entry without dispatch</button>}>
      <TypeTabs rows={waiting} value={type} onChange={setType} />
      <Table rows={waiting.filter(w => !type || w.type === type)} id={w => w.d.id} empty="No goods are on the way. If goods came without a dispatch, use Entry without dispatch." cols={[
        { label: 'Order', cell: w => <><b>{w.o.id}</b><small>{FLOW[w.type]}</small></> },
        { label: 'Vendor', cell: w => label(s, 'vendor', w.o.vendor) },
        { label: 'Goods', cell: w => lineName(s, w.type, w.o.lines[w.d.line]) },
        { label: 'Dispatched', cell: w => showDate(w.d.date) },
        { label: 'Qty', num: true, cell: w => <QtyView q={w.d.q} unit={lineUnit(s, w.type, w.o.lines[w.d.line])} /> },
      ]} action={w => <button className="primary" onClick={() => { setChallan(''); setOpen({ order: w.o.id, dispatch: w.d.id }) }}>Gate entry</button>} />
      <h2>Last gate entries</h2>
      <Table rows={recent} id={i => i.id} empty="No gate entry yet." cols={[...cols(s).slice(0, 5), { label: 'Now at', cell: i => <Status tone={i.stage === 'done' ? 'good' : i.stage === 'reject' ? 'bad' : 'wait'}>{STAGE[i.stage]}</Status> }]} />
      {open && <Modal title={`Gate entry for ${open.order}`} onClose={() => setOpen(undefined)}>
        <Form submit="Save gate entry" onSubmit={() => { if (run(d => act.gateFromDispatch(d, open.order, open.dispatch, challan), id => `Gate entry ${id} saved. Next step: MR.`)) setOpen(undefined) }}>
          <Text auto label="Vendor's challan number" value={challan} onChange={setChallan} hint="It is written on the paper that came with the goods." />
        </Form>
      </Modal>}
      {direct && <DirectGate onClose={() => setDirect(false)} />}
    </Page>
  )
}

const STAGE: Record<InwardStage, string> = { mr: 'MR pending', qc: 'QC pending', approval: 'Approval pending', stock: 'Stock in pending', reject: 'QC rejected', done: 'Finished' }

/** MR, QC check, QC approval and Stock in: one list of waiting goods, with a different form for each. */
const Waiting = ({ stage, about, button, empty, form, extra = [] }: {
  stage: InwardStage; about: string; button: (i: Inward) => string; empty: string
  form: (i: Inward, close: () => void) => React.ReactNode; extra?: Col<Inward>[]
}) => {
  const s = useData()
  const [type, setType] = useState('')
  const [open, setOpen] = useState<string>()
  const all = s.inwards.filter(i => i.stage === stage)
  const current = all.find(i => i.id === open)
  return (
    <Page about={about}>
      <TypeTabs rows={all} value={type} onChange={setType} />
      <Table rows={all.filter(i => !type || i.type === type)} id={i => i.id} empty={empty} cols={[...cols(s), ...extra]} action={i => <button className="primary" onClick={() => setOpen(i.id)}>{button(i)}</button>} />
      {current && form(current, () => setOpen(undefined))}
    </Page>
  )
}

export const MR = () => <Waiting stage="mr" about="Count the goods and write what was really received." button={() => 'Receive'} empty="Nothing is waiting for MR." form={(i, close) => <MRForm key={i.id} i={i} onClose={close} />} />

const MRForm = ({ i, onClose }: { i: Inward; onClose: () => void }) => {
  const s = useData()
  const [q, setQ] = useState(i.q)
  return (
    <Modal title={`MR for ${i.id}`} onClose={onClose}>
      <Form submit="Save MR" onSubmit={() => { if (run(d => act.materialReceived(d, i.id, q), `${i.id} received. Next step: QC check.`)) onClose() }}>
        <p>{goods(s, i)}</p>
        <QtyInput name="Counted quantity" unit={unit(s, i)} value={q} onChange={setQ} />
        <p className="hint">Gate entry says {showNum(total(i.q))} {unit(s, i)}.</p>
      </Form>
    </Modal>
  )
}

export const QC = () => <Waiting stage="qc" about="Check the goods and write the rejected quantity, if any." button={() => 'QC check'} empty="Nothing is waiting for QC." form={(i, close) => <QCForm key={i.id} i={i} onClose={close} />} />

const QCForm = ({ i, onClose }: { i: Inward; onClose: () => void }) => {
  const s = useData()
  const [q, setQ] = useState(zero(i.q))
  const [note, setNote] = useState('')
  const bad = total(q)
  return (
    <Modal title={`QC check for ${i.id}`} onClose={onClose}>
      <Form submit="Save QC result" onSubmit={() => {
        if (run(d => act.qcCheck(d, i.id, q, note), i.type === 'raw' ? `${i.id} checked. Next step: QC approval.` : `${i.id} checked`)) onClose()
      }}>
        <p>{goods(s, i)}</p>
        <QtyInput name="Rejected quantity" unit={unit(s, i)} value={q} max={i.q} onChange={setQ} />
        <p className="sum">Good quantity <b>{showNum(total(i.q) - bad)} {unit(s, i)}</b></p>
        {bad > 0 && <Text label="Reason for rejection" value={note} onChange={setNote} />}
      </Form>
    </Modal>
  )
}

export const Approval = () => {
  const s = useData()
  return <Waiting stage="approval" about="Raw material goes to stock only after this approval." button={() => 'Decide'} empty="Nothing is waiting for approval."
    extra={[{ label: 'QC result', cell: i => total(i.qcRejected) ? <span className="bad-text">Reject {showNum(total(i.qcRejected))} {unit(s, i)}: {i.note}</span> : 'All good' }]}
    form={(i, close) => {
      const bad = total(i.qcRejected), good = total(i.q) - bad
      return (
        <Modal title={`Approve ${i.id}?`} onClose={close}>
          <p>{goods(s, i)} from {label(s, 'vendor', i.vendor)}, {showNum(total(i.q))} {unit(s, i)}.</p>
          <p>{bad ? `QC rejected ${showNum(bad)} ${unit(s, i)}: ${i.note}.` : 'QC found no problem.'}</p>
          <div className="form-end">
            <button className="danger" onClick={() => { if (run(d => act.approveQc(d, i.id, false), `${i.id} rejected`)) close() }}>Reject all</button>
            {good > 0 && <button className="primary" onClick={() => { if (run(d => act.approveQc(d, i.id, true), `${showNum(good)} ${unit(s, i)} approved`)) close() }}>Approve {showNum(good)} {unit(s, i)}</button>}
          </div>
        </Modal>
      )
    }} />
}

export const StockIn = () => {
  const [labels, setLabels] = useState<LabelData[]>()
  return (
    <>
      <Waiting stage="stock" about="Material goes to a bin and gets a roll ID with barcode. Stitched and imported goods go to the unpack store." empty="Nothing is waiting for stock in."
        button={i => i.type === 'raw' || i.type === 'job' ? 'Stock in' : 'To unpack store'}
        form={(i, close) => i.type === 'raw' || i.type === 'job'
          ? <StockForm key={i.id} i={i} onClose={close} onLabels={setLabels} />
          : <UnpackForm key={i.id} i={i} onClose={close} onLabels={setLabels} />} />
      {labels && <Labels labels={labels} onClose={() => setLabels(undefined)} />}
    </>
  )
}

const UnpackForm = ({ i, onClose, onLabels }: { i: Inward; onClose: () => void; onLabels: (l: LabelData[]) => void }) => {
  const s = useData()
  return (
    <Modal title={`${i.id} to unpack store`} onClose={onClose}>
      <p>{goods(s, i)}</p><p><QtyView q={i.q} /></p>
      <div className="form-end"><button className="primary" onClick={() => {
        const done = run(d => act.toUnpack(d, i.id), id => `${id} is in the unpack store`)
        if (done) { onClose(); onLabels([{ code: done.result, lines: [goods(s, i), `${showNum(total(i.q))} pcs`] }]) }
      }}>Put in unpack store</button></div>
    </Modal>
  )
}

const StockForm = ({ i, onClose, onLabels }: { i: Inward; onClose: () => void; onLabels: (l: LabelData[]) => void }) => {
  const s = useData()
  const [bin, setBin] = useState('')
  const [rolls, setRolls] = useState([{ qty: String(total(i.q)), cutShade: '' }])
  const [more, setMore] = useState({ gsm: '', width: '', dyeShade: '', reserve: '', remarks: '' })
  const fabric = s.masters.item.find(x => x.id === lineOf(s, i).ref)?.kind === 'Fabric'
  const u = unit(s, i), sum = Math.round(rolls.reduce((n, r) => n + Number(r.qty), 0) * 100) / 100
  const left = Math.round((total(i.q) - sum) * 100) / 100
  const change = (n: number, patch: object) => setRolls(rolls.map((r, k) => k === n ? { ...r, ...patch } : r))
  const extra = (key: keyof typeof more, name: string) => <Text label={name} value={more[key]} onChange={v => setMore({ ...more, [key]: v })} />
  return (
    <Modal title={`Stock in ${i.id}`} onClose={onClose} wide>
      <Form submit="Stock in and make barcodes" onSubmit={() => {
        const done = run(d => act.stockIn(d, i.id, { bin, rolls: rolls.map(r => ({ qty: Number(r.qty), cutShade: r.cutShade })), ...more }), ids => `${ids.join(', ')} in stock`)
        if (done) { onClose(); onLabels(done.result.map((code, n) => ({ code, lines: [goods(s, i), `${showNum(Number(rolls[n].qty))} ${u}`] }))) }
      }}>
        <p>{goods(s, i)}, {showNum(total(i.q))} {u} approved</p>
        <div className="grid">
          <Select label="Bin" value={bin} onChange={setBin} options={s.masters.bin.map(b => ({ id: b.id, name: `${label(s, 'warehouse', b.warehouse)} / ${b.name}` }))} />
          {fabric && <>{extra('gsm', 'GSM')}{extra('width', 'Width')}{extra('dyeShade', 'Dying Shade')}</>}
          <Select label="Reserve article (optional)" value={more.reserve} onChange={reserve => setMore({ ...more, reserve })} options={s.masters.article.map(a => ({ id: a.name, name: a.name }))} />
          {extra('remarks', 'Item remarks (optional)')}
        </div>
        {rolls.map((r, n) => (
          <fieldset key={n} className="line">
            <legend>Roll or pack {n + 1}</legend>
            <Num label="Qty" unit={u} value={r.qty} onChange={qty => change(n, { qty })} />
            {fabric && <Text label="Cutting Shade" value={r.cutShade} onChange={cutShade => change(n, { cutShade })} />}
          </fieldset>
        ))}
        <div className="actions">
          <button type="button" onClick={() => setRolls([...rolls, { qty: left > 0 ? String(left) : '', cutShade: '' }])}>Add roll or pack</button>
          {rolls.length > 1 && <button type="button" className="quiet" onClick={() => setRolls(rolls.slice(0, -1))}>Remove last</button>}
        </div>
        <p className="sum">{left === 0 ? 'Total matches' : left > 0 ? 'Still to enter' : 'Too much by'} {left !== 0 && <b className="bad-text">{showNum(Math.abs(left))} {u}</b>}</p>
      </Form>
    </Modal>
  )
}

export const Rejected = () => {
  const s = useData()
  const [open, setOpen] = useState<string>()
  const [rate, setRate] = useState('')
  const rows = s.inwards.filter(i => i.stage === 'reject')
  return (
    <Page about="For rejected raw material: agree a new price and take it in stock, or make a debit note and return it.">
      <Table rows={rows} id={i => i.id} empty="Nothing is rejected." cols={[...cols(s), { label: 'Reason', cell: i => i.note ?? '' }, { label: 'Debit note', cell: i => i.debitNo ?? 'None' }]}
        action={i => i.type !== 'raw' ? <span className="hint">On hold</span>
          : i.decision === 'debit' ? <button className="primary" onClick={() => run(d => act.returnMaterial(d, i.id), `${i.id} returned to the vendor`)}>Material returned</button>
            : <><button onClick={() => run(d => act.debitNote(d, i.id), no => `Debit note ${no} made`)}>Debit note</button><button className="primary" onClick={() => { setRate(''); setOpen(i.id) }}>New price</button></>} />
      {rows.some(i => i.type !== 'raw') && <p className="hint">Rejected job work, stitched and imported goods stay on hold here. What to do with them is not decided yet.</p>}
      {open && <Modal title={`New price for ${open}`} onClose={() => setOpen(undefined)}>
        <Form submit="Accept at this price" onSubmit={() => { if (run(d => act.negotiate(d, open, Number(rate)), `${open} accepted. Next step: stock in.`)) setOpen(undefined) }}>
          <Num label="New rate" value={rate} onChange={setRate} hint={`P.O. rate is ${showNum(rows.find(i => i.id === open)?.rate ?? 0)}`} />
        </Form>
      </Modal>}
    </Page>
  )
}
