import { useState } from 'react'
import * as act from '../domain/actions'
import { expectedPcs, materialForLots, skuName, splitBySize, total, unitOf } from '../domain/logic'
import { find, label } from '../domain/masters'
import type { Challan, CutPlan, Lot, Qty, State } from '../domain/types'
import { run, useData } from '../store'
import { Form, Labels, Modal, Num, Page, plural, QtyInput, QtyView, ScanBox, Select, showDate, showNum, SkuPicker, Status, Table, Text, vendorsOf, type Col, type LabelData } from '../ui/kit'
import { Needs } from './orders'

const lotLabel = (s: State, l: Lot): LabelData => ({ code: l.id, lines: [skuName(s, l), `${showNum(total(l.q))} pcs`] })

export const FabricChallan = () => {
  const s = useData()
  const [adding, setAdding] = useState(false)
  return (
    <Page about="Select the rolls for an article. The challan takes them out of stock." action={<button className="primary" onClick={() => setAdding(true)}>New challan</button>}>
      <Table rows={[...s.challans].reverse()} id={c => c.id} empty="No fabric challan yet." cols={[
        { label: 'Challan', cell: c => <><b>{c.id}</b><small>{showDate(c.date)}</small></> },
        { label: 'Article', cell: c => skuName(s, c) },
        { label: 'Rolls', cell: c => c.rolls.map(r => <div key={r.id}>{r.id}, {showNum(r.qty)} {unitOf(s, r.item)}</div>) },
        { label: 'Expected', num: true, cell: c => `${showNum(expectedPcs(s, c))} pcs` },
        { label: 'Status', cell: c => c.plan ? <Status tone="good">Cut plan {c.plan}</Status> : c.issuedOn ? <Status tone="plain">In cutting</Status> : <Status tone="wait">Scan {c.scanned.length} of {c.rolls.length}</Status> },
      ]} />
      {adding && <NewChallan onClose={() => setAdding(false)} />}
    </Page>
  )
}

const NewChallan = ({ onClose }: { onClose: () => void }) => {
  const s = useData()
  const [sku, setSku] = useState({ article: '', colour: '', cup: '' })
  const [picked, setPicked] = useState<string[]>([])
  const fabrics = s.masters.bomFabric.filter(b => b.article === sku.article).map(b => b.item)
  const rolls = s.rolls.filter(r => r.bal > 0 && fabrics.includes(r.item))
  const pcs = expectedPcs(s, { article: sku.article, rolls: rolls.filter(r => picked.includes(r.id)).map(r => ({ id: r.id, item: r.item, qty: r.bal })) })
  return (
    <Modal title="New fabric challan" onClose={onClose} wide>
      <Form submit="Make challan" onSubmit={() => { if (run(d => act.createChallan(d, { ...sku, rolls: picked }), id => `${id} made. Now scan the rolls to cutting.`)) onClose() }}>
        <div className="grid"><SkuPicker value={sku} onChange={v => { if (v.article !== sku.article) setPicked([]); setSku(v) }} /></div>
        {sku.article && <>
          <h3>Rolls in stock</h3>
          <Table rows={rolls} id={r => r.id} empty={fabrics.length ? 'No roll of this fabric is in stock.' : 'This article has no BOM for fabric (M9).'} cols={[
            { label: 'Select', cell: r => <label className="check"><input type="checkbox" checked={picked.includes(r.id)} onChange={e => setPicked(e.target.checked ? [...picked, r.id] : picked.filter(x => x !== r.id))} /> {r.id}</label> },
            { label: 'Fabric', cell: r => label(s, 'item', r.item) },
            { label: 'Qty', num: true, cell: r => `${showNum(r.bal)} ${unitOf(s, r.item)}` },
            { label: 'Bin', cell: r => `${label(s, 'warehouse', r.warehouse)} / ${label(s, 'bin', r.bin)}` },
          ]} />
          <p className="sum">{plural(picked.length, 'roll')} selected, expected <b>{showNum(pcs)} pcs</b></p>
        </>}
      </Form>
    </Modal>
  )
}

