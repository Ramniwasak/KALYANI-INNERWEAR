import { useState } from 'react'
import * as act from '../domain/actions'
import { days, lineName, lineUnit, loose, materialForJob, ORDER_NAME, toDispatch, toReceive, total, unitOf, type Need } from '../domain/logic'
import { label } from '../domain/masters'
import type { FlowType, Order, Qty } from '../domain/types'
import { run, useData } from '../store'
import { atLeastZero, Form, Modal, Num, Page, QtyInput, QtyView, Select, showDate, showNum, SkuPicker, Status, Table, Text, vendorsOf } from '../ui/kit'

const VENDOR_TYPE: Record<FlowType, string> = { raw: 'Raw material', job: 'Job work', stitch: 'Stitching', fg: 'Finished goods' }

export const OrderStatus = ({ o }: { o: Order }) => {
  if (o.status === 'draft') return <Status tone="wait">Needs approval</Status>
  if (o.status === 'destroyed') return <Status tone="bad">Destroyed</Status>
  if (o.status === 'approved') return <Status tone="wait">Approved, not sent</Status>
  const [text, tone] = ({
    new: ['Vendor has not accepted', 'wait'], accepted: ['Vendor: Accept', 'plain'], process: ['Vendor: Process', 'plain'],
    done: ['Vendor: Done', 'good'], rejected: ['Vendor: Reject', 'bad'],
  } as const)[o.vendorStatus]
  return <Status tone={tone}>{text}</Status>
}

const OrderTable = ({ type, empty }: { type: FlowType; empty: string }) => {
  const s = useData()
  const [open, setOpen] = useState<string>()
  const orders = s.orders.filter(o => o.type === type).reverse()
  const current = orders.find(o => o.id === open)
  return (
    <>
      <Table rows={orders} id={o => o.id} empty={empty} cols={[
        { label: ORDER_NAME[type], cell: o => <><b>{o.id}</b><small>{showDate(o.date)}</small></> },
        { label: 'Vendor', cell: o => label(s, 'vendor', o.vendor) },
        { label: type === 'stitch' ? 'Lots' : 'Goods', cell: o => o.lines.map((l, i) => <div key={i}>{lineName(s, type, l)}</div>) },
        { label: 'Ordered', num: true, cell: o => o.lines.map((l, i) => <div key={i} className="nowrap">{showNum(total(l.q))} {lineUnit(s, type, l)}</div>) },
        { label: 'Balance', num: true, cell: o => o.lines.map((_, i) => <div key={i} className="nowrap">{showNum(Math.max(0, total(toReceive(s, o, i))))}</div>) },
        { label: 'Due', cell: o => {
          const late = o.status === 'sent' && o.lines.some((_, i) => total(toReceive(s, o, i)) > 0) ? days(o.due, act.today()) : 0
          return <><span className="nowrap">{showDate(o.due)}</span>{late > 0 && <small className="bad-text">{late} days late</small>}</>
        } },
        { label: 'Status', cell: o => <OrderStatus o={o} /> },
      ]} action={o => <button onClick={() => setOpen(o.id)}>Open</button>} />
      {current && <OrderDetail o={current} onClose={() => setOpen(undefined)} />}
    </>
  )
}

