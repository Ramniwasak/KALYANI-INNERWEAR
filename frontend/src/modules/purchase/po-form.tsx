import Autocomplete, { createFilterOptions } from '@mui/material/Autocomplete'
import IconButton from '@mui/material/IconButton'
import OutlinedInput from '@mui/material/OutlinedInput'
import TextField from '@mui/material/TextField'
import { Trash2 } from 'lucide-react'
import { useMemo, useState, type KeyboardEvent } from 'react'
import { load } from '../../api/live'
import { say, saved } from '../../api/store'
import { Field, Form, FormView, Num, Section, Select, Text } from '../../components/kit'
import { today } from '../../domain/actions'
import { amountOf, oneDate, startRate, qtyByUnit, showPaisa, totalsOf, withColour, type Po, type PoItem, type PoLists, type TypedLine } from '../../domain/po'
import { api, why } from '../../login/server'
import { useFormKey } from '../store/common'

const blank = (): TypedLine => ({ key: Math.random(), item: '', article: '', qty: '', rate: '', gst: '', remarks: '', delivery: '' })
const isBlank = (l: TypedLine) => !l.item && !l.article && !l.qty && !l.rate && !l.remarks
/** There is always one empty line at the end to type in. */
const withEnd = (lines: TypedLine[]) => (lines.length && isBlank(lines[lines.length - 1]) ? lines : [...lines, blank()])

// A long item master would make the list slow, so it shows the first ones and asks for more letters.
const matchItem = createFilterOptions<PoItem>({ limit: 60, stringify: i => `${i.id} ${i.name} ${i.colour} ${i.technicalName} ${i.itemType} ${i.category}` })
const matchText = createFilterOptions<string>({ limit: 60 })
const detail = (i: PoItem) => [i.id, i.technicalName, i.itemType, i.category, i.gsm && `GSM ${i.gsm}`, i.width && `Width ${i.width}`].filter(Boolean).join(' · ')

