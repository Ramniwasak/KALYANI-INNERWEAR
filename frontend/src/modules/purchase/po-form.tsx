import Autocomplete, { createFilterOptions } from '@mui/material/Autocomplete'
import IconButton from '@mui/material/IconButton'
import OutlinedInput from '@mui/material/OutlinedInput'
import TextField from '@mui/material/TextField'
import { Plus, Trash2 } from 'lucide-react'
import { useMemo, useState, type KeyboardEvent } from 'react'
import { load } from '../../api/live'
import { say, saved } from '../../api/store'
import { Btn, Empty, Field, Form, FormView, Num, PopUp, Section, Select, Text } from '../../components/kit'
import { today } from '../../domain/actions'
import { amountOf, oneDate, startRate, qtyByUnit, showPaisa, totalsOf, withColour, type Po, type PoItem, type PoLists, type TypedLine } from '../../domain/po'
import { api, why } from '../../login/server'
import { useFormKey } from '../store/common'
import { ItemPicker } from './item-picker'

// A long article master would make the list slow, so it shows the first ones and asks for more letters.
const matchText = createFilterOptions<string>({ limit: 60 })
const showRate = (rate: string) => Number(rate).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 4 })
const detail = (i: PoItem) => [i.id, i.technicalName, i.category, i.gsm && `GSM ${i.gsm}`, i.width && `Width ${i.width}`].filter(Boolean).join(' · ')