export const ScanCutting = () => {
  const s = useData()
  const open = s.challans.filter(c => !c.issuedOn)
  return (
    <Page about="Scan each roll when it reaches cutting. When every roll of a challan is scanned, it goes to the cut plan.">
      <ScanBox label="Scan roll barcode" hint="R-0001" onScan={code => run(d => act.scanRoll(d, code), r => r.left ? `Scanned. ${plural(r.left, 'roll')} left on ${r.challan}.` : `${r.challan} is complete. Next step: cut plan.`)} />
      <h2>Waiting for scan</h2>
      <Table rows={open.flatMap(c => c.rolls.map(r => ({ c, r })))} id={x => x.r.id} empty="Every challan is scanned." cols={[
        { label: 'Roll', cell: x => <b>{x.r.id}</b> }, { label: 'Challan', cell: x => x.c.id }, { label: 'Article', cell: x => skuName(s, x.c) },
        { label: 'Fabric', cell: x => `${label(s, 'item', x.r.item)}, ${showNum(x.r.qty)} ${unitOf(s, x.r.item)}` },
        { label: 'Status', cell: x => x.c.scanned.includes(x.r.id) ? <Status tone="good">Scanned</Status> : <Status tone="wait">Not scanned</Status> },
      ]} />
    </Page>
  )
}

export const CutPlans = () => {
  const s = useData()
  const [open, setOpen] = useState<string>()
  const waiting = s.challans.filter(c => c.issuedOn && !c.plan)
  const current = waiting.find(c => c.id === open)
  return (
    <Page about="Decide who cuts how much, and at which table.">
      <Table rows={waiting} id={c => c.id} empty="No fabric is waiting for a cut plan." cols={[
        { label: 'Challan', cell: c => <><b>{c.id}</b><small>Issued {showDate(c.issuedOn)}</small></> }, { label: 'Article', cell: c => skuName(s, c) },
        { label: 'Fabric', cell: c => c.rolls.map(r => <div key={r.id}>{r.id}, {showNum(r.qty)} {unitOf(s, r.item)}</div>) },
        { label: 'Expected', num: true, cell: c => `${showNum(expectedPcs(s, c))} pcs` },
      ]} action={c => <button className="primary" onClick={() => setOpen(c.id)}>Make cut plan</button>} />
      <h2>Cut plans</h2>
      <Table rows={[...s.plans].reverse()} id={p => p.id} empty="No cut plan yet." cols={[
        { label: 'Cut plan', cell: p => <><b>{p.id}</b><small>{showDate(p.date)}, {p.challan}</small></> }, { label: 'Article', cell: p => skuName(s, p) },
        { label: 'Person and table', cell: p => p.rows.map((r, i) => <div key={i}>{r.person}, {label(s, 'table', r.table)}: {showNum(total(r.q))} pcs</div>) },
        { label: 'Lots made', num: true, cell: p => `${p.rows.filter(r => r.lot).length} of ${p.rows.length}` },
      ]} />
      {current && <PlanForm c={current} onClose={() => setOpen(undefined)} />}
    </Page>
  )
}

const PlanForm = ({ c, onClose }: { c: Challan; onClose: () => void }) => {
  const s = useData()
  const expected = expectedPcs(s, c)
  const sizes = (find(s, 'article', c.article)?.sizes ?? '').split(',').filter(Boolean)
  const split = (pcs: number): Qty => ({ ...Object.fromEntries(sizes.map(k => [k, 0])), ...splitBySize(s, c.article, pcs) })
  const [rows, setRows] = useState([{ key: 0, person: '', table: '', q: split(expected) }])
  const planned = rows.reduce((n, r) => n + total(r.q), 0)
  const change = (key: number, patch: object) => setRows(rs => rs.map(r => r.key === key ? { ...r, ...patch } : r))
  return (
    <Modal title={`Cut plan for ${c.id}`} onClose={onClose} wide>
      <Form submit="Save cut plan" onSubmit={() => { if (run(d => act.createPlan(d, c.id, rows.map(({ person, table, q }) => ({ person, table, q }))), id => `${id} saved. Next step: make lots.`)) onClose() }}>
        <p>{skuName(s, c)}. Fabric is enough for {showNum(expected)} pcs.</p>
        {rows.map((r, i) => (
          <fieldset key={r.key} className="line">
            <legend>Person {i + 1}</legend>
            <Text label="Name" value={r.person} onChange={person => change(r.key, { person })} />
            <Select label="Table" value={r.table} onChange={table => change(r.key, { table })} options={s.masters.table} />
            <QtyInput name="Pieces of each size" value={r.q} onChange={q => change(r.key, { q })} />
            {rows.length > 1 && <button type="button" className="quiet" onClick={() => setRows(rows.filter(x => x.key !== r.key))}>Remove</button>}
          </fieldset>
        ))}
        <div className="actions">
          <button type="button" onClick={() => setRows([...rows, { key: Math.max(...rows.map(r => r.key)) + 1, person: '', table: '', q: split(Math.max(0, expected - planned)) }])}>Add person</button>
          {rows.length > 1 && <button type="button" onClick={() => {
            const each = Math.floor(expected / rows.length)
            setRows(rows.map((r, i) => ({ ...r, q: split(i ? each : expected - each * (rows.length - 1)) })))
          }}>Divide equally</button>}
        </div>
        <p className="sum">Planned <b className={planned > expected ? 'bad-text' : ''}>{showNum(planned)} of {showNum(expected)} pcs</b></p>
      </Form>
    </Modal>
  )
}

