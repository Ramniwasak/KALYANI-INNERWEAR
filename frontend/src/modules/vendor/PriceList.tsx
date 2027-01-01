import InputAdornment from '@mui/material/InputAdornment'
import OutlinedInput from '@mui/material/OutlinedInput'
import { RefreshCw, Search } from 'lucide-react'
import { useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react'
import { say } from '../../api/store'
import { Btn, Empty, Loading, plural } from '../../components/kit'
import { changedPrices, findItems, groupItems, nowOf, rupees, type ItemGroup, type MyItem } from '../../domain/vendor-price'
import { api, why } from '../../login/server'

const SHOW: { name: string; has: (i: MyItem) => boolean }[] = [
  { name: 'All', has: () => true },
  { name: 'Ordered before', has: i => i.bought },
  { name: 'No price yet', has: i => !i.price && !i.newPrice },
  { name: 'Waiting', has: i => i.status === 'Waiting' },
  { name: 'Not accepted', has: i => i.status === 'Refused' },
]
const MANY = 30

/** The vendor fills the own price of each raw material, so nobody at Kalyani has to type it. */
export const PriceList = () => {
  const [items, setItems] = useState<MyItem[]>()
  const [typed, setTyped] = useState<Record<string, string>>({})
  const [find, setFind] = useState('')
  const [show, setShow] = useState('All')
  const [most, setMost] = useState(MANY)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const load = useCallback(async () => { try { setItems((await api<{ items: MyItem[] }>('vendor/prices')).items); setError('') } catch (e) { setError(why(e)) } }, [])
  useEffect(() => { load() }, [load])
  const late = useDeferredValue(find)
  const groups = useMemo(() => groupItems(findItems((items ?? []).filter(SHOW.find(s => s.name === show)!.has), late)), [items, late, show])
  const changed = useMemo(() => changedPrices(items ?? [], typed), [items, typed])
  useEffect(() => {
    if (!changed.length) return
    const stop = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', stop)
    return () => window.removeEventListener('beforeunload', stop)
  }, [changed.length])
  const type = useCallback((ids: string[], price: string) => setTyped(old => ({ ...old, ...Object.fromEntries(ids.map(id => [id, price])) })), [])
  const send = async () => {
    setBusy(true)
    try {
      const got = await api<{ items: MyItem[]; waiting: number }>('vendor/prices', 'POST', { prices: changed })
      setItems(got.items); setTyped({}); setError('')
      say(got.waiting ? `${plural(got.waiting, 'price is', 'prices are')} sent to Kalyani` : 'Your prices are saved')
    } catch (e) { say(why(e), true) }
    setBusy(false)
  }
  return <>
    <div className="vendor-head"><h1>Your prices</h1><Btn icon={<RefreshCw size={16} />} onClick={load}>Refresh</Btn></div>
    <p className="hint">Search the raw material, type your price for one unit, without GST. Kalyani checks a new price before it is used. Orders that are already made keep their price.</p>
    {error && <p className="note bad" role="alert">{error}</p>}
    {!items && !error && <Loading />}
    {items && !items.length && <Empty>Kalyani has no raw material in the list yet.</Empty>}
    {!!items?.length && <>
      <div className="price-find">
        <OutlinedInput size="small" fullWidth value={find} onChange={e => { setFind(e.target.value); setMost(MANY) }} placeholder="Type technical name, name or colour" type="search" slotProps={{ input: { 'aria-label': 'Search raw material' } }}
          startAdornment={<InputAdornment position="start"><Search size={16} /></InputAdornment>} />
        <div className="quick-tabs" role="group" aria-label="Show">{SHOW.map(x => <button key={x.name} aria-pressed={show === x.name} onClick={() => { setShow(x.name); setMost(MANY) }}>{x.name}<span>{items.filter(x.has).length}</span></button>)}</div>
      </div>
      {!groups.length && <Empty>{find ? 'No raw material matches. Try fewer letters, or press All.' : 'Nothing here now.'}</Empty>}
      {groups.length > 0 && <div className="price-list">{groups.slice(0, most).map(g => <Row key={g.key} g={g} typed={typed} type={type} />)}</div>}
      {groups.length > most && <p><Btn onClick={() => setMost(most + MANY)}>Show more ({groups.length - most} left)</Btn></p>}
      {changed.length > 0 && <div className="price-send" role="status"><span>{plural(changed.length, 'new price')} not sent yet</span><span className="actions"><Btn disabled={busy} onClick={() => setTyped({})}>Clear</Btn><Btn kind="primary" disabled={busy} onClick={send}>{busy ? 'Sending…' : 'Send to Kalyani'}</Btn></span></div>}
    </>}
  </>
}

const Row = ({ g, typed, type }: { g: ItemGroup; typed: Record<string, string>; type: (ids: string[], price: string) => void }) => {
  const { first: i, items } = g
  const [each, setEach] = useState(false)
  const valueOf = (x: MyItem) => typed[x.id] ?? nowOf(x)
  const values = new Set(items.map(valueOf)), same = values.size === 1
  const states = new Set(items.map(x => JSON.stringify([x.price, x.newPrice, x.status, x.note])))
  const details = [i.category, i.subCategory, i.gsm && `GSM ${i.gsm}`, i.width && `Width ${i.width}`].filter(Boolean).join(', ')
  const colours = items.map(x => x.colour).filter(Boolean)
  return (
    <article className="price-row">
      <div className="price-line">
        <div>
          <h3>{i.technicalName || i.name}</h3>
          {i.technicalName && i.technicalName !== i.name && <p>{i.name}</p>}
          {details && <p className="hint">{details}</p>}
          {colours.length > 0 && <p className="hint">{colours.length === 1 ? `Colour: ${colours[0]}` : `${colours.length} colours: ${colours.slice(0, 6).join(', ')}${colours.length > 6 ? ` and ${colours.length - 6} more` : ''}`}</p>}
          {states.size === 1 ? <State i={i} /> : <p className="hint">The colours have different prices.</p>}
        </div>
        <Price unit={i.unit} label={`Price of ${i.technicalName || i.name}${colours.length > 1 ? ', all colours' : ''}`} value={same ? [...values][0] : ''} hint={same ? '' : 'Different'} isNew={changedPrices(items, typed).length > 0} onChange={v => type(items.map(x => x.id), v)} />
      </div>
      {items.length > 1 && <Btn kind="quiet" onClick={() => setEach(!each)}>{each ? 'Hide colours' : 'Other price for a colour'}</Btn>}
      {each && items.length > 1 && <ul className="price-colours">{items.map(x => <li key={x.id} className="price-line">
        <div><b>{x.colour || 'No colour'}</b><State i={x} /></div>
        <Price unit={x.unit} label={`Price of ${i.technicalName || i.name}, ${x.colour || 'no colour'}`} value={valueOf(x)} isNew={changedPrices([x], typed).length > 0} onChange={v => type([x.id], v)} />
      </li>)}</ul>}
    </article>
  )
}

const State = ({ i }: { i: MyItem }) => {
  if (!i.status) return null
  return <>
    {i.price && <p className="hint">Price now: {rupees(i.price)}</p>}
    {i.status === 'Waiting' && <p><span className="status wait">{rupees(i.newPrice)} waits for Kalyani</span></p>}
    {i.status === 'Refused' && <p><span className="status bad">{rupees(i.newPrice)} not accepted</span>{i.note && ` ${i.note}`}</p>}
  </>
}

const Price = ({ value, onChange, unit, label, hint, isNew }: { value: string; onChange: (v: string) => void; unit: string; label: string; hint?: string; isNew: boolean }) => (
  <OutlinedInput size="small" type="number" className={isNew ? 'typed' : ''} value={value} placeholder={hint} onChange={e => onChange(e.target.value)} onWheel={e => (e.target as HTMLElement).blur()}
    slotProps={{ input: { 'aria-label': label, inputMode: 'decimal', min: 0, step: 'any' } }} startAdornment={<InputAdornment position="start">₹</InputAdornment>} endAdornment={<InputAdornment position="end">/ {unit}</InputAdornment>} />
)
