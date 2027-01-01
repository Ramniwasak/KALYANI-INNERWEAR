import { RefreshCw } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { say } from '../../api/store'
import { Btn, Empty, Form, Loading, Num, PopUp, showDate, showNum, Status, Text } from '../../components/kit'
import { balanceOf, inParts, showMoney, withColour, type VendorStatus } from '../../domain/po'
import { api, why, type Vendor } from '../../login/server'

/** The orders of the vendor who is logged in (backend/purchase/vendor.py). */
interface Line { line: number; itemName: string; colour: string; technicalName: string; gsm: string; width: string; unit: string; remarks: string; qty: string; dispatched: string; rate: string; gst: string; amount: string }
interface MyOrder { id: string; date: string; delivery: string; remarks: string; terms: string; vendorStatus: VendorStatus; vendorNote: string; vendorStatusBy: string; vendorStatusOn: string; savedOn: string; subTotal: string; gstAmt: string; freight: string; netTotal: string; lines: Line[] }

const STEPS: VendorStatus[] = ['Accept', 'Process', 'Done', 'Dispatch']
const GROUPS: { name: string; about: string; has: (o: MyOrder) => boolean }[] = [
  { name: 'New orders', about: 'Accept or reject', has: o => o.vendorStatus === '' },
  { name: 'In work', about: 'Accepted, not fully sent', has: o => ['Accept', 'Process', 'Done'].includes(o.vendorStatus) },
  { name: 'Fully sent', about: 'Nothing left to send', has: o => o.vendorStatus === 'Dispatch' },
  { name: 'Rejected', about: '', has: o => o.vendorStatus === 'Reject' },
]
const num = (text: string) => Number(text).toLocaleString('en-IN', { maximumFractionDigits: 3 })
const num4 = (text: string) => Number(text).toLocaleString('en-IN', { maximumFractionDigits: 4 })
const lateDays = (o: MyOrder) => {
  if (!o.delivery || o.vendorStatus === 'Dispatch' || o.vendorStatus === 'Reject') return 0
  const today = new Date().toLocaleDateString('sv-SE')
  return Math.max(0, Math.round((Date.parse(today) - Date.parse(o.delivery)) / 86_400_000))
}

export const VendorOrders = ({ vendor }: { vendor: Vendor }) => {
  const [orders, setOrders] = useState<MyOrder[]>()
  const [error, setError] = useState('')
  const load = useCallback(async () => { try { setOrders((await api<{ orders: MyOrder[] }>('vendor/orders')).orders); setError('') } catch (e) { setError(why(e)) } }, [])
  useEffect(() => {
    load()
    const again = () => { if (!document.hidden) load() }
    // Others of the same vendor work on the same orders, so what they do shows within a minute
    const timer = setInterval(again, 60_000)
    document.addEventListener('visibilitychange', again)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', again) }
  }, [load])
  const step = async (o: MyOrder, what: string, text: string, more = {}) => {
    try {
      const next = await api<MyOrder>(`vendor/orders/${what}`, 'POST', { id: o.id, savedOn: o.savedOn, ...more })
      setOrders(all => all?.map(x => (x.id === next.id ? next : x)))
      say(text)
      return true
    } catch (e) { say(why(e), true); load(); return false }
  }
  return <>
    <div className="vendor-head"><h1>Your orders</h1><Btn icon={<RefreshCw size={16} />} onClick={load}>Refresh</Btn></div>
    {error && <p className="note bad" role="alert">{error}</p>}
    {!orders && !error && <Loading />}
    {orders && <>
      <ul className="vendor-count">{GROUPS.slice(0, 3).map(g => <li key={g.name}><b>{showNum(orders.filter(g.has).length)}</b><span>{g.name}</span><small>{g.about}</small></li>)}</ul>
      {!orders.length && <Empty>{vendor.work === 'Raw material' ? 'You have no order now. A new order from Kalyani shows here.' : `Orders for ${vendor.work.toLowerCase()} do not come here yet. Kalyani will tell you.`}</Empty>}
      {GROUPS.map(g => { const some = orders.filter(g.has); return some.length > 0 && <section key={g.name}><h2>{g.name}</h2>{some.map(o => <Card key={o.id} o={o} step={step} />)}</section> })}
    </>}
  </>
}