export const MakeLots = () => {
  const s = useData()
  const [open, setOpen] = useState<{ p: CutPlan; row: number }>()
  const [q, setQ] = useState<Qty>({})
  const [labels, setLabels] = useState<LabelData[]>()
  const waiting = s.plans.flatMap(p => p.rows.map((r, row) => ({ p, r, row }))).filter(x => !x.r.lot)
  return (
    <Page about="When cutting is done, write the real pieces. The lot gets its ID and barcode.">
      <Table rows={waiting} id={x => `${x.p.id}-${x.row}`} empty="Every cut plan has its lots." cols={[
        { label: 'Cut plan', cell: x => <><b>{x.p.id}</b><small>{showDate(x.p.date)}</small></> }, { label: 'Article', cell: x => skuName(s, x.p) },
        { label: 'Person', cell: x => `${x.r.person}, ${label(s, 'table', x.r.table)}` }, { label: 'Planned', num: true, cell: x => <QtyView q={x.r.q} /> },
      ]} action={x => <button className="primary" onClick={() => { setQ(x.r.q); setOpen(x) }}>Make lot</button>} />
      <h2>Lots</h2>
      <LotTable rows={[...s.lots].reverse()} empty="No lot yet." extra={[{ label: 'Now at', cell: l => ({ ready: 'Waiting for Cutted 1', cutted1: 'Cutted 1', cutted2: 'Cutted 2', vendor: 'Sent to vendor' })[l.loc] }]} action={l => <button onClick={() => setLabels([lotLabel(s, l)])}>Label</button>} />
      {open && <Modal title={`Make lot from ${open.p.id}`} onClose={() => setOpen(undefined)}>
        <Form submit="Make lot and barcode" onSubmit={() => {
          const done = run(d => act.makeLot(d, open.p.id, open.row, q), id => `Lot ${id} made`)
          if (done) { setOpen(undefined); setLabels([{ code: done.result, lines: [skuName(s, open.p), `${showNum(total(q))} pcs`] }]) }
        }}>
          <p>{skuName(s, open.p)}, cut by {open.p.rows[open.row].person}</p>
          <QtyInput name="Pieces really cut" value={q} onChange={setQ} />
          <p className="hint">Planned {showNum(total(open.p.rows[open.row].q))} pcs.</p>
        </Form>
      </Modal>}
      {labels && <Labels labels={labels} onClose={() => setLabels(undefined)} />}
    </Page>
  )
}

const LotTable = ({ rows, empty, action, extra = [] }: { rows: Lot[]; empty: string; action?: (l: Lot) => React.ReactNode; extra?: Col<Lot>[] }) => {
  const s = useData()
  return <Table rows={rows} id={l => l.id} empty={empty} action={action} cols={[
    { label: 'Lot', cell: l => <><b>{l.id}</b><small>{showDate(l.since)}</small></> }, { label: 'Article', cell: l => skuName(s, l) },
    { label: 'Cut by', cell: l => `${l.person}, ${label(s, 'table', l.table)}` }, { label: 'Qty', num: true, cell: l => <QtyView q={l.q} /> }, ...extra,
  ]} />
}

