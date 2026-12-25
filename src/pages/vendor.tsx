import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import * as act from '../domain/actions'
import { lineName, lineUnit, ORDER_NAME, toDispatch, total } from '../domain/logic'
import type { Order, Qty } from '../domain/types'
import { run, useData } from '../store'
import { atLeastZero, Form, Modal, QtyInput, QtyView, showDate, showNum, Text, ToastBox, zero } from '../ui/kit'

const SESSION = 'kalyani-vendor'
const STEPS = ['Accept', 'Process', 'Done', 'Dispatch']

/** Screens for outside vendors. A vendor sees only its own orders, and no rates. */
export const VendorApp = () => {
  const s = useData()
  const [id, setId] = useState(() => sessionStorage.getItem(SESSION) ?? '')
  const vendor = s.masters.vendor.find(v => v.id === id)
  useEffect(() => { document.title = 'Vendor login · Kalyani Production' }, [])
  const leave = () => { sessionStorage.removeItem(SESSION); setId('') }
  return (
    <div className="vendor">
      <header className="vendor-bar"><b>Kalyani</b><span>{vendor ? vendor.name : 'Vendor login'}</span>{vendor && <button onClick={leave}>Log out</button>}</header>
      <main>{vendor ? <Orders vendor={vendor.id} /> : <Login onLogin={v => { sessionStorage.setItem(SESSION, v); setId(v) }} />}</main>
      <ToastBox />
    </div>
  )
}

const Login = ({ onLogin }: { onLogin: (id: string) => void }) => {
  const s = useData()
  const [id, setId] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  return (
    <section className="login">
      <h1>Vendor login</h1>
      <Form submit="Log in" onSubmit={() => {
        // For the sample only. The real check must be on the server.
        const v = s.masters.vendor.find(x => x.id.toLowerCase() === id.trim().toLowerCase() && x.password === password)
        if (v) onLogin(v.id)
        else setError('Vendor ID or password is wrong.')
      }}>
        <Text label="Vendor ID" value={id} onChange={setId} />
        <Text label="Password" type="password" value={password} onChange={setPassword} />
        {error && <p className="note bad" role="alert">{error}</p>}
      </Form>
      <p className="hint">Sample logins: V001 material, V003 job work, V004 stitching. Password: demo</p>
      <p><Link to="/">Back to the office software</Link></p>
    </section>
  )
}

const Orders = ({ vendor }: { vendor: string }) => {
  const s = useData()
  const mine = s.orders.filter(o => o.vendor === vendor && o.status === 'sent' && o.vendorStatus !== 'rejected').reverse()
  const left = (o: Order) => o.lines.some((_, i) => total(toDispatch(o, i)) > 0)
  const open = mine.filter(left), done = mine.filter(o => !left(o))
  return (
    <>
      <h1>Your orders</h1>
      {!open.length && <p className="empty">You have no open order.</p>}
      {open.map(o => <Card key={o.id} o={o} vendor={vendor} />)}
      {done.length > 0 && <><h2>Fully dispatched</h2>{done.map(o => <Card key={o.id} o={o} vendor={vendor} />)}</>}
    </>
  )
}

const Card = ({ o, vendor }: { o: Order; vendor: string }) => {
  const s = useData()
  const [form, setForm] = useState<'reject' | number>()
  const [note, setNote] = useState('')
  const [q, setQ] = useState<Qty>({})
  const sent = o.dispatches.filter(d => total(d.q) > 0)
  const all = o.lines.every((_, i) => total(toDispatch(o, i)) <= 0)
  const reached = all ? 4 : { new: 0, rejected: 0, accepted: 1, process: 2, done: 3 }[o.vendorStatus]
  const set = (status: Order['vendorStatus'], text: string) => run(d => act.vendorStatus(d, vendor, o.id, status), text)
  const canSend = o.vendorStatus === 'process' || o.vendorStatus === 'done'
  return (
    <article className="vendor-card">
      <header><div><h2>{o.id}</h2><p>{ORDER_NAME[o.type]} of {showDate(o.date)}</p></div><p className="due">Due <b>{showDate(o.due)}</b></p></header>
      <ol className="track">{STEPS.map((name, i) => <li key={name} className={i < reached ? 'done' : ''} aria-current={i === reached - 1 ? 'step' : undefined}>{name}{i === 3 && !all && sent.length > 0 && ' (part)'}</li>)}</ol>
      {o.lines.map((l, i) => {
        const left = atLeastZero(toDispatch(o, i)), unit = lineUnit(s, o.type, l)
        return (
          <div key={i} className="vendor-line">
            <p><b>{lineName(s, o.type, l)}</b></p>
            <dl className="facts">
              <div><dt>Order</dt><dd><QtyView q={l.q} unit={unit} /></dd></div>
              <div><dt>Sent</dt><dd>{showNum(total(l.q) - total(toDispatch(o, i)))} {unit}</dd></div>
              <div><dt>Balance</dt><dd><QtyView q={left} unit={unit} /></dd></div>
            </dl>
            {canSend && total(left) > 0 && <button className="primary" onClick={() => { setQ(zero(l.q)); setForm(i) }}>Dispatch</button>}
          </div>
        )
      })}
      {sent.length > 0 && <details><summary>Dispatches ({sent.length})</summary><ul>{sent.map(d => <li key={d.id}>{showDate(d.date)}: {showNum(total(d.q))} {lineUnit(s, o.type, o.lines[d.line])}, {d.entered ? 'received at gate' : 'on the way'}</li>)}</ul></details>}
      <div className="actions">
        {o.vendorStatus === 'new' && <><button className="danger" onClick={() => setForm('reject')}>Reject</button><button className="primary" onClick={() => set('accepted', `${o.id} accepted`)}>Accept</button></>}
        {o.vendorStatus === 'accepted' && <button className="primary" onClick={() => set('process', 'Status is now Process')}>Start process</button>}
        {o.vendorStatus === 'process' && <button onClick={() => set('done', 'Status is now Done')}>Work done</button>}
      </div>
      {form === 'reject' && <Modal title={`Reject ${o.id}`} onClose={() => setForm(undefined)}>
        <Form submit="Reject order" onSubmit={() => { if (run(d => act.vendorStatus(d, vendor, o.id, 'rejected', note), `${o.id} rejected`)) setForm(undefined) }}><Text label="Why can you not do this order?" value={note} onChange={setNote} /></Form>
      </Modal>}
      {typeof form === 'number' && <Modal title={`Dispatch ${o.id}`} onClose={() => setForm(undefined)}>
        <Form submit="Save dispatch" onSubmit={() => { if (run(d => act.vendorDispatch(d, vendor, o.id, form, q), 'Dispatch saved')) setForm(undefined) }}>
          <p>{lineName(s, o.type, o.lines[form])}</p>
          <QtyInput name="Quantity you are sending" unit={lineUnit(s, o.type, o.lines[form])} value={q} max={atLeastZero(toDispatch(o, form))} onChange={setQ} />
          <button type="button" onClick={() => setQ(atLeastZero(toDispatch(o, form)))}>Fill full balance</button>
        </Form>
      </Modal>}
    </article>
  )
}
