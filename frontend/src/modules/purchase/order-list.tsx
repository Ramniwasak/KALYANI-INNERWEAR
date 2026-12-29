import { useState } from 'react'
import { run, useData } from '../../api/store'
import { DataTable, Table } from '../../components/DataTable'
import { Btn, Form, FormView, History, QtyView, Select, showDate, showNum, Status, useParam, vendorsOf } from '../../components/kit'
import * as act from '../../domain/actions'
import { days, lineName, lineUnit, ORDER_NAME, toReceive, total, unitOf, type Need } from '../../domain/logic'
import { label } from '../../domain/masters'
import type { FlowType, Order } from '../../domain/types'

const VENDOR_TYPE: Record<FlowType, string> = { raw: 'Raw material', job: 'Job work', stitch: 'Stitching', fg: 'Finished goods' }

const orderStatus = (o: Order): [string, 'wait' | 'bad' | 'plain' | 'good'] => {
  if (o.status === 'draft') return ['Needs approval', 'wait']
  if (o.status === 'destroyed') return ['Destroyed', 'bad']
  if (o.status === 'approved') return ['Approved, not sent', 'wait']
  return ({
    new: ['Vendor has not accepted', 'wait'], accepted: ['Vendor: Accept', 'plain'], process: ['Vendor: Process', 'plain'],
    done: ['Vendor: Done', 'good'], rejected: ['Vendor: Reject', 'bad'],
  } as const)[o.vendorStatus] as [string, 'wait' | 'bad' | 'plain' | 'good']
}
export const OrderStatus = ({ o }: { o: Order }) => { const [text, tone] = orderStatus(o); return <Status tone={tone}>{text}</Status> }

export const OrderTable = ({ type, empty }: { type: FlowType; empty: string }) => {
  const s = useData()
  const [open, setOpen] = useParam('open')
  const balance = (o: Order) => o.lines.reduce((n, _, i) => n + Math.max(0, total(toReceive(s, o, i))), 0)
  const orders = s.orders.filter(o => o.type === type).reverse()
  const current = orders.find(o => o.id === open)
  return (
    <>
      <DataTable name={ORDER_NAME[type]} rows={orders} id={o => o.id} empty={empty} onOpen={o => setOpen(o.id)} cols={[
        { label: ORDER_NAME[type], val: o => o.id }, { label: 'Date', val: o => o.date, date: true },
        { label: 'Vendor', val: o => label(s, 'vendor', o.vendor), filter: true },
        { label: type === 'stitch' ? 'LOTs' : 'Goods', val: o => o.lines.map(l => lineName(s, type, l)).join(', '), cell: o => o.lines.map((l, i) => <div key={i}>{lineName(s, type, l)}</div>) },
        { label: 'Ordered', num: true, val: o => o.lines.reduce((n, l) => n + total(l.q), 0), cell: o => o.lines.map((l, i) => <div key={i} className="nowrap">{showNum(total(l.q))} {lineUnit(s, type, l)}</div>) },
        { label: 'Balance', num: true, val: balance, cell: o => o.lines.map((_, i) => <div key={i} className="nowrap">{showNum(Math.max(0, total(toReceive(s, o, i))))}</div>) },
        { label: 'Due', val: o => o.due, cell: o => {
          const late = o.status === 'sent' && balance(o) > 0 ? days(o.due, act.today()) : 0
          return <><span className="nowrap">{showDate(o.due)}</span>{late > 0 && <small className="bad-text">{late} days late</small>}</>
        } },
        { label: 'Status', filter: true, val: o => orderStatus(o)[0], cell: o => <OrderStatus o={o} /> },
      ]} />
      {current && <OrderDetail o={current} onClose={() => setOpen('')} />}
    </>
  )
}

const OrderDetail = ({ o, onClose }: { o: Order; onClose: () => void }) => {
  const s = useData()
  const [vendor, setVendor] = useState('')
  const sent = o.dispatches.filter(d => total(d.q) > 0)
  const issued = s.issues.filter(i => i.ref === o.id)
  return (
    <FormView title={`${ORDER_NAME[o.type]} ${o.id}`} onClose={onClose}>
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
        <Btn kind="danger" onClick={() => run(d => act.decidePO(d, o.id, 'destroyed'), `${o.id} destroyed`)}>Destroy P.O.</Btn>
        <Btn kind="primary" onClick={() => run(d => act.decidePO(d, o.id, 'approved'), `${o.id} approved`)}>Approve</Btn>
      </div>}
      {o.status === 'approved' && <div className="form-end"><Btn kind="primary" onClick={() => run(d => act.decidePO(d, o.id, 'sent'), `${o.id} sent. The vendor sees it in the vendor login.`)}>Send to vendor</Btn></div>}
      {o.vendorStatus === 'rejected' && <Form submit="Give to this vendor" onSubmit={() => run(d => act.changeVendor(d, o.id, vendor), `${o.id} given to another vendor`)}>
        <Select label="New vendor" value={vendor} onChange={setVendor} options={vendorsOf(s, VENDOR_TYPE[o.type]).filter(v => v.id !== o.vendor)} />
      </Form>}
      <History id={o.id} />
    </FormView>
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