const Card = ({ o, step }: { o: MyOrder; step: (o: MyOrder, what: string, text: string, more?: object) => Promise<boolean> }) => {
  const [form, setForm] = useState<'reject' | 'dispatch'>()
  const [note, setNote] = useState('')
  const [qty, setQty] = useState<Record<number, string>>({})
  const [busy, setBusy] = useState(false)
  const at = STEPS.indexOf(o.vendorStatus), part = inParts(o.lines), late = lateDays(o)
  const go = async (what: string, text: string, more?: object) => {
    setBusy(true)
    if (await step(o, what, text, more)) setForm(undefined)
    setBusy(false)
  }
  const left = o.lines.filter(l => balanceOf(l) !== '0')
  return (
    <article className="vendor-card">
      <header><div><h3>{o.id}</h3><p>Order of {showDate(o.date)}</p></div>{o.delivery && <p className="due">Delivery <b>{showDate(o.delivery)}</b>{late > 0 && <span className="bad-text"> {late} {late === 1 ? 'day' : 'days'} late</span>}</p>}</header>
      {o.vendorStatus === 'Reject' ? <p><Status tone="bad">Rejected</Status> {o.vendorNote}</p>
        : <ol className="track">{STEPS.map((name, i) => <li key={name} className={i <= at ? 'done' : ''} aria-current={i === at ? 'step' : undefined}>{name}{name === 'Dispatch' && part && ' (part)'}</li>)}</ol>}
      {o.vendorStatusBy && <p className="hint">Last change by {o.vendorStatusBy}, {new Date(o.vendorStatusOn).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</p>}
      <div className="table-wrap"><table>
        <thead><tr><th>Item</th><th className="num">Order</th><th className="num">Price</th><th className="num">Amount</th>{at >= 0 && <><th className="num">Sent</th><th className="num">Balance</th></>}</tr></thead>
        <tbody>{o.lines.map(l => <tr key={l.line}>
          <td data-label="Item"><div><b>{withColour(l.itemName, l.colour)}</b><small className="wrap">{[l.technicalName, l.gsm && `GSM ${l.gsm}`, l.width && `Width ${l.width}`, l.remarks].filter(Boolean).join(', ')}</small></div></td>
          <td data-label="Order" className="num">{num(l.qty)} {l.unit}</td><td data-label="Price" className="num">₹ {num4(l.rate)}</td><td data-label="Amount" className="num">₹ {showMoney(l.amount)}</td>
          {at >= 0 && <><td data-label="Sent" className="num">{num(l.dispatched)} {l.unit}</td><td data-label="Balance" className="num">{num(balanceOf(l))} {l.unit}</td></>}
        </tr>)}</tbody>
      </table></div>
      <p className="vendor-line vendor-total"><span>{[`Amount ₹ ${showMoney(o.subTotal)}`, `GST ₹ ${showMoney(o.gstAmt)}`, Number(o.freight) > 0 && `Freight ₹ ${showMoney(o.freight)}`].filter(Boolean).join(' + ')}</span><b>Total ₹ {showMoney(o.netTotal)}</b></p>
      {o.remarks && <p className="vendor-line">Remarks: {o.remarks}</p>}
      {o.terms && <details><summary>Terms and conditions</summary><p className="po-terms">{o.terms}</p></details>}
      <div className="actions">
        {o.vendorStatus === '' && <><Btn kind="danger" disabled={busy} onClick={() => setForm('reject')}>Reject</Btn><Btn kind="primary" disabled={busy} onClick={() => go('accept', `${o.id} is accepted`)}>Accept</Btn></>}
        {o.vendorStatus === 'Accept' && <Btn kind="primary" disabled={busy} onClick={() => go('process', 'Status is now Process')}>Start process</Btn>}
        {o.vendorStatus === 'Process' && <Btn disabled={busy} onClick={() => go('done', 'Status is now Done')}>Work done</Btn>}
        {(o.vendorStatus === 'Process' || o.vendorStatus === 'Done') && <Btn kind="primary" disabled={busy} onClick={() => { setQty({}); setForm('dispatch') }}>Dispatch</Btn>}
      </div>
      {form === 'reject' && <PopUp title={`Reject ${o.id}?`} onClose={() => setForm(undefined)}>
        <Form submit="Reject order" disabled={busy} onSubmit={() => go('reject', `${o.id} is rejected`, { note })}><Text label="Why can you not do this order?" value={note} onChange={setNote} auto /></Form>
      </PopUp>}
      {form === 'dispatch' && <PopUp title={`Dispatch ${o.id}`} onClose={() => setForm(undefined)}>
        <Form submit="Save dispatch" disabled={busy} onSubmit={() => go('dispatch', 'Dispatch is saved', { lines: left.map(l => ({ line: l.line, dispatched: l.dispatched, qty: qty[l.line] ?? '' })) })}>
          <p>Type what you send now. You can send the rest later.</p>
          {left.map(l => <Num key={l.line} label={withColour(l.itemName, l.colour)} unit={l.unit} value={qty[l.line] ?? ''} onChange={v => setQty({ ...qty, [l.line]: v })} hint={`Balance ${num(balanceOf(l))} ${l.unit}`} />)}
          <Btn onClick={() => setQty(Object.fromEntries(left.map(l => [l.line, balanceOf(l)])))}>Fill full balance</Btn>
        </Form>
      </PopUp>}
    </article>
  )
}
