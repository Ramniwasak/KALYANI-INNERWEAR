import { useState } from 'react'
import { run, useData } from '../../api/store'
import { sizeCols, skuCols } from '../../components/cells'
import { DataTable } from '../../components/DataTable'
import { Btn, Check, Form, Num, Page, plural, Select, showNum, Text, vendorsOf } from '../../components/kit'
import * as act from '../../domain/actions'
import { materialForLots, unitOf } from '../../domain/logic'
import { label } from '../../domain/masters'
import type { Lot } from '../../domain/types'
import { Needs } from '../purchase/order-list'

export const MaterialOrder = () => {
  const s = useData()
  const lots = s.lots.filter(l => l.loc === 'cutted2')
  const [picked, setPicked] = useState<string[]>([])
  const [vendor, setVendor] = useState('')
  const [due, setDue] = useState('')
  const needs = materialForLots(s, picked)
  return (
    <Page about="Select LOTs in Cutted 2. The BOM gives the material to collect and send with them.">
      <DataTable name="LOTs in Cutted 2" rows={lots} id={l => l.id} empty="No LOT is in Cutted 2." cols={[
        { label: 'LOT', val: l => l.id, cell: l => <Check checked={picked.includes(l.id)} onChange={on => setPicked(on ? [...picked, l.id] : picked.filter(x => x !== l.id))}>{l.id}</Check> },
        { label: 'In Cutted 2 since', val: l => l.since, date: true }, ...skuCols<Lot>(s), ...sizeCols(s, lots),
      ]} />
      {picked.length > 0 && <section className="panel">
        <h2>Material for {plural(picked.length, 'LOT')}</h2>
        <Needs needs={needs} />
        <Form submit="Issue to vendor" onSubmit={() => { if (run(d => act.issueByOrder(d, { vendor, due, lots: picked }), id => `${id} made. LOTs and material are issued.`)) setPicked([]) }}>
          <div className="grid">
            <Select label="Stitching vendor" value={vendor} onChange={setVendor} options={vendorsOf(s, 'Stitching')} />
            <Text label="Due date" type="date" value={due} onChange={setDue} />
          </div>
        </Form>
      </section>}
    </Page>
  )
}

const newLine = () => ({ key: Math.random(), item: '', qty: '' })

export const ManualIssue = () => {
  const s = useData()
  const [vendor, setVendor] = useState('')
  const [note, setNote] = useState('')
  const [lines, setLines] = useState([newLine()])
  const change = (key: number, patch: object) => setLines(ls => ls.map(l => l.key === key ? { ...l, ...patch } : l))
  return (
    <Page about="Send material to a vendor without a LOT. The quantity is taken out of stock.">
      <section className="panel">
        <Form submit="Issue material" onSubmit={() => {
          if (run(d => act.issueManual(d, { vendor, note, lines: lines.map(l => ({ item: l.item, qty: Number(l.qty) })) }), no => `Challan ${no} made`)) { setLines([newLine()]); setNote('') }
        }}>
          <div className="grid">
            <Select label="Vendor" value={vendor} onChange={setVendor} options={s.masters.vendor.filter(v => v.type === 'Stitching' || v.type === 'Job work')} />
            <Text label="Note (optional)" value={note} onChange={setNote} />
          </div>
          {lines.map((l, i) => (
            <fieldset key={l.key} className="line">
              <legend>Material {i + 1}</legend>
              <Select label="Material" value={l.item} onChange={item => change(l.key, { item })} options={s.masters.item} />
              <Num label="Qty" unit={unitOf(s, l.item)} value={l.qty} onChange={qty => change(l.key, { qty })} hint={l.item && `In stock: ${showNum(s.rolls.filter(r => r.item === l.item).reduce((n, r) => n + r.bal, 0))}`} />
              {lines.length > 1 && <Btn kind="quiet" onClick={() => setLines(lines.filter(x => x.key !== l.key))}>Remove</Btn>}
            </fieldset>
          ))}
          <Btn onClick={() => setLines([...lines, newLine()])}>Add material</Btn>
        </Form>
      </section>
      <h2>Manual issues</h2>
      <DataTable name="Manual issues" rows={s.issues.filter(i => i.kind === 'manual').reverse()} id={i => i.id} empty="No manual issue yet." cols={[
        { label: 'Challan', val: i => i.challanNo }, { label: 'Date', val: i => i.date, date: true }, { label: 'Vendor', val: i => label(s, 'vendor', i.vendor), filter: true },
        { label: 'Material', val: i => label(s, 'item', i.item), filter: true }, { label: 'Qty', num: true, val: i => i.qty }, { label: 'Unit', val: i => unitOf(s, i.item) }, { label: 'Note', val: i => i.note ?? '' },
      ]} />
    </Page>
  )
}
