import Checkbox from '@mui/material/Checkbox'
import { RefreshCw, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { say } from '../../api/store'
import { DataTable, type Col } from '../../components/DataTable'
import { Btn, Form, Loading, Page, plural, PopUp, RowBtn, Status, Text } from '../../components/kit'
import { withColour } from '../../domain/po'
import { changeText, rupees, type PriceStatus, type VendorPrice } from '../../domain/vendor-price'
import { usePerson } from '../../login/Gate'
import { api, why, type Same } from '../../login/server'
import { can } from '../../navigation/modules'

const TONE: Record<PriceStatus, 'wait' | 'good' | 'bad' | 'plain'> = { '': 'plain', Waiting: 'wait', Accepted: 'good', Refused: 'bad' }
const may = (right: 'update' | 'delete') => can('/vendor-price', right)
const WHAT: Col<VendorPrice>[] = [
  { label: 'Party Name', val: p => p.vendor, filter: true }, { label: 'Item', val: p => withColour(p.name, p.colour) }, { label: 'Technical Name', val: p => p.technicalName }, { label: 'Category', val: p => p.category, filter: true },
  { label: 'Unit', val: p => p.unit },
]

/** The vendors type the prices. Here the office only says yes or no. */
export const VendorPrices = () => {
  usePerson() // the buttons follow the rights of the person
  const [prices, setPrices] = useState<VendorPrice[]>()
  const [error, setError] = useState('')
  const [off, setOff] = useState<Set<string>>(new Set()) // waiting prices whose tick was taken away
  const [refusing, setRefusing] = useState(false)
  const [deleting, setDeleting] = useState<VendorPrice>()
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const tag = useRef('')
  const load = useCallback(async () => {
    try {
      const got = await api<{ prices: VendorPrice[]; tag?: string } | Same>(`vendor-prices${tag.current && `?have=${tag.current}`}`)
      if (!('same' in got)) { tag.current = got.tag ?? ''; setPrices(got.prices) }
      setError('')
    } catch (e) { setError(why(e)) }
  }, [])
  useEffect(() => { load() }, [load])
  const key = (p: VendorPrice) => `${p.id} ${p.sentOn}` // a price that the vendor changes again gets its tick back
  const waiting = (prices ?? []).filter(p => p.status === 'Waiting'), ticked = waiting.filter(p => !off.has(key(p)))
  const step = async (what: 'accept' | 'refuse' | 'delete', rows: VendorPrice[], done: string) => {
    setBusy(true)
    try {
      setPrices((await api<{ prices: VendorPrice[] }>(`vendor-prices/${what}`, 'POST', { rows: rows.map(p => ({ id: p.id, sentOn: p.sentOn, status: p.status })), note })).prices)
      tag.current = ''
      say(done); setRefusing(false); setDeleting(undefined); setNote('')
    } catch (e) { say(why(e), true); load() }
    setBusy(false)
  }
  const tick = (rows: VendorPrice[], on: boolean) => setOff(old => { const next = new Set(old); rows.forEach(p => (on ? next.delete(key(p)) : next.add(key(p)))); return next })
  return (
    <Page about="Vendors type the price of raw material in the vendor login. An accepted price goes into the next PO by itself. A PO that is already made keeps its rate." action={<Btn icon={<RefreshCw size={16} />} onClick={load}>Refresh</Btn>}>
      {error && <p className="note bad" role="alert">{error}</p>}
      {waiting.length > 0 && <section className="panel price-wait">
        <h2>{plural(waiting.length, 'new price waits', 'new prices wait')} for an answer</h2>
        {may('update') ? <>
          <label className="check"><Checkbox size="small" checked={ticked.length === waiting.length} indeterminate={ticked.length > 0 && ticked.length < waiting.length} onChange={() => tick(waiting, ticked.length < waiting.length)} />All</label>
          <div className="table-wrap"><table>
            <thead><tr><th><span className="sr">Tick</span></th><th>Party Name</th><th>Item</th><th className="num">Price now</th><th className="num">New price</th><th className="num">Change</th><th>Sent by</th></tr></thead>
            <tbody>{waiting.map(p => <tr key={p.id}>
              <td data-label="Tick"><Checkbox size="small" checked={!off.has(key(p))} onChange={e => tick([p], e.target.checked)} slotProps={{ input: { 'aria-label': `${p.vendor}, ${withColour(p.name, p.colour)}` } }} /></td>
              <td data-label="Party Name">{p.vendor}</td><td data-label="Item"><div>{withColour(p.name, p.colour)}{p.technicalName && <small>{p.technicalName}</small>}</div></td>
              <td data-label="Price now" className="num">{rupees(p.price) || 'None'}</td><td data-label="New price" className="num"><div><b>{rupees(p.newPrice)}</b> / {p.unit}</div></td>
              <td data-label="Change" className={`num${Number(p.price) && Number(p.newPrice) > Number(p.price) ? ' bad-text' : ''}`}>{changeText(p) || 'First price'}</td>
              <td data-label="Sent by"><div>{p.sentBy}<small>{new Date(p.sentOn).toLocaleDateString('en-IN', { dateStyle: 'medium' })}</small></div></td>
            </tr>)}</tbody>
          </table></div>
          <div className="form-end"><Btn kind="danger" disabled={busy || !ticked.length} onClick={() => setRefusing(true)}>Refuse ({ticked.length})</Btn><Btn kind="primary" disabled={busy || !ticked.length} onClick={() => step('accept', ticked, `${plural(ticked.length, 'price')} accepted`)}>Accept ({ticked.length})</Btn></div>
        </> : <p className="hint">Somebody with the right Update on this page has to answer.</p>}
      </section>}
      {!prices && !error && <Loading />}
      {prices && <DataTable tick quick="Status" name="Vendor prices" rows={prices} id={p => String(p.id)} empty="No vendor has sent a price yet. Vendors of raw material find the page Your prices in the vendor login." cols={[
        ...WHAT,
        { label: 'Price now', num: true, val: p => (p.price ? Number(p.price) : null), cell: p => rupees(p.price) },
        { label: 'New price', num: true, val: p => (p.newPrice ? Number(p.newPrice) : null), cell: p => rupees(p.newPrice) },
        { label: 'Status', filter: true, order: ['Waiting', 'Accepted', 'Refused'], val: p => p.status, cell: p => <div><Status tone={TONE[p.status]}>{p.status}</Status>{p.note && <small>{p.note}</small>}</div> },
        { label: 'Sent on', date: true, val: p => new Date(p.sentOn).toLocaleDateString('sv-SE') }, { label: 'Answer by', val: p => p.answeredBy },
      ]} action={may('delete') ? p => <RowBtn short danger label="Delete" icon={<Trash2 size={16} />} onClick={() => setDeleting(p)} /> : undefined} />}
      {refusing && <PopUp title={`Refuse ${plural(ticked.length, 'price')}?`} onClose={() => setRefusing(false)}>
        <Form submit="Refuse" disabled={busy} onSubmit={() => step('refuse', ticked, `${plural(ticked.length, 'price')} refused`)}><p>The price of before stays. The vendor sees your reason and can send another price.</p><Text label="Reason" value={note} onChange={setNote} auto /></Form>
      </PopUp>}
      {deleting && <PopUp title="Delete this price?" onClose={() => setDeleting(undefined)}>
        <p>{deleting.vendor}: {withColour(deleting.name, deleting.colour)}. The vendor can type it again. POs do not change.</p>
        <div className="form-end"><Btn onClick={() => setDeleting(undefined)}>Cancel</Btn><Btn kind="danger" disabled={busy} onClick={() => step('delete', [deleting], 'The price is deleted')}>Delete</Btn></div>
      </PopUp>}
    </Page>
  )
}
