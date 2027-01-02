import Checkbox from '@mui/material/Checkbox'
import InputAdornment from '@mui/material/InputAdornment'
import OutlinedInput from '@mui/material/OutlinedInput'
import { Search } from 'lucide-react'
import { useDeferredValue, useMemo, useState } from 'react'
import { Btn, Check, Empty, plural, PopUp, Select } from '../../components/kit'
import { measuredOf, withColour, type Po, type PoItem } from '../../domain/po'
import { unitName } from '../../domain/units'
import { findItems } from '../../domain/vendor-price'

const buysIn = (i: PoItem) => unitName(measuredOf(i), i.kind && i.purchaseUnit)
const STEP = 50
const FILTERS = [['itemType', 'Item Type'], ['category', 'Category'], ['subCategory', 'Sub Category'], ['colour', 'Colour']] as const
type Filters = Record<(typeof FILTERS)[number][0], string>
const NONE: Filters = { itemType: '', category: '', subCategory: '', colour: '' }

/** Chooses raw material for a PO out of a long item master: search, filters, and many items with one press. */
export const ItemPicker = ({ items, orders, vendor, rateOf, there, onAdd, onClose }: { items: PoItem[]; orders: Po[]; vendor: string; rateOf: (item: string) => string; /** Items that are on the PO already. */ there: string[]; onAdd: (items: PoItem[]) => void; onClose: () => void }) => {
  const [typed, setTyped] = useState('')
  const [filters, setFilters] = useState(NONE)
  const [before, setBefore] = useState(false)
  const [only, setOnly] = useState(false) // only the ticked ones
  const [ticked, setTicked] = useState<Set<string>>(new Set())
  const [most, setMost] = useState(STEP)
  const text = useDeferredValue(typed) // typing stays quick while a long list is searched
  const known = useMemo(() => {
    const bought = new Set(orders.filter(o => o.vendor === vendor && o.status !== 'Destroyed').flatMap(o => o.lines.map(l => l.item)))
    return items.map(i => ({ ...i, bought: bought.has(i.id) }))
  }, [items, orders, vendor])
  const found = useMemo(() => findItems(known, text), [known, text])
  const fits = (i: PoItem, but?: string) => FILTERS.every(([k]) => k === but || !filters[k] || i[k] === filters[k])
  const shown = only ? known.filter(i => ticked.has(i.id)) : found.filter(i => fits(i) && (!before || i.bought))
  const some = known.some(i => i.bought), all = shown.length > 0 && shown.every(i => ticked.has(i.id))
  const tick = (ids: string[], on: boolean) => setTicked(old => { const next = new Set(old); ids.forEach(id => (on ? next.add(id) : next.delete(id))); return next })
  const filter = (k: keyof Filters, value: string) => { setFilters(old => ({ ...old, ...(k === 'itemType' ? { category: '', subCategory: '' } : k === 'category' ? { subCategory: '' } : {}), [k]: value })); setMost(STEP); setOnly(false) }
  const add = () => onAdd(items.filter(i => ticked.has(i.id)))
  return (
    <PopUp title="Add items" wide="most" onClose={onClose}>
      <div className="pick-items">
        <OutlinedInput className="pick-find" size="small" fullWidth autoFocus value={typed} onChange={e => { setTyped(e.target.value); setMost(STEP); setOnly(false) }} placeholder="Name, technical name, colour, GSM or code" autoComplete="off"
          startAdornment={<InputAdornment position="start"><Search size={18} /></InputAdornment>} slotProps={{ input: { 'aria-label': 'Search items' } }} />
        <div className="pick-filters">{FILTERS.map(([k, label]) => {
          const values = [...new Set(known.filter(i => fits(i, k)).map(i => i[k] ?? ''))].filter(Boolean).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
          if (!values.length) return null
          return <Select key={k} label={label} blank="All" value={filters[k]} onChange={x => filter(k, x)} options={values.map(x => ({ id: x, name: x }))} />
        })}</div>
        <div className="pick-line">
          <span className="hint">{only ? `${plural(shown.length, 'ticked item')}` : plural(shown.length, 'item')}</span>
          {some && <Check checked={before} onChange={on => { setBefore(on); setOnly(false); setMost(STEP) }}>Bought from this vendor before</Check>}
          {shown.length > 0 && shown.length <= 200 && <button type="button" className="link" onClick={() => tick(shown.map(i => i.id), !all)}>{all ? 'Untick all' : `Tick all ${shown.length}`}</button>}
          {(typed || before || Object.values(filters).some(Boolean)) && <button type="button" className="link" onClick={() => { setTyped(''); setFilters(NONE); setBefore(false); setMost(STEP) }}>Clear search</button>}
        </div>
        {shown.length ? <div className="table-wrap pick-list"><table>
          <thead><tr><th className="tick"><span className="sr">Tick</span></th><th>Item</th><th>Colour</th><th>Technical Name</th><th>Category</th><th>GSM</th><th>Width</th><th>Unit</th><th className="num">Rate</th></tr></thead>
          <tbody>{shown.slice(0, most).map(i => {
            const on = ticked.has(i.id), rate = rateOf(i.id)
            return <tr key={i.id} className={on ? 'on' : ''} onClick={e => { if (!(e.target as HTMLElement).closest('.tick')) tick([i.id], !on) }}>
              <td className="tick"><Checkbox size="small" checked={on} onChange={e => tick([i.id], e.target.checked)} slotProps={{ input: { 'aria-label': withColour(i.name, i.colour) } }} /></td>
              <td data-label="Item"><div><b>{i.name}</b><small>{i.id}{there.includes(i.id) && ' · on this PO already'}</small><small className="pick-more-of">{[i.colour, i.technicalName, i.category, i.gsm && `GSM ${i.gsm}`, i.width && `Width ${i.width}`, buysIn(i)].filter(Boolean).join(' · ')}</small></div></td>
              <td data-label="Colour">{i.colour}</td><td data-label="Technical Name">{i.technicalName}</td><td data-label="Category">{i.category}</td><td data-label="GSM">{i.gsm}</td><td data-label="Width">{i.width}</td><td data-label="Unit">{buysIn(i)}</td>
              <td data-label="Rate" className="num">{rate && Number(rate).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 4 })}</td>
            </tr>
          })}</tbody>
        </table>{shown.length > most && <div className="pick-more"><Btn onClick={() => setMost(most + STEP * 2)}>Show more</Btn><span className="hint">{most} of {shown.length}</span></div>}</div>
          : <Empty>{items.length ? 'No item fits. Try fewer letters, or clear the filters.' : 'The item master is empty. Add raw material in Masters > Item.'}</Empty>}
      </div>
      <div className="form-end pick-end">
        {ticked.size > 0 && <button type="button" className="link" onClick={() => setOnly(!only)}>{only ? 'Show all items' : `See the ${ticked.size} ticked`}</button>}
        <Btn onClick={onClose}>Cancel</Btn><Btn kind="primary" disabled={!ticked.size} onClick={add}>{ticked.size ? `Add ${plural(ticked.size, 'item')}` : 'Add items'}</Btn>
      </div>
    </PopUp>
  )
}