/** Makes a new PO, or changes one that still needs approval. */
export const PoForm = ({ order, orders, lists, onClose, onDone }: { order?: Po; orders: Po[]; lists: PoLists; onClose: () => void; onDone: (o: Po) => void }) => {
  const [v, setV] = useState({ date: order?.date ?? today(), vendor: order?.vendor ?? '', delivery: oneDate(order?.lines ?? []), remarks: order?.remarks ?? '', terms: order?.terms ?? '', freight: order && Number(order.freight) ? order.freight : '' })
  const [lines, setLines] = useState<TypedLine[]>(() => (order?.lines ?? []).map(l => ({ key: Math.random(), item: l.item, article: l.article, qty: l.qty, rate: l.rate, gst: l.gst, remarks: l.remarks, delivery: l.delivery })))
  const [picking, setPicking] = useState(false)
  const [rating, setRating] = useState<TypedLine>()
  const [busy, setBusy] = useState(false)
  const form = useFormKey() // when the answer gets lost on the way and Save is pressed again, the PO is not made twice
  const p = (key: keyof typeof v) => ({ value: v[key], onChange: (x: string) => setV(old => ({ ...old, [key]: x })) })
  const byId = useMemo(() => new Map(lists.items.map(i => [i.id, i])), [lists.items])
  const vendors = order && !lists.vendors.some(x => x.id === order.vendor) ? [...lists.vendors, { id: order.vendor, name: order.vendorName }] : lists.vendors
  const earlier = useMemo(() => [...new Set(orders.map(o => o.terms).filter(Boolean))].slice(0, 20), [orders])
  const change = (key: number, patch: Partial<TypedLine>) => setLines(ls => ls.map(l => (l.key === key ? { ...l, ...patch } : l)))
  // Not from the PO that is open here: its rate may be the one to correct
  const others = useMemo(() => orders.filter(o => o.id !== order?.id), [orders, order?.id])
  const rateOf = (vendor: string, item: string) => startRate(lists.prices, others, vendor, item)
  const addItems = (items: PoItem[]) => {
    const fresh = items.map((i): TypedLine => ({ key: Math.random(), item: i.id, article: '', qty: '', rate: rateOf(v.vendor, i.id), gst: i.gst, remarks: '', delivery: v.delivery }))
    setLines(ls => [...ls, ...fresh])
    setPicking(false)
    const at = lines.length + 1
    setTimeout(() => document.querySelector<HTMLInputElement>(`[aria-label="Qty, line ${at}"]`)?.focus(), 250) // after the window has closed
  }
  /** Items that had the date for all, or none, get the new one. A date typed for one item stays. */
  const pickDate = (delivery: string) => {
    setV(old => ({ ...old, delivery }))
    setLines(ls => ls.map(l => (!l.delivery || l.delivery === v.delivery ? { ...l, delivery } : l)))
  }
  const pickVendor = (vendor: string) => {
    setV(old => ({ ...old, vendor }))
    // A rate that came by itself belongs to the vendor of before. A typed one stays, unless the new vendor has a price
    setLines(ls => ls.map(l => (!l.rate || lists.prices[vendor]?.[l.item] || l.rate === rateOf(v.vendor, l.item) ? { ...l, rate: rateOf(vendor, l.item) } : l)))
  }
  const sum = totalsOf(lines, v.freight)

  const save = async () => {
    setBusy(true)
    try {
      const made = await api<Po>('orders', 'POST', { ...v, form, id: order?.id ?? '', savedOn: order?.savedOn, lines: lines.map(({ key: _, ...l }) => l) })
      say(order ? `${made.id} is saved` : `${made.id} is saved. It needs approval.`)
      saved()
      onDone(made)
    } catch (e) { say(why(e), true); setBusy(false); load('orders') }
  }
  // Enter in a box must not save a PO that is only half typed.
  const noEnter = (e: KeyboardEvent) => { if (e.key === 'Enter' && (e.target instanceof HTMLInputElement || (e.target as HTMLElement).role === 'combobox')) e.preventDefault() }
  const box = (l: TypedLine, n: number, key: 'qty' | 'remarks', name: string) => (
    <OutlinedInput size="small" fullWidth type={key === 'remarks' ? 'text' : 'number'} autoComplete="off" value={l[key]} onChange={e => change(l.key, { [key]: e.target.value })}
      slotProps={{ input: { 'aria-label': `${name}, line ${n}`, ...(key !== 'remarks' && { inputMode: 'decimal', min: 0, step: 'any' }) } }} />
  )
  return (
    <FormView title={order ? `Update ${order.id}` : 'New Purchase order'} onClose={onClose}>
      <div className="po-form" onKeyDown={noEnter}><Form submit="Save" busy={busy} onSubmit={save}>
        <Section title="Order"><div className="grid">
          <Text label="Order Date" need type="date" {...p('date')} />
          <Select label="Party Name" need value={v.vendor} onChange={pickVendor} options={vendors} hint={vendors.length ? undefined : 'No vendor with the work "Raw material" yet. Add one in Masters > Vendor.'} />
          <Text label="Delivery Date for all items" type="date" value={v.delivery} onChange={pickDate} hint="One item can have another date, in its line." />
          <Text label="Po Remarks" {...p('remarks')} />
        </div></Section>
        <Section title="Items">
        {lines.length > 0 && <div className="po-lines" role="group" aria-label="Items"><table>
          <thead><tr><th>No</th><th className="po-item">Item</th><th className="po-article">For Article</th><th className="num">Qty</th><th>Unit</th><th className="num">Rate</th><th className="num">Gst(%)</th><th className="num">Amount</th><th>Delivery Date</th><th>Item Remarks</th><th><span className="sr">Remove</span></th></tr></thead>
          <tbody>{lines.map((l, i) => {
            const item = byId.get(l.item), n = i + 1, asked = lists.prices[v.vendor]?.[l.item], old = order?.lines.find(x => x.item === l.item)
            const name = item ? withColour(item.name, item.colour) : old ? withColour(old.itemName, old.colour) : l.item
            return <tr key={l.key}>
              <td>{n}</td>
              <td className="po-item" data-label="Item">
                <div><b>{name}</b>{item && <small>{detail(item)}</small>}</div>
              </td>
              <td className="po-article" data-label="For Article">
                <Autocomplete options={lists.articles} value={l.article || null} size="small" className={l.article ? 'has-article' : ''} forcePopupIcon={!l.article} slotProps={{ popper: { style: { width: 280 } } }} filterOptions={matchText} onChange={(_, next) => change(l.key, { article: next ?? '' })} isOptionEqualToValue={(a, b) => a === b}
                  noOptionsText={lists.articles.length ? 'Not in the article master' : 'The article master is empty'} renderInput={x => <TextField {...x} multiline slotProps={{ ...x.slotProps, htmlInput: { ...x.slotProps.htmlInput, 'aria-label': `For Article, line ${n}` } }} />} />
              </td>
              <td data-label={item ? `Qty (${item.unit})` : 'Qty'}>{box(l, n, 'qty', 'Qty')}</td><td className="po-unit">{item?.unit ?? old?.unit}</td>
              <td className="num po-text" data-label="Rate"><div>{l.rate ? showRate(l.rate) : <button type="button" className="link" onClick={() => setRating(l)}>Set rate</button>}
                {asked ? Number(asked) === Number(l.rate) ? <small>Vendor price</small> : <small><button type="button" className="link" onClick={() => change(l.key, { rate: asked })}>Use vendor price {showRate(asked)}</button></small>
                  : l.rate ? <small>{l.rate === rateOf(v.vendor, l.item) ? 'Last PO' : 'Set here'} · <button type="button" className="link" aria-label={`Change rate, line ${n}`} onClick={() => setRating(l)}>Change</button></small> : v.vendor && <small>No vendor price yet</small>}</div></td>
              <td className="num po-text" data-label="Gst(%)"><div>{Number(l.gst || 0)}{!l.gst && <small>Not in Item master</small>}</div></td>
              <td className="num po-amount" data-label="Amount">{showPaisa(amountOf(l))}</td>
              <td className="po-date" data-label="Delivery Date"><OutlinedInput size="small" fullWidth type="date" value={l.delivery} onChange={e => change(l.key, { delivery: e.target.value })} slotProps={{ input: { 'aria-label': `Delivery Date, line ${n}`, min: v.date || undefined } }} /></td>
              <td data-label="Item Remarks">{box(l, n, 'remarks', 'Item Remarks')}</td>
              <td className="po-remove"><IconButton aria-label={`Remove line ${n}`} onClick={() => setLines(ls => ls.filter(x => x.key !== l.key))}><Trash2 size={16} /></IconButton></td>
            </tr>
          })}</tbody>
        </table></div>}
        {lines.length ? <Btn icon={<Plus size={16} />} onClick={() => setPicking(true)}>Add items</Btn> : <Empty action={<Btn kind="primary" icon={<Plus size={16} />} onClick={() => setPicking(true)}>Add items</Btn>}>No items yet. Choose the raw material, many at once.</Empty>}
        </Section>
        <div className="po-end">
          <div>
            {earlier.length > 0 && <Select label="Terms Conditions" blank="Choose from earlier POs" value={earlier.includes(v.terms) ? v.terms : ''} onChange={terms => setV(old => ({ ...old, terms }))} options={earlier.map(t => ({ id: t, name: t.replace(/\s+/g, ' ').slice(0, 80) }))} />}
            <Field label={earlier.length ? 'Text of the terms' : 'Terms Conditions'}>{id => <OutlinedInput id={id} multiline minRows={4} maxRows={12} fullWidth size="small" value={v.terms} onChange={e => p('terms').onChange(e.target.value)} />}</Field>
          </div>
          <dl aria-live="polite">
            <dt>Total Qty</dt><dd>{qtyByUnit(lines.map(l => ({ qty: l.qty, unit: byId.get(l.item)?.unit ?? '' }))) || '0'}</dd>
            <dt>Sub Total</dt><dd>{showPaisa(sum.sub)}</dd><dt>GST Amt</dt><dd>{showPaisa(sum.gst)}</dd>
            <dt className="po-freight">Freight</dt><dd className="po-freight"><Num label="Freight" {...p('freight')} /></dd>
            <dt className="po-net">Net Total</dt><dd className="po-net">₹ {showPaisa(sum.net)}</dd>
          </dl>
        </div>
      </Form></div>
      {picking && <ItemPicker items={lists.items} orders={orders} vendor={v.vendor} rateOf={id => rateOf(v.vendor, id)} there={lines.map(l => l.item)} onAdd={addItems} onClose={() => setPicking(false)} />}
      {rating && <SetRate name={withColour(byId.get(rating.item)?.name ?? rating.item, byId.get(rating.item)?.colour)} unit={byId.get(rating.item)?.unit ?? ''} rate={rating.rate} onClose={() => setRating(undefined)} onSave={rate => { change(rating.key, { rate }); setRating(undefined) }} />}
    </FormView>
  )
}

/** Only for an item without a price from the vendor. */
const SetRate = ({ name, unit, rate, onSave, onClose }: { name: string; unit: string; rate: string; onSave: (rate: string) => void; onClose: () => void }) => {
  const [typed, setTyped] = useState(rate)
  return (
    <PopUp title="Set rate" onClose={onClose}>
      <p><b>{name}</b></p>
      <p className="hint">When the vendor sends a price and you accept it, the rate comes by itself.</p>
      <Form submit="Set rate" disabled={!typed} onSubmit={() => onSave(typed)}><Num label="Rate" unit={unit ? `per ${unit}` : ''} value={typed} onChange={setTyped} /></Form>
    </PopUp>
  )
}
