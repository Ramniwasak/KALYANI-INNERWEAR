import { useState } from 'react'
import * as act from '../domain/actions'
import { linesTotal, materialForLots, piecesFromFabric, skuName, splitBySize, total, unitOf } from '../domain/logic'
import { codeOf, label, sizesOf } from '../domain/masters'
import { openLines } from '../domain/sources'
import type { Challan, FabricType, Lot, Qty, Sku, SkuQty, State } from '../domain/types'
import { run, useData } from '../store'
import { CodePicker, Form, Labels, Modal, Num, Page, plural, QtyInput, QtyView, ScanBox, Select, showDate, showNum, Status, Table, Text, vendorsOf, zero, type Col, type LabelData } from '../ui/kit'
import { Needs } from './orders'

const lotLabel = (s: State, l: Lot): LabelData => ({ code: l.id, lines: [`${codeOf(s, l)} ${skuName(s, l)}`, `${showNum(total(l.q))} pcs`] })
const Code = ({ x }: { x: Sku }) => { const s = useData(); return <><b>{codeOf(s, x)}</b><small className="wrap">{skuName(s, x)}</small></> }
const Codes = ({ lines }: { lines: SkuQty[] }) => lines.map((l, i) => <div key={i}><Code x={l} /></div>)

export const FabricChallan = () => {
  const s = useData()
  const [adding, setAdding] = useState(false)
  return (
    <Page about="Issue rolls for one or more item codes, with the pieces of each size. The challan takes the rolls out of stock." action={<button className="primary" onClick={() => setAdding(true)}>New challan</button>}>
      <Table rows={[...s.challans].reverse()} id={c => c.id} empty="No fabric challan yet." cols={[
        { label: 'Challan', cell: c => <><b>{c.id}</b><small>{showDate(c.date)}</small></> },
        { label: 'Item code', cell: c => <Codes lines={c.lines} /> },
        { label: 'Rolls', cell: c => c.rolls.map(r => <div key={r.id}>{r.id}, {label(s, 'item', r.item)}, {showNum(r.qty)} {unitOf(s, r.item)}</div>) },
        { label: 'Pieces', num: true, cell: c => showNum(linesTotal(c.lines)) },
        { label: 'Status', cell: c => c.plannedOn ? <Status tone="good">Cut plan made</Status> : c.issuedOn ? <Status tone="plain">In cutting</Status> : <Status tone="wait">Scan {c.scanned.length} of {c.rolls.length}</Status> },
      ]} />
      {adding && <NewChallan onClose={() => setAdding(false)} />}
    </Page>
  )
}

const NewChallan = ({ onClose }: { onClose: () => void }) => {
  const s = useData()
  const [lines, setLines] = useState<SkuQty[]>([])
  const [picked, setPicked] = useState<string[]>([])
  const bom = s.masters.bomFabric.filter(b => lines.some(l => l.article === b.article))
  const rolls = s.rolls.filter(r => r.bal > 0 && bom.some(b => b.item === r.item))
  const taken = rolls.filter(r => picked.includes(r.id))
  const each = piecesFromFabric(s, lines.map(l => l.article), taken.map(r => ({ item: r.item, qty: r.bal })))
  const drop = (i: number) => { const rest = lines.filter((_, k) => k !== i); setLines(rest); setPicked(picked.filter(id => s.masters.bomFabric.some(b => b.item === s.rolls.find(r => r.id === id)!.item && rest.some(l => l.article === b.article)))) }
  return (
    <Modal title="New fabric challan" onClose={onClose} wide>
      <Form submit="Make challan" onSubmit={() => { if (run(d => act.createChallan(d, { lines, rolls: picked }), id => `${id} made. Now scan the rolls to cutting.`)) onClose() }}>
        <CodePicker label="Add item code" onPick={x => { if (!lines.some(l => codeOf(s, l) === codeOf(s, x))) setLines([...lines, { ...x, q: Object.fromEntries(sizesOf(s, x.article).map(k => [k, 0])) }]) }} />
        {lines.length > 0 && <>
          <h3>Rolls in stock</h3>
          <Table rows={rolls} id={r => r.id} empty={bom.length ? 'No roll of this fabric is in stock.' : 'These articles have no BOM for fabric (M9).'} cols={[
            { label: 'Select', cell: r => <label className="check"><input type="checkbox" checked={picked.includes(r.id)} onChange={e => setPicked(e.target.checked ? [...picked, r.id] : picked.filter(x => x !== r.id))} /> {r.id}</label> },
            { label: 'Fabric', cell: r => <>{label(s, 'item', r.item)}<small>{bom.find(b => b.item === r.item)?.type}{r.cutShade && `, shade ${r.cutShade}`}{r.reserve && `, for ${r.reserve}`}</small></> },
            { label: 'Qty', num: true, cell: r => `${showNum(r.bal)} ${unitOf(s, r.item)}` },
            { label: 'Bin', cell: r => `${label(s, 'warehouse', r.warehouse)} / ${label(s, 'bin', r.bin)}` },
          ]} />
          <h3>Pieces of each size</h3>
          {each > 0 && <p className="actions"><button type="button" onClick={() => setLines(lines.map(l => ({ ...l, q: { ...zero(l.q), ...splitBySize(s, l.article, each) } })))}>Fill from BOM</button><span className="hint">MAIN fabric is enough for {showNum(each * lines.length)} pcs{lines.length > 1 && `, ${showNum(each)} of each item code`}.</span></p>}
          {lines.map((l, i) => (
            <fieldset key={codeOf(s, l)} className="line">
              <legend>{codeOf(s, l)} {skuName(s, l)}</legend>
              <QtyInput name="Pieces" value={l.q} onChange={q => setLines(lines.map((x, k) => k === i ? { ...x, q } : x))} />
              <button type="button" className="quiet" onClick={() => drop(i)}>Remove</button>
            </fieldset>
          ))}
          <p className="sum">{plural(picked.length, 'roll')} selected, <b>{showNum(linesTotal(lines))} pcs</b></p>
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
        { label: 'Roll', cell: x => <b>{x.r.id}</b> }, { label: 'Challan', cell: x => x.c.id }, { label: 'Item code', cell: x => <Codes lines={x.c.lines} /> },
        { label: 'Fabric', cell: x => `${label(s, 'item', x.r.item)}, ${showNum(x.r.qty)} ${unitOf(s, x.r.item)}` },
        { label: 'Status', cell: x => x.c.scanned.includes(x.r.id) ? <Status tone="good">Scanned</Status> : <Status tone="wait">Not scanned</Status> },
      ]} />
    </Page>
  )
}

