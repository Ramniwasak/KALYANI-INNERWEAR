import { useState } from 'react'
import { run, useData } from '../../api/store'
import { DataTable } from '../../components/DataTable'
import { atLeastZero, Btn, Form, FormView, Labels, Num, Page, QtyInput, QtyView, Select, showNum, Status, Text, useParam, type LabelData } from '../../components/kit'
import { InwardRecord } from '../../components/records'
import * as act from '../../domain/actions'
import { FLOW, lineName, lineUnit, loose, toDispatch, total } from '../../domain/logic'
import { label } from '../../domain/masters'
import type { Inward, Qty } from '../../domain/types'
import { goods, inwardCols, lineOf, STAGE, TypeTabs, unit, Waiting } from './waiting'

export const GateEntry = () => {
  const s = useData()
  const [type, setType] = useState('')
  const [open, setOpen] = useState<{ order: string; dispatch: string }>()
  const [direct, setDirect] = useState(false)
  const [record, setRecord] = useParam('open')
  const [challan, setChallan] = useState('')
  const waiting = s.orders.flatMap(o => o.dispatches.filter(d => !d.entered).map(d => ({ type: o.type, o, d })))
  const made = s.inwards.filter(i => !type || i.type === type).reverse()
  return (
    <Page about="Goods that vendors have dispatched. Make the gate entry when they arrive." action={<Btn onClick={() => setDirect(true)}>Entry without dispatch</Btn>}>
      <TypeTabs rows={waiting} value={type} onChange={setType} />
      <h2>On the way</h2>
      <DataTable name="Goods on the way" rows={waiting.filter(w => !type || w.type === type)} id={w => w.d.id} empty="No goods are on the way. If goods came without a dispatch, use Entry without dispatch." cols={[
        { label: 'Order', val: w => w.o.id }, { label: 'Type', val: w => FLOW[w.type] }, { label: 'Vendor', val: w => label(s, 'vendor', w.o.vendor), filter: true },
        { label: 'Goods', val: w => lineName(s, w.type, w.o.lines[w.d.line]) }, { label: 'Dispatched', val: w => w.d.date, date: true },
        { label: 'Qty', num: true, val: w => total(w.d.q), cell: w => <QtyView q={w.d.q} unit={lineUnit(s, w.type, w.o.lines[w.d.line])} /> },
      ]} action={w => <Btn kind="primary" onClick={() => { setChallan(''); setOpen({ order: w.o.id, dispatch: w.d.id }) }}>Gate entry</Btn>} />
      <h2>Gate entries</h2>
      <DataTable name="Gate entries" rows={made} id={i => i.id} onOpen={i => setRecord(i.id)} empty="No gate entry yet." cols={[...inwardCols(s).slice(0, 8), { label: 'Now at', filter: true, val: i => STAGE[i.stage], cell: i => <Status tone={i.stage === 'done' ? 'good' : i.stage === 'reject' ? 'bad' : 'wait'}>{STAGE[i.stage]}</Status> }]} />
      {open && <FormView title={`Gate entry for ${open.order}`} onClose={() => setOpen(undefined)}>
        <Form submit="Save gate entry" onSubmit={() => { if (run(d => act.gateFromDispatch(d, open.order, open.dispatch, challan), id => `Gate entry ${id} saved. Next step: MR.`)) setOpen(undefined) }}>
          <Text auto label="Vendor's challan number" value={challan} onChange={setChallan} hint="It is written on the paper that came with the goods." />
        </Form>
      </FormView>}
      {record && !open && <InwardRecord id={record} onClose={() => setRecord('')} />}
      {direct && <DirectGate onClose={() => setDirect(false)} />}
    </Page>
  )
}

export const MR = () => <Waiting stage="mr" about="Count the goods and write what was really received." button={() => 'Receive'} empty="Nothing is waiting for MR." form={(i, close) => <MRForm key={i.id} i={i} onClose={close} />} />

const MRForm = ({ i, onClose }: { i: Inward; onClose: () => void }) => {
  const s = useData()
  const [q, setQ] = useState(i.q)
  return (
    <FormView title={`MR for ${i.id}`} onClose={onClose}>
      <Form submit="Save MR" onSubmit={() => { if (run(d => act.materialReceived(d, i.id, q), `${i.id} received. Next step: QC check.`)) onClose() }}>
        <p>{goods(s, i)}</p>
        <QtyInput name="Counted quantity" unit={unit(s, i)} value={q} onChange={setQ} />
        <p className="hint">Gate entry says {showNum(total(i.q))} {unit(s, i)}.</p>
      </Form>
    </FormView>
  )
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
    <FormView title={`${i.id} to unpack store`} onClose={onClose}>
      <p>{goods(s, i)}</p><p><QtyView q={i.q} /></p>
      <div className="form-end"><Btn kind="primary" onClick={() => {
        const done = run(d => act.toUnpack(d, i.id), id => `${id} is in the unpack store`)
        if (done) { onClose(); onLabels([{ code: done.result, lines: [goods(s, i), `${showNum(total(i.q))} pcs`] }]) }
      }}>Put in unpack store</Btn></div>
    </FormView>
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
    <FormView title={`Stock in ${i.id}`} onClose={onClose}>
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
          <Btn onClick={() => setRolls([...rolls, { qty: left > 0 ? String(left) : '', cutShade: '' }])}>Add roll or pack</Btn>
          {rolls.length > 1 && <Btn kind="quiet" onClick={() => setRolls(rolls.slice(0, -1))}>Remove last</Btn>}
        </div>
        <p className="sum">{left === 0 ? 'Total matches' : left > 0 ? 'Still to enter' : 'Too much by'} {left !== 0 && <b className="bad-text">{showNum(Math.abs(left))} {u}</b>}</p>
      </Form>
    </FormView>
  )
}

/** For goods that arrive without a dispatch in the vendor login. */
export const DirectGate = ({ onClose }: { onClose: () => void }) => {
  const s = useData()
  const open = s.orders.filter(o => o.status === 'sent' && o.vendorStatus !== 'rejected').flatMap(o => o.lines.map((l, i) => ({ o, l, i, left: atLeastZero(toDispatch(o, i)) }))).filter(x => total(x.left) > 0)
  const [key, setKey] = useState('')
  const [q, setQ] = useState<Qty>(loose(0))
  const [challan, setChallan] = useState('')
  const at = open.find(x => `${x.o.id}|${x.i}` === key)
  return (
    <FormView title="Gate entry without vendor dispatch" onClose={onClose}>
      <Form submit="Save gate entry" disabled={!at} onSubmit={() => {
        if (at && run(d => act.gateDirect(d, at.o.id, at.i, q, challan), id => `Gate entry ${id} saved`)) onClose()
      }}>
        <Select label="Order" value={key} options={open.map(x => ({ id: `${x.o.id}|${x.i}`, name: `${x.o.id} · ${label(s, 'vendor', x.o.vendor)} · ${lineName(s, x.o.type, x.l)}` }))}
          onChange={k => { setKey(k); const x = open.find(y => `${y.o.id}|${y.i}` === k); if (x) setQ(Object.fromEntries(Object.keys(x.left).map(z => [z, 0]))) }} />
        {at && <><Text label="Vendor's challan number" value={challan} onChange={setChallan} /><QtyInput name="Quantity" unit={lineUnit(s, at.o.type, at.l)} value={q} max={at.left} onChange={setQ} /></>}
      </Form>
    </FormView>
  )
}
