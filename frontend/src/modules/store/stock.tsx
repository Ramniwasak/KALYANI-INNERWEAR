import { Barcode, MapPin } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useLive } from '../../api/live'
import { DataTable, Table, type Col } from '../../components/DataTable'
import { Btn, Form, Labels, LoadError, Page, PopUp, RowBtn, Select, Text } from '../../components/kit'
import { today } from '../../domain/actions'
import { noFilters } from '../../domain/table'
import { availableIn, boughtIn, byItem, itemName, placeAs, showQty, type ItemInfo, type Movement, type Place, type Roll } from '../../domain/store'
import { inUnit, kindOf, KINDS, unitName, type Kind } from '../../domain/units'
import { TextWait } from '../../components/wait'
import { Qty, showWhen, useStorePage, type Act } from './common'
import { Conversion } from './units'

const PLACES: [Place, string][] = [['available', 'Available'], ['qc', 'QC pending'], ['hold', 'On hold'], ['rejected', 'Rejected']]
type ByItem = ReturnType<typeof byItem>[number]
/** A quantity always stands with its unit, because the rolls of one list were bought in different ones. */
const show = (n: number, unit: string, bold?: boolean) => (!n ? <span className="zero">0</span> : bold ? <b className="nowrap">{showQty(n)} {unit}</b> : <span className="nowrap">{showQty(n)} {unit}</span>)
/** The places of a roll, in the unit it was bought in. */
const rollUnit = (r: Roll) => unitName(r, boughtIn(r)) || r.unit
const ofRoll = (key: Place, label: string): Col<Roll> => ({ label, num: true, sum: true, val: r => Number(placeAs(r, key, boughtIn(r))), cell: r => show(Number(placeAs(r, key, boughtIn(r))), rollUnit(r), key === 'available') })
/** The same for an item. Rolls bought in MTR and in KG are not added up: both stand there. */
const itemUnit = (i: ByItem) => Object.keys(i.bought).sort().join(' + ')
const ofItem = (key: Place, label: string): Col<ByItem> => {
  const parts = (i: ByItem) => Object.entries(i.bought).filter(([, n]) => n[key]).sort(([a], [b]) => a.localeCompare(b))
  return { label, num: true, sum: true, val: i => (Object.keys(i.bought).length > 1 ? parts(i).map(([u, n]) => `${showQty(n[key])} ${u}`).join(' + ') || 0 : parts(i)[0]?.[1][key] ?? 0),
    cell: i => (parts(i).length ? parts(i).map(([u, n]) => <div key={u}>{show(n[key], u, key === 'available')}</div>) : show(0, '')) }
}
const KEPT = 'kalyani-stock-unit'
const kept = (): Kind => { try { return KINDS.find(k => k === localStorage.getItem(KEPT)) ?? 'MTR' } catch { return 'MTR' } }
/** Available in the unit that is chosen in the head of the column. Only there when the store has fabric, blank for other material. */
const inChosen = <T extends ItemInfo>(there: boolean, unit: Kind, choose: (unit: Kind) => void, of: (r: T) => Record<Kind, number | null>): Col<T>[] => (there ? [{ label: 'Available in', num: true, sum: true, own: true, pick: { value: unit, options: KINDS, onChange: x => choose(x as Kind) },
  val: r => (r.kind ? of(r)[unit] : null), cell: r => { const n = of(r)[unit]; return !r.kind ? '' : n === null ? <small>No GSM or width</small> : show(n, unit, true) } }] : [])