export const CutPlans = () => {
  const s = useData()
  const [open, setOpen] = useState<string>()
  const waiting = s.challans.filter(c => c.issuedOn && !c.plannedOn)
  const current = waiting.find(c => c.id === open)
  return (
    <Page about="Decide who cuts how much, at which table and in which layer.">
      <Table rows={waiting} id={c => c.id} empty="No fabric is waiting for a cut plan." cols={[
        { label: 'Challan', cell: c => <><b>{c.id}</b><small>Issued {showDate(c.issuedOn)}</small></> }, { label: 'Item code', cell: c => <Codes lines={c.lines} /> },
        { label: 'Fabric', cell: c => c.rolls.map(r => <div key={r.id}>{label(s, 'item', r.item)}, {showNum(r.qty)} {unitOf(s, r.item)}</div>) },
        { label: 'Pieces', num: true, cell: c => showNum(linesTotal(c.lines)) },
      ]} action={c => <button className="primary" onClick={() => setOpen(c.id)}>Make cut plan</button>} />
      <h2>Cut plans</h2>
      <Table rows={[...s.plans].reverse()} id={p => p.id} empty="No cut plan yet." cols={[
        { label: 'Cut plan', cell: p => <><b>{p.id}</b><small>{showDate(p.date)}, {p.challan}</small></> }, { label: 'Item code', cell: p => <Codes lines={p.lines} /> },
        { label: 'Fabric', cell: p => <>{label(s, 'item', p.fabric)}<small>{p.type}, layer {p.layer}</small></> },
        { label: 'Table', cell: p => <>{label(s, 'table', p.table)}<small>{p.person}</small></> },
        { label: 'Pieces', num: true, cell: p => showNum(linesTotal(p.lines)) },
        { label: 'Lots', cell: p => p.type === 'ASTER' ? 'Lining, no lots' : p.lines.every(l => l.lots) ? <Status tone="good">Made</Status> : <Status tone="wait">To make</Status> },
      ]} />
      {current && <PlanForm c={current} onClose={() => setOpen(undefined)} />}
    </Page>
  )
}