export const Cutted1 = () => {
  const s = useData()
  const take = (id: string) => run(d => act.moveLot(d, id, 'cutted1'), `${id.trim().toUpperCase()} is in Cutted 1`)
  return (
    <Page about="Store of cut fabric. Scan the lot when it comes from cutting.">
      <ScanBox label="Scan lot barcode to receive" hint="L-0001" onScan={take} />
      <h2>Ready lots, not received</h2>
      <LotTable rows={s.lots.filter(l => l.loc === 'ready')} empty="Every ready lot is received." action={l => <button className="primary" onClick={() => take(l.id)}>Receive</button>} />
      <h2>In Cutted 1</h2>
      <LotTable rows={s.lots.filter(l => l.loc === 'cutted1')} empty="Cutted 1 is empty." />
    </Page>
  )
}

export const Cutted2 = () => {
  const s = useData()
  const take = (id: string) => run(d => act.moveLot(d, id, 'cutted2'), `${id.trim().toUpperCase()} is in Cutted 2`)
  return (
    <Page about="Lots that go to stitching vendors. Scan the lot when Cutted 1 gives it.">
      <ScanBox label="Scan lot barcode to take from Cutted 1" hint="L-0001" onScan={take} />
      <h2>Waiting in Cutted 1</h2>
      <LotTable rows={s.lots.filter(l => l.loc === 'cutted1')} empty="No lot is waiting in Cutted 1." action={l => <button className="primary" onClick={() => take(l.id)}>Take to Cutted 2</button>} />
      <h2>In Cutted 2</h2>
      <LotTable rows={s.lots.filter(l => l.loc === 'cutted2')} empty="Cutted 2 is empty." />
    </Page>
  )
}

export const MaterialOrder = () => {
  const s = useData()
  const lots = s.lots.filter(l => l.loc === 'cutted2')
  const [picked, setPicked] = useState<string[]>([])
  const [vendor, setVendor] = useState('')
  const [due, setDue] = useState('')
  const needs = materialForLots(s, picked)
  return (
    <Page about="Select lots in Cutted 2. The BOM gives the material to collect and send with them.">
      <Table rows={lots} id={l => l.id} empty="No lot is in Cutted 2." cols={[
        { label: 'Select', cell: l => <label className="check"><input type="checkbox" checked={picked.includes(l.id)} onChange={e => setPicked(e.target.checked ? [...picked, l.id] : picked.filter(x => x !== l.id))} /> {l.id}</label> },
        { label: 'Article', cell: l => skuName(s, l) }, { label: 'Qty', num: true, cell: l => <QtyView q={l.q} /> }, { label: 'In Cutted 2 since', cell: l => showDate(l.since) },
      ]} />
      {picked.length > 0 && <section className="panel">
        <h2>Material for {plural(picked.length, 'lot')}</h2>
        <Needs needs={needs} />
        <Form submit="Issue to vendor" onSubmit={() => { if (run(d => act.issueByOrder(d, { vendor, due, lots: picked }), id => `${id} made. Lots and material are issued.`)) setPicked([]) }}>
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
    <Page about="Send material to a vendor without a lot. The quantity is taken out of stock.">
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
              {lines.length > 1 && <button type="button" className="quiet" onClick={() => setLines(lines.filter(x => x.key !== l.key))}>Remove</button>}
            </fieldset>
          ))}
          <button type="button" onClick={() => setLines([...lines, newLine()])}>Add material</button>
        </Form>
      </section>
      <h2>Manual issues</h2>
      <Table rows={s.issues.filter(i => i.kind === 'manual').reverse()} id={i => i.id} empty="No manual issue yet." cols={[
        { label: 'Challan', cell: i => <><b>{i.challanNo}</b><small>{showDate(i.date)}</small></> }, { label: 'Vendor', cell: i => label(s, 'vendor', i.vendor) },
        { label: 'Material', cell: i => label(s, 'item', i.item) }, { label: 'Qty', num: true, cell: i => `${showNum(i.qty)} ${unitOf(s, i.item)}` }, { label: 'Note', cell: i => i.note ?? '' },
      ]} />
    </Page>
  )
}