export const StockPage = () => {
  const { data, error, loading, reload, act, busy, may } = useStorePage<{ rolls: Roll[]; bins: { id: string; name: string }[] }>('stock')
  const [only, setOnly] = useState<string>() // blank: all rolls. Nothing: the list of items
  const [moving, setMoving] = useState<Roll>()
  const [label, setLabel] = useState<Roll>()
  const [look, setLook] = useState<Roll>()
  const items = useMemo(() => data && byItem(data.rolls), [data]), fabric = !!data?.rolls.some(r => r.kind)
  const [second, setInUnit] = useState(kept)
  const choose = (k: Kind) => { setInUnit(k); try { localStorage.setItem(KEPT, k) } catch { /* only until the page is closed */ } }
  const [available, ...others] = PLACES.map(p => ofItem(...p)), [rollAvailable, ...rollOthers] = PLACES.map(p => ofRoll(...p))
  return (
    <Page about="What is in the store now. Production can take only what is Available. The numbers come from the stock ledger and cannot be typed." action={<><Btn pressed={only === undefined} onClick={() => setOnly(undefined)}>By item</Btn><Btn pressed={only !== undefined} onClick={() => setOnly('')}>By roll</Btn></>}>
      <LoadError error={error} old={!!data} loading={loading} retry={reload} />
      {(data || !error) && only === undefined && <DataTable tick name="Stock by item" rows={items} id={i => i.item} empty="No stock yet. It comes from an MR." unit={i => (Object.keys(i.bought).length > 1 ? i.item : itemUnit(i))} onOpen={i => setOnly(i.item)} cols={[
        { label: 'Item', val: itemName }, { label: 'Item Code', val: i => i.item }, { label: 'Technical Name', val: i => i.technicalName }, { label: 'Item Type', val: i => i.itemType, filter: true }, { label: 'Category', val: i => i.category, filter: true }, available, ...inChosen<ByItem>(fabric, second, choose, i => i.in), ...others, { label: 'Unit', val: itemUnit, filter: true }, { label: 'Rolls', num: true, val: i => i.rolls },
      ]} />}
      {(data || !error) && only !== undefined && <DataTable key={only} tick name="Stock by roll" rows={data?.rolls} id={r => r.id} onOpen={setLook} empty="No stock yet. It comes from an MR." unit={rollUnit} start={only ? { ...noFilters, is: { 'Item Code': only } } : undefined} cols={[
        { label: 'Roll ID', val: r => r.id, cell: r => <b>{r.id}</b> }, { label: 'Item', val: itemName }, rollAvailable, ...inChosen<Roll>(fabric, second, choose, availableIn), ...(fabric ? [{ label: 'GSM', num: true, val: (r: Roll) => (r.kind && Number(r.gsm)) || null }, { label: 'Width (IN)', num: true, val: (r: Roll) => (r.kind && Number(r.width)) || null }] : []), ...rollOthers, { label: 'Item Code', val: r => r.item, filter: true }, { label: 'Item Type', val: r => r.itemType, filter: true }, { label: 'Category', val: r => r.category, filter: true }, { label: 'Unit', val: rollUnit, filter: true },
        { label: 'Place', val: r => [r.binName, r.warehouse].filter(Boolean).join(', '), filter: true }, { label: 'Received', num: true, val: r => Number(r.originalQty), cell: r => show(Number(r.originalQty), r.originalUnit) }, { label: 'Date', val: r => r.date, date: true }, { label: 'Party Name', val: r => r.vendor, filter: true }, { label: 'MR', val: r => r.mr }, { label: 'PO', val: r => r.order }, { label: 'Vendor Roll No', val: r => r.vendorRoll },
      ]} action={r => <><RowBtn short label="Barcode" icon={<Barcode size={16} />} onClick={() => setLabel(r)} />{may('update') && <RowBtn short label="Change bin" icon={<MapPin size={16} />} onClick={() => setMoving(r)} />}</>} />}
      {look && <RollDetail roll={data?.rolls.find(r => r.id === look.id) ?? look} onClose={() => setLook(undefined)} />}
      {label && <Labels onClose={() => setLabel(undefined)} labels={[{ code: label.id, lines: [itemName(label), `${showQty(label.originalQty)} ${label.originalUnit}`] }]} />}
      {moving && <ChangeBin roll={moving} bins={data?.bins ?? []} act={act} busy={!!busy} onClose={() => setMoving(undefined)} />}
    </Page>
  )
}