const PlanForm = ({ c, onClose }: { c: Challan; onClose: () => void }) => {
  const s = useData()
  const fabrics = [...new Set(c.rolls.map(r => r.item))]
  const typeOf = (fabric: string) => (s.masters.bomFabric.find(b => b.item === fabric && c.lines.some(l => l.article === b.article))?.type ?? 'MAIN') as FabricType
  const start = [...fabrics].sort((a, b) => Number(typeOf(b) === 'MAIN') - Number(typeOf(a) === 'MAIN'))
  const [rows, setRows] = useState(start.map((fabric, key) => ({ key, fabric, type: typeOf(fabric), layer: String(key + 1), table: '', person: '', lines: c.lines })))
  const change = (key: number, patch: object) => setRows(rs => rs.map(r => r.key === key ? { ...r, ...patch } : r))
  const main = rows.filter(r => r.type === 'MAIN').reduce((n, r) => n + linesTotal(r.lines), 0), issued = linesTotal(c.lines)
  const left = c.lines.map(l => ({ ...l, q: Object.fromEntries(Object.entries(l.q).map(([k, n]) => [k, Math.max(0, n - rows.filter(r => r.type === 'MAIN').reduce((a, r) => a + (r.lines.find(x => codeOf(s, x) === codeOf(s, l))?.q[k] ?? 0), 0))])) }))
  return (
    <Modal title={`Cut plan for ${c.id}`} onClose={onClose} wide>
      <Form submit="Save cut plan" onSubmit={() => {
        if (run(d => act.createPlans(d, c.id, rows.map(({ key: _, layer, ...r }) => ({ ...r, layer: Number(layer) }))), ids => `${ids.join(', ')} saved. Next step: make lots.`)) onClose()
      }}>
        <p>Fabric is issued for {showNum(issued)} pcs. Every row gets its own cut plan number.</p>
        {rows.map((r, i) => (
          <fieldset key={r.key} className="line">
            <legend>Row {i + 1}</legend>
            <Select label="Fabric" value={r.fabric} onChange={fabric => change(r.key, { fabric, type: typeOf(fabric) })} options={fabrics.map(id => ({ id, name: label(s, 'item', id) }))} />
            <Select label="Fabric type" value={r.type} onChange={type => change(r.key, { type: type || 'MAIN' })} options={[{ id: 'MAIN', name: 'MAIN' }, { id: 'ASTER', name: 'ASTER (lining)' }]} />
            <Num label="Layer" value={r.layer} onChange={layer => change(r.key, { layer })} />
            <Select label="Table" value={r.table} onChange={table => change(r.key, { table })} options={s.masters.table} />
            <Text label="Master code" value={r.person} onChange={person => change(r.key, { person })} hint="Who cuts it" />
            {r.lines.map((l, k) => <QtyInput key={codeOf(s, l)} name={`${codeOf(s, l)} ${skuName(s, l)}`} value={l.q} onChange={q => change(r.key, { lines: r.lines.map((x, n) => n === k ? { ...x, q } : x) })} />)}
            {rows.length > 1 && <button type="button" className="quiet" onClick={() => setRows(rows.filter(x => x.key !== r.key))}>Remove row</button>}
          </fieldset>
        ))}
        <button type="button" onClick={() => setRows([...rows, { ...rows[0], key: Math.max(...rows.map(r => r.key)) + 1, table: '', person: '', lines: left }])}>Add row</button>
        <p className="sum">Planned from MAIN fabric <b className={main > issued ? 'bad-text' : ''}>{showNum(main)} of {showNum(issued)} pcs</b></p>
      </Form>
    </Modal>
  )
}

export const MakeLots = () => {
  const s = useData()
  const [open, setOpen] = useState<{ plan: string; line: number }>()
  const [labels, setLabels] = useState<LabelData[]>()
  const waiting = openLines(s).filter(x => x.p.type === 'MAIN')
  const current = waiting.find(x => x.p.id === open?.plan && x.i === open.line)
  return (
    <Page about="When cutting is done, write the real pieces of each lot. Every lot gets its number and barcode.">
      <Table rows={waiting} id={x => `${x.p.id}-${x.i}`} empty="Every cut plan has its lots." cols={[
        { label: 'Cut plan', cell: x => <><b>{x.p.id}</b><small>{showDate(x.p.date)}</small></> }, { label: 'Item code', cell: x => <Code x={x.line} /> },
        { label: 'Table', cell: x => <>{label(s, 'table', x.p.table)}<small>{x.p.person}</small></> }, { label: 'Planned', num: true, cell: x => <QtyView q={x.line.q} /> },
      ]} action={x => <button className="primary" onClick={() => setOpen({ plan: x.p.id, line: x.i })}>Make lots</button>} />
      <h2>Lots</h2>
      <LotTable rows={[...s.lots].reverse()} empty="No lot yet." extra={[{ label: 'Now at', cell: l => ({ ready: 'Waiting for Cutted 1', cutted1: 'Cutted 1', cutted2: 'Cutted 2', vendor: 'Sent to vendor' })[l.loc] }]} action={l => <button onClick={() => setLabels([lotLabel(s, l)])}>Label</button>} />
      {current && <LotForm plan={current.p.id} line={current.i} sku={current.line} onClose={() => setOpen(undefined)} onLabels={setLabels} />}
      {labels && <Labels labels={labels} onClose={() => setLabels(undefined)} />}
    </Page>
  )
}