/** Makes a new PO, or changes one that still needs approval. */
export const PoForm = ({ order, orders, lists, onClose, onDone }: { order?: Po; orders: Po[]; lists: PoLists; onClose: () => void; onDone: (o: Po) => void }) => {
  const [v, setV] = useState({ date: order?.date ?? today(), vendor: order?.vendor ?? '', delivery: oneDate(order?.lines ?? []), remarks: order?.remarks ?? '', terms: order?.terms ?? '', freight: order && Number(order.freight) ? order.freight : '' })
  const [lines, setLines] = useState<TypedLine[]>(() => withEnd((order?.lines ?? []).map(l => ({ key: Math.random(), item: l.item, article: l.article, qty: l.qty, rate: l.rate, gst: l.gst, remarks: l.remarks, delivery: l.delivery }))))
  const [busy, setBusy] = useState(false)
  const form = useFormKey() // when the answer gets lost on the way and Save is pressed again, the PO is not made twice
  const p = (key: keyof typeof v) => ({ value: v[key], onChange: (x: string) => setV(old => ({ ...old, [key]: x })) })
  const byId = useMemo(() => new Map(lists.items.map(i => [i.id, i])), [lists.items])
  const vendors = order && !lists.vendors.some(x => x.id === order.vendor) ? [...lists.vendors, { id: order.vendor, name: order.vendorName }] : lists.vendors
  const earlier = useMemo(() => [...new Set(orders.map(o => o.terms).filter(Boolean))].slice(0, 20), [orders])
  const change = (key: number, patch: Partial<TypedLine>) => setLines(ls => withEnd(ls.map(l => (l.key === key ? { ...l, ...patch } : l))))
  const rateOf = (vendor: string, item: string) => startRate(lists.prices, orders, vendor, item)
  const pickItem = (l: TypedLine, i: PoItem | null) => change(l.key, i ? { item: i.id, gst: i.gst, rate: rateOf(v.vendor, i.id), delivery: l.delivery || v.delivery } : { item: '', gst: '', rate: '', delivery: '' })
  /** Items that had the date for all, or none, get the new one. A date typed for one item stays. */
  const pickDate = (delivery: string) => {
    setV(old => ({ ...old, delivery }))
    setLines(ls => ls.map(l => (!isBlank(l) && (!l.delivery || l.delivery === v.delivery) ? { ...l, delivery } : l)))
  }
  const pickVendor = (vendor: string) => {
    setV(old => ({ ...old, vendor }))
    // A rate that came by itself belongs to the vendor of before. A typed one stays
    setLines(ls => ls.map(l => (l.item && (!l.rate || l.rate === rateOf(v.vendor, l.item)) ? { ...l, rate: rateOf(vendor, l.item) } : l)))
  }
  const typed = lines.filter(l => !isBlank(l))
  const sum = totalsOf(typed, v.freight)

  const save = async () => {
    setLines(withEnd(typed)) // so that "Line 2" in a message is the second line on the screen
    setBusy(true)
    try {
      const made = await api<Po>('orders', 'POST', { ...v, form, id: order?.id ?? '', savedOn: order?.savedOn, lines: typed.map(({ key: _, ...l }) => l) })
      say(order ? `${made.id} is saved` : `${made.id} is saved. It needs approval.`)
      saved()
      onDone(made)
    } catch (e) { say(why(e), true); setBusy(false); load('orders') }
  }
  // Enter in a box must not save a PO that is only half typed.
  const noEnter = (e: KeyboardEvent) => { if (e.key === 'Enter' && e.target instanceof HTMLInputElement) e.preventDefault() }
  const box = (l: TypedLine, n: number, key: 'qty' | 'rate' | 'gst' | 'remarks', name: string) => (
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
        <div className="po-lines" role="group" aria-label="Items"><table>
          <thead><tr><th>No</th><th className="po-item">Item</th><th className="po-article">For Article</th><th className="num">Qty</th><th>Unit</th><th className="num">Rate</th><th className="num">Gst(%)</th><th className="num">Amount</th><th>Delivery Date</th><th>Item Remarks</th><th><span className="sr">Remove</span></th></tr></thead>
          <tbody>{lines.map((l, i) => {
            const item = byId.get(l.item), n = i + 1, asked = lists.prices[v.vendor]?.[l.item]
            return <tr key={l.key}>
              <td>{n}</td>
              <td className="po-item" data-label="Item">
                <Autocomplete options={lists.items} value={item ?? null} size="small" filterOptions={matchItem} getOptionLabel={o => withColour(o.name, o.colour)} getOptionKey={o => o.id} isOptionEqualToValue={(a, b) => a.id === b.id} onChange={(_, next) => pickItem(l, next)}
                  noOptionsText={lists.items.length ? 'Not in the item master' : 'The item master is empty'} renderOption={({ key, ...x }, o) => <li key={key} {...x}><span>{withColour(o.name, o.colour)}<small>{detail(o)}</small></span></li>}
                  renderInput={x => <TextField {...x} placeholder="Type code, name or colour" slotProps={{ ...x.slotProps, htmlInput: { ...x.slotProps.htmlInput, 'aria-label': `Item, line ${n}` } }} />} />
                {item && <small>{detail(item)}</small>}
              </td>
              <td className="po-article" data-label="For Article">
                <Autocomplete options={lists.articles} value={l.article || null} size="small" filterOptions={matchText} onChange={(_, next) => change(l.key, { article: next ?? '' })} isOptionEqualToValue={(a, b) => a === b}
                  noOptionsText={lists.articles.length ? 'Not in the article master' : 'The article master is empty'} renderInput={x => <TextField {...x} slotProps={{ ...x.slotProps, htmlInput: { ...x.slotProps.htmlInput, 'aria-label': `For Article, line ${n}` } }} />} />
              </td>
              <td data-label={item ? `Qty (${item.unit})` : 'Qty'}>{box(l, n, 'qty', 'Qty')}</td><td className="po-unit">{item?.unit}</td>
              <td data-label="Rate">{box(l, n, 'rate', 'Rate')}{asked && <small className={Number(asked) === Number(l.rate) ? '' : 'bad-text'}>Vendor price {asked}</small>}</td><td data-label="Gst(%)">{box(l, n, 'gst', 'Gst')}</td>
              <td className="num po-amount" data-label="Amount">{showPaisa(amountOf(l))}</td>
              <td className="po-date" data-label="Delivery Date">{!isBlank(l) && <OutlinedInput size="small" fullWidth type="date" value={l.delivery} onChange={e => change(l.key, { delivery: e.target.value })} slotProps={{ input: { 'aria-label': `Delivery Date, line ${n}`, min: v.date || undefined } }} />}</td>
              <td data-label="Item Remarks">{box(l, n, 'remarks', 'Item Remarks')}</td>
              <td className="po-remove">{!isBlank(l) && <IconButton aria-label={`Remove line ${n}`} onClick={() => setLines(ls => withEnd(ls.filter(x => x.key !== l.key)))}><Trash2 size={16} /></IconButton>}</td>
            </tr>
          })}</tbody>
        </table></div>
        </Section>
        <div className="po-end">
          <div>
            {earlier.length > 0 && <Select label="Terms Conditions" blank="Choose from earlier POs" value={earlier.includes(v.terms) ? v.terms : ''} onChange={terms => setV(old => ({ ...old, terms }))} options={earlier.map(t => ({ id: t, name: t.replace(/\s+/g, ' ').slice(0, 80) }))} />}
            <Field label={earlier.length ? 'Text of the terms' : 'Terms Conditions'}>{id => <OutlinedInput id={id} multiline minRows={4} maxRows={12} fullWidth size="small" value={v.terms} onChange={e => p('terms').onChange(e.target.value)} />}</Field>
          </div>
          <dl aria-live="polite">
            <dt>Total Qty</dt><dd>{qtyByUnit(typed.map(l => ({ qty: l.qty, unit: byId.get(l.item)?.unit ?? '' }))) || '0'}</dd>
            <dt>Sub Total</dt><dd>{showPaisa(sum.sub)}</dd><dt>GST Amt</dt><dd>{showPaisa(sum.gst)}</dd>
            <dt className="po-freight">Freight</dt><dd className="po-freight"><Num label="Freight" {...p('freight')} /></dd>
            <dt className="po-net">Net Total</dt><dd className="po-net">₹ {showPaisa(sum.net)}</dd>
          </dl>
        </div>
      </Form></div>
    </FormView>
  )
}