/** One roll: what came, what is there now in KG, MTR and YD, and all that happened to it. */
const RollDetail = ({ roll, onClose }: { roll: Roll; onClose: () => void }) => {
  const { data, error } = useLive<{ rows: Movement[] }>(`store/roll?id=${encodeURIComponent(roll.id)}`, 20_000)
  return <PopUp wide="most" title={`${roll.id}, ${itemName(roll)}`} onClose={onClose}>
    {roll.kind && <><h3>As it came</h3><Conversion i={roll} qty={roll.originalQty} unit={kindOf(roll, roll.originalUnit)} by={roll.measuredBy} />
      <h3>Available now</h3><Conversion name="In stock" i={roll} qty={placeAs(roll, 'available', boughtIn(roll))} unit={boughtIn(roll)} /></>}
    <h3>History of the roll</h3>
    {error ? <p className="bad-text">{error}</p> : !data ? <TextWait lines={3} /> : <Table rows={data.rows} id={m => String(m.id)} empty="No movement yet." cols={[
      { label: 'Time', cell: m => <span className="nowrap">{showWhen(m.on)}</span> }, { label: 'Document', cell: m => <>{m.document}<small>{m.what}</small></> }, { label: 'Stock type', cell: m => m.place },
      { label: 'Typed', num: true, cell: m => m.entered && <Qty n={m.entered} unit={m.enteredUnit} /> },
      ...(roll.kind ? [{ label: 'GSM', num: true, cell: (m: Movement) => m.gsm }, { label: 'Width (IN)', num: true, cell: (m: Movement) => m.width }] : []),
      ...(roll.kind ? KINDS.map(k => ({ label: unitName(roll, k), num: true, cell: (m: Movement) => { const out = !Number(m.came), qty = out ? m.went : m.came, was = kindOf(m, m.enteredUnit)
        const n = m.entered && was === k && inUnit(m, m.entered, was, m.kind) === qty ? m.entered : inUnit(m, qty, m.kind, k); return n ? <span className="nowrap">{out ? '−' : '+'}{showQty(n)}</span> : '–' } }))
        : [{ label: 'In', num: true, cell: (m: Movement) => (Number(m.came) ? showQty(m.came) : '') }, { label: 'Out', num: true, cell: (m: Movement) => (Number(m.went) ? showQty(m.went) : '') }]),
      { label: 'Balance', num: true, cell: m => <Qty n={m.balance} unit={m.unit} /> }, { label: 'By', cell: m => m.by },
    ]} />}
  </PopUp>
}

const ChangeBin = ({ roll, bins, act, busy, onClose }: { roll: Roll; bins: { id: string; name: string }[]; act: Act; busy: boolean; onClose: () => void }) => {
  const [bin, setBin] = useState(roll.bin)
  return <PopUp title={`Bin of ${roll.id}`} onClose={onClose}><Form submit="Save" busy={busy} onSubmit={async () => { if (await act('bin', { id: roll.id, savedOn: roll.savedOn, bin }, x => `${x} is in its new bin`)) onClose() }}>
    <Select label="Bin" blank="No bin" value={bin} onChange={setBin} options={bins} hint={bins.length ? undefined : 'No bin yet. Add one in Masters > Bin.'} />
  </Form></PopUp>
}

export const StockLedger = () => {
  const [month, setMonth] = useState(today().slice(0, 7))
  const at = /^\d{4}-\d\d$/.test(month) ? month : today().slice(0, 7)
  const { data, error, loading, reload } = useLive<{ rows: Movement[] }>(`store/ledger/${at}`, 20_000)
  return (
    <Page about="Every movement of the stock, newest first. Nothing here can be changed: a cancelled document writes the opposite." action={<div className="month"><Text label="Month" type="month" max={today().slice(0, 7)} value={month} onChange={setMonth} /></div>}>
      <LoadError error={error} old={!!data} loading={loading} retry={reload} />
      {(data || !error) && <DataTable tick name={`Stock ledger ${at}`} rows={data?.rows} id={m => String(m.id)} empty="No movement in this month." unit={m => m.unit} cols={[
        { label: 'Time', val: m => m.on, cell: m => <span className="nowrap">{showWhen(m.on)}</span> }, { label: 'Document', val: m => m.document }, { label: 'Movement', val: m => m.what, filter: true }, { label: 'Roll ID', val: m => m.stock }, { label: 'Item', val: itemName, filter: true }, { label: 'Stock type', val: m => m.place, filter: true },
        { label: 'In', num: true, val: m => Number(m.came) || null, cell: m => (Number(m.came) ? showQty(m.came) : '') }, { label: 'Out', num: true, val: m => Number(m.went) || null, cell: m => (Number(m.went) ? showQty(m.went) : '') }, { label: 'Balance of roll', num: true, val: m => Number(m.balance), cell: m => showQty(m.balance) }, { label: 'Unit', val: m => m.unit }, { label: 'Typed as', num: true, val: m => (m.entered ? `${showQty(m.entered)} ${m.enteredUnit}` : '') }, { label: 'GSM', num: true, val: m => (m.kind && Number(m.gsm)) || null }, { label: 'Width (IN)', num: true, val: m => (m.kind && Number(m.width)) || null }, { label: 'By', val: m => m.by, filter: true },
      ]} />}
    </Page>
  )
}