const LotForm = ({ plan, line, sku, onClose, onLabels }: { plan: string; line: number; sku: SkuQty; onClose: () => void; onLabels: (l: LabelData[]) => void }) => {
  const s = useData()
  const [lots, setLots] = useState<{ q: Qty; shade: string }[]>([{ q: sku.q, shade: '' }])
  const cut = lots.reduce((n, l) => n + total(l.q), 0), planned = total(sku.q)
  const change = (i: number, patch: object) => setLots(lots.map((l, k) => k === i ? { ...l, ...patch } : l))
  const left = Object.fromEntries(Object.entries(sku.q).map(([k, n]) => [k, Math.max(0, n - lots.reduce((a, l) => a + (l.q[k] ?? 0), 0))]))
  return (
    <Modal title={`Make lots from ${plan}`} onClose={onClose} wide>
      <Form submit={`Make ${plural(lots.length, 'lot')} and ${lots.length === 1 ? 'barcode' : 'barcodes'}`} onSubmit={() => {
        const done = run(d => act.makeLots(d, plan, line, lots), ids => `${ids.join(', ')} made`)
        if (done) { onClose(); onLabels(done.result.map((code, i) => ({ code, lines: [`${codeOf(s, sku)} ${skuName(s, sku)}`, `${showNum(total(lots[i].q))} pcs`] }))) }
      }}>
        <p><b>{codeOf(s, sku)}</b> {skuName(s, sku)}</p>
        {lots.map((l, i) => (
          <fieldset key={i} className="line">
            <legend>Lot {i + 1}</legend>
            <Text label="Shade no" value={l.shade} onChange={shade => change(i, { shade })} />
            <QtyInput name="Pieces really cut" value={l.q} onChange={q => change(i, { q })} />
          </fieldset>
        ))}
        <div className="actions">
          <button type="button" onClick={() => setLots([...lots, { q: left, shade: lots.at(-1)!.shade }])}>Add lot</button>
          {lots.length > 1 && <button type="button" className="quiet" onClick={() => setLots(lots.slice(0, -1))}>Remove last</button>}
        </div>
        <p className="sum">Cut <b className={cut > planned ? 'bad-text' : ''}>{showNum(cut)}</b> of {showNum(planned)} planned pcs</p>
      </Form>
    </Modal>
  )
}

const LotTable = ({ rows, empty, action, extra = [] }: { rows: Lot[]; empty: string; action?: (l: Lot) => React.ReactNode; extra?: Col<Lot>[] }) => {
  const s = useData()
  return <Table rows={rows} id={l => l.id} empty={empty} action={action} cols={[
    { label: 'Lot', cell: l => <><b>{l.id}</b><small>{showDate(l.since)}</small></> }, { label: 'Item code', cell: l => <Code x={l} /> },
    { label: 'Cut by', cell: l => <>{l.person}, {label(s, 'table', l.table)}{l.shade && <small className="wrap">Shade {l.shade}</small>}</> }, { label: 'Qty', num: true, cell: l => <QtyView q={l.q} /> }, ...extra,
  ]} />
}

export const Cutted1 = () => {
  const s = useData()
  const [rack, setRack] = useState('')
  const take = (id: string) => run(d => act.moveLot(d, id, 'cutted1', rack), `${id.trim().toUpperCase()} is in Cutted 1, rack ${rack.toUpperCase()}`)
  return (
    <Page about="Store of cut fabric. Enter the rack, then scan the lots that you put there.">
      <div className="search"><Text label="Rack number" value={rack} onChange={setRack} hint="It stays the same for the next lots until you change it." /></div>
      <ScanBox label="Scan lot barcode to receive" hint="NK-00001" onScan={take} />
      <h2>Ready lots, not received</h2>
      <LotTable rows={s.lots.filter(l => l.loc === 'ready')} empty="Every ready lot is received." action={l => <button className="primary" onClick={() => take(l.id)}>Receive</button>} />
      <h2>In Cutted 1</h2>
      <LotTable rows={s.lots.filter(l => l.loc === 'cutted1')} empty="Cutted 1 is empty." extra={[{ label: 'Rack', cell: l => l.rack }]} />
    </Page>
  )
}

export const Cutted2 = () => {
  const s = useData()
  const take = (id: string) => run(d => act.moveLot(d, id, 'cutted2'), `${id.trim().toUpperCase()} is in Cutted 2`)
  return (
    <Page about="Lots that go to stitching vendors. Scan the lot when Cutted 1 gives it.">
      <ScanBox label="Scan lot barcode to take from Cutted 1" hint="NK-00001" onScan={take} />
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
        { label: 'Item code', cell: l => <Code x={l} /> }, { label: 'Qty', num: true, cell: l => <QtyView q={l.q} /> }, { label: 'In Cutted 2 since', cell: l => showDate(l.since) },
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