const OrderDetail = ({ o, onClose }: { o: Order; onClose: () => void }) => {
  const s = useData()
  const [vendor, setVendor] = useState('')
  const sent = o.dispatches.filter(d => total(d.q) > 0)
  const issued = s.issues.filter(i => i.ref === o.id)
  return (
    <Modal title={`${ORDER_NAME[o.type]} ${o.id}`} onClose={onClose} wide>
      <dl className="facts">
        <div><dt>Vendor</dt><dd>{label(s, 'vendor', o.vendor)} ({o.vendor})</dd></div>
        <div><dt>Date</dt><dd>{showDate(o.date)}</dd></div>
        <div><dt>Due</dt><dd>{showDate(o.due)}</dd></div>
        {o.terms && <div><dt>Terms</dt><dd>{label(s, 'terms', o.terms)}</dd></div>}
        {o.challanNo && <div><dt>Challan</dt><dd>{o.challanNo}</dd></div>}
        <div><dt>Status</dt><dd><OrderStatus o={o} /></dd></div>
      </dl>
      {o.vendorNote && <p className="note">Vendor's note: {o.vendorNote}</p>}
      <Table rows={o.lines.map((l, i) => ({ l, i }))} id={x => String(x.i)} empty="" cols={[
        { label: 'Goods', cell: ({ l }) => <>{lineName(s, o.type, l)}{l.article && <small>For {label(s, 'article', l.article)}</small>}</> },
        { label: 'Ordered', num: true, cell: ({ l }) => <QtyView q={l.q} unit={lineUnit(s, o.type, l)} /> },
        { label: 'Rate', num: true, cell: ({ l }) => showNum(l.rate) },
        { label: 'Received', num: true, cell: ({ l, i }) => showNum(total(l.q) - total(toReceive(s, o, i))) },
        { label: 'Balance', num: true, cell: ({ i }) => showNum(Math.max(0, total(toReceive(s, o, i)))) },
      ]} />
      {issued.length > 0 && <><h3>Material sent on {o.challanNo}</h3><Table rows={issued} id={i => i.id} empty="" cols={[
        { label: 'Material', cell: i => label(s, 'item', i.item) }, { label: 'Qty', num: true, cell: i => `${showNum(i.qty)} ${unitOf(s, i.item)}` },
      ]} /></>}
      {sent.length > 0 && <><h3>Dispatches</h3><Table rows={sent} id={d => d.id} empty="" cols={[
        { label: 'Date', cell: d => showDate(d.date) }, { label: 'Goods', cell: d => lineName(s, o.type, o.lines[d.line]) },
        { label: 'Qty', num: true, cell: d => showNum(total(d.q)) },
        { label: 'Status', cell: d => d.entered ? <Status tone="good">Gate entry made</Status> : <Status tone="wait">On the way</Status> },
      ]} /></>}
      {o.status === 'draft' && <div className="form-end">
        <button className="danger" onClick={() => run(d => act.decidePO(d, o.id, 'destroyed'), `${o.id} destroyed`)}>Destroy P.O.</button>
        <button className="primary" onClick={() => run(d => act.decidePO(d, o.id, 'approved'), `${o.id} approved`)}>Approve</button>
      </div>}
      {o.status === 'approved' && <div className="form-end"><button className="primary" onClick={() => run(d => act.decidePO(d, o.id, 'sent'), `${o.id} sent. The vendor sees it in the vendor login.`)}>Send to vendor</button></div>}
      {o.vendorStatus === 'rejected' && <Form submit="Give to this vendor" onSubmit={() => run(d => act.changeVendor(d, o.id, vendor), `${o.id} given to another vendor`)}>
        <Select label="New vendor" value={vendor} onChange={setVendor} options={vendorsOf(s, VENDOR_TYPE[o.type]).filter(v => v.id !== o.vendor)} />
      </Form>}
    </Modal>
  )
}

const blankLine = () => ({ key: Math.random(), item: '', article: '', qty: '', rate: '' })

export const PurchaseOrders = () => {
  const [adding, setAdding] = useState(false)
  return (
    <Page about="Make the P.O., approve or destroy it, then send it to the vendor." action={<button className="primary" onClick={() => setAdding(true)}>New P.O.</button>}>
      <OrderTable type="raw" empty="No P.O. yet. Make the first one with New P.O." />
      {adding && <NewPO onClose={() => setAdding(false)} />}
    </Page>
  )
}

const NewPO = ({ onClose }: { onClose: () => void }) => {
  const s = useData()
  const [head, setHead] = useState({ vendor: '', due: '', terms: '' })
  const [lines, setLines] = useState([blankLine()])
  const rateOf = (vendor: string, item: string) => s.masters.vendorRate.find(r => r.vendor === vendor && r.item === item)?.rate ?? ''
  const change = (key: number, patch: Partial<ReturnType<typeof blankLine>>) => setLines(ls => ls.map(l => l.key === key ? { ...l, ...patch } : l))
  const value = lines.reduce((n, l) => n + Number(l.qty) * Number(l.rate), 0)
  return (
    <Modal title="New P.O." onClose={onClose} wide>
      <Form submit="Save P.O." onSubmit={() => {
        if (run(d => act.createPO(d, { ...head, lines: lines.map(l => ({ item: l.item, article: l.article, qty: Number(l.qty), rate: Number(l.rate) })) }), id => `${id} saved. It needs approval.`)) onClose()
      }}>
        <div className="grid">
          <Select label="Vendor" value={head.vendor} options={vendorsOf(s, 'Raw material')} onChange={vendor => { setHead({ ...head, vendor }); setLines(ls => ls.map(l => ({ ...l, rate: rateOf(vendor, l.item) || l.rate }))) }} />
          <Text label="Due date" type="date" value={head.due} onChange={due => setHead({ ...head, due })} />
          <Select label="Terms (optional)" value={head.terms} onChange={terms => setHead({ ...head, terms })} options={s.masters.terms} />
        </div>
        {lines.map((l, i) => (
          <fieldset key={l.key} className="line">
            <legend>Material {i + 1}</legend>
            <Select label="Material" value={l.item} onChange={item => change(l.key, { item, rate: rateOf(head.vendor, item) || l.rate })} options={s.masters.item} />
            <Select label="For article" value={l.article} onChange={article => change(l.key, { article })} options={s.masters.article} />
            <Num label="Qty" unit={unitOf(s, l.item)} value={l.qty} onChange={qty => change(l.key, { qty })} />
            <Num label="Rate" value={l.rate} onChange={rate => change(l.key, { rate })} />
            {lines.length > 1 && <button type="button" className="quiet" onClick={() => setLines(ls => ls.filter(x => x.key !== l.key))}>Remove</button>}
          </fieldset>
        ))}
        <button type="button" onClick={() => setLines([...lines, blankLine()])}>Add material</button>
        <p className="sum">P.O. value <b>₹ {showNum(value)}</b></p>
      </Form>
    </Modal>
  )
}

export const Needs = ({ needs }: { needs: Need[] }) => {
  const s = useData()
  return <Table rows={needs} id={n => n.item} empty="" cols={[
    { label: 'Material', cell: n => label(s, 'item', n.item) },
    { label: 'Needed', num: true, cell: n => `${showNum(n.qty)} ${unitOf(s, n.item)}` },
    { label: 'In stock', num: true, cell: n => <span className={n.stock < n.qty ? 'bad-text' : ''}>{showNum(n.stock)}{n.stock < n.qty && ` (short ${showNum(n.qty - n.stock)})`}</span> },
    { label: 'Collect from', cell: n => n.bins || 'No stock' },
  ]} />
}

export const JobWork = () => {
  const [adding, setAdding] = useState(false)
  return (
    <Page about="Send grey or white fabric for colouring. It comes back through gate entry, MR and QC, and gets a new roll ID." action={<button className="primary" onClick={() => setAdding(true)}>New order</button>}>
      <OrderTable type="job" empty="No subcontracting order yet." />
      {adding && <NewJob onClose={() => setAdding(false)} />}
    </Page>
  )
}

const NewJob = ({ onClose }: { onClose: () => void }) => {
  const s = useData()
  const [a, setA] = useState({ vendor: '', due: '', item: '', qty: '', rate: '' })
  const rateOf = (vendor: string, item: string) => s.masters.jobRate.find(r => r.vendor === vendor && r.item === item)?.rate
  const outputs = s.masters.item.filter(i => s.masters.bomJob.some(b => b.output === i.id))
  const needs = a.item && Number(a.qty) > 0 ? materialForJob(s, a.item, Number(a.qty)) : []
  return (
    <Modal title="New subcontracting order" onClose={onClose} wide>
      <Form submit="Issue material to vendor" onSubmit={() => {
        if (run(d => act.createJob(d, { ...a, qty: Number(a.qty), rate: Number(a.rate) }), id => `${id} made and material issued`)) onClose()
      }}>
        <div className="grid">
          <Select label="Vendor" value={a.vendor} onChange={vendor => setA({ ...a, vendor, rate: rateOf(vendor, a.item) ?? a.rate })} options={vendorsOf(s, 'Job work')} />
          <Text label="Due date" type="date" value={a.due} onChange={due => setA({ ...a, due })} />
          <Select label="Item you want back" value={a.item} onChange={item => setA({ ...a, item, rate: rateOf(a.vendor, item) ?? a.rate })} options={outputs} hint="Items that have a subcontracting BOM (M12)" />
          <Num label="Qty" unit={unitOf(s, a.item)} value={a.qty} onChange={qty => setA({ ...a, qty })} />
          <Num label="Rate" value={a.rate} onChange={rate => setA({ ...a, rate })} />
        </div>
        {needs.length > 0 && <><h3>Material to send, from BOM</h3><Needs needs={needs} /></>}
      </Form>
    </Modal>
  )
}

export const Stitching = () => (
  <Page about="Lots with the stitching vendors. A new order starts from Material order.">
    <OrderTable type="stitch" empty="No lot is sent to a vendor yet. Start from Material order." />
  </Page>
)

export const FgPurchase = () => {
  const [adding, setAdding] = useState(false)
  return (
    <Page about="Imported finished goods. After QC they go to the unpack store, then branding." action={<button className="primary" onClick={() => setAdding(true)}>New FG purchase</button>}>
      <OrderTable type="fg" empty="No FG purchase yet." />
      {adding && <NewFg onClose={() => setAdding(false)} />}
    </Page>
  )
}

const NewFg = ({ onClose }: { onClose: () => void }) => {
  const s = useData()
  const [a, setA] = useState({ vendor: '', due: '', rate: '' })
  const [sku, setSku] = useState({ article: '', colour: '', cup: '' })
  const [q, setQ] = useState<Qty>({})
  return (
    <Modal title="New FG purchase" onClose={onClose} wide>
      <Form submit="Save FG purchase" onSubmit={() => {
        if (run(d => act.createFgPurchase(d, { ...a, ...sku, q, rate: Number(a.rate) }), id => `${id} saved and sent to the vendor`)) onClose()
      }}>
        <div className="grid">
          <Select label="Vendor" value={a.vendor} onChange={vendor => setA({ ...a, vendor })} options={vendorsOf(s, 'Finished goods')} />
          <Text label="Due date" type="date" value={a.due} onChange={due => setA({ ...a, due })} />
          <Num label="Rate for 1 piece" value={a.rate} onChange={rate => setA({ ...a, rate })} />
          <SkuPicker value={sku} onChange={v => {
            if (v.article !== sku.article) setQ(Object.fromEntries((s.masters.article.find(x => x.id === v.article)?.sizes ?? '').split(',').filter(Boolean).map(k => [k, 0])))
            setSku(v)
          }} />
        </div>
        {sku.article && <QtyInput name="Pieces of each size" value={q} onChange={setQ} />}
      </Form>
    </Modal>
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
    <Modal title="Gate entry without vendor dispatch" onClose={onClose} wide>
      <Form submit="Save gate entry" disabled={!at} onSubmit={() => {
        if (at && run(d => act.gateDirect(d, at.o.id, at.i, q, challan), id => `Gate entry ${id} saved`)) onClose()
      }}>
        <Select label="Order" value={key} options={open.map(x => ({ id: `${x.o.id}|${x.i}`, name: `${x.o.id} · ${label(s, 'vendor', x.o.vendor)} · ${lineName(s, x.o.type, x.l)}` }))}
          onChange={k => { setKey(k); const x = open.find(y => `${y.o.id}|${y.i}` === k); if (x) setQ(Object.fromEntries(Object.keys(x.left).map(z => [z, 0]))) }} />
        {at && <><Text label="Vendor's challan number" value={challan} onChange={setChallan} /><QtyInput name="Quantity" unit={lineUnit(s, at.o.type, at.l)} value={q} max={at.left} onChange={setQ} /></>}
      </Form>
    </Modal>
  )
}
