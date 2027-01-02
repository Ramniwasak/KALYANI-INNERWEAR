import { Barcode, MapPin } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useLive } from '../../api/live'
import { DataTable, Table, type Col } from '../../components/DataTable'
import { Btn, Form, Labels, LoadError, Page, PopUp, RowBtn, Select, Text } from '../../components/kit'
import { today } from '../../domain/actions'
import { noFilters } from '../../domain/table'
import { availableIn, byItem, itemName, showQty, type ItemInfo, type Movement, type Roll } from '../../domain/store'
import { inUnit, kindOf, KINDS, unitName, type Kind } from '../../domain/units'
import { TextWait } from '../../components/wait'
import { Qty, showWhen, useStorePage, type Act } from './common'
import { Conversion } from './units'

type Place = 'qc' | 'available' | 'hold' | 'rejected'
const PLACES: [Place, string][] = [['available', 'Available'], ['qc', 'QC pending'], ['hold', 'On hold'], ['rejected', 'Rejected']]
const places = <T extends Record<Place, string | number>>(): Col<T>[] => PLACES.map(([key, label]) => ({ label, num: true, sum: true, val: r => Number(r[key]), cell: r => (Number(r[key]) ? key === 'available' ? <b>{showQty(r[key])}</b> : showQty(r[key]) : <span className="zero">0</span>) }))
const unit = (r: ItemInfo) => r.unit
type ByItem = ReturnType<typeof byItem>[number]
/** Available KG, MTR and YD: only there when the store has fabric. Blank for other material. */
const inAll = <T extends ItemInfo>(there: boolean, of: (r: T) => Record<Kind, number | null>): Col<T>[] => (there ? KINDS.map(k => ({ label: `Available ${k}`, num: true, sum: true, own: true, val: (r: T) => (r.kind ? of(r)[k] : null), cell: (r: T) => { const n = of(r)[k]; return !r.kind ? '' : n === null ? <small>No GSM or width</small> : n ? <b>{showQty(n)}</b> : <span className="zero">0</span> } })) : [])

export const StockPage = () => {
  const { data, error, loading, reload, act, busy, may } = useStorePage<{ rolls: Roll[]; bins: { id: string; name: string }[] }>('stock')
  const [only, setOnly] = useState<string>() // blank: all rolls. Nothing: the list of items
  const [moving, setMoving] = useState<Roll>()
  const [label, setLabel] = useState<Roll>()
  const [look, setLook] = useState<Roll>()
  const items = useMemo(() => data && byItem(data.rolls), [data]), fabric = !!data?.rolls.some(r => r.kind)
  const [available, ...others] = places<ByItem>(), [rollAvailable, ...rollOthers] = places<Roll>()
  return (
    <Page about="What is in the store now. Production can take only what is Available. The numbers come from the stock ledger and cannot be typed." action={<><Btn pressed={only === undefined} onClick={() => setOnly(undefined)}>By item</Btn><Btn pressed={only !== undefined} onClick={() => setOnly('')}>By roll</Btn></>}>
      <LoadError error={error} old={!!data} loading={loading} retry={reload} />
      {(data || !error) && only === undefined && <DataTable tick name="Stock by item" rows={items} id={i => i.item} empty="No stock yet. It comes from an MR." unit={unit} onOpen={i => setOnly(i.item)} cols={[
        { label: 'Item', val: itemName }, { label: 'Item Code', val: i => i.item }, { label: 'Technical Name', val: i => i.technicalName }, { label: 'Item Type', val: i => i.itemType, filter: true }, { label: 'Category', val: i => i.category, filter: true }, available, ...inAll<ByItem>(fabric, i => i.in), ...others, { label: 'Unit', val: unit, filter: true }, { label: 'Rolls', num: true, val: i => i.rolls },
      ]} />}
      {(data || !error) && only !== undefined && <DataTable key={only} tick name="Stock by roll" rows={data?.rolls} id={r => r.id} onOpen={setLook} empty="No stock yet. It comes from an MR." unit={unit} start={only ? { ...noFilters, is: { 'Item Code': only } } : undefined} cols={[
        { label: 'Roll ID', val: r => r.id, cell: r => <b>{r.id}</b> }, { label: 'Item', val: itemName }, rollAvailable, { label: 'Unit', val: unit, filter: true }, ...(fabric ? [{ label: 'GSM', num: true, val: (r: Roll) => (r.kind && Number(r.gsm)) || null }, { label: 'Width (IN)', num: true, val: (r: Roll) => (r.kind && Number(r.width)) || null }] : []), ...inAll<Roll>(fabric, availableIn), ...rollOthers, { label: 'Item Code', val: r => r.item, filter: true }, { label: 'Item Type', val: r => r.itemType, filter: true }, { label: 'Category', val: r => r.category, filter: true }, ...(fabric ? [{ label: 'Original Qty', num: true, val: (r: Roll) => `${showQty(r.originalQty)} ${r.originalUnit}` }] : []),
        { label: 'Place', val: r => [r.binName, r.warehouse].filter(Boolean).join(', '), filter: true }, { label: 'Received', num: true, val: r => Number(r.received), cell: r => showQty(r.received) }, { label: 'Date', val: r => r.date, date: true }, { label: 'Party Name', val: r => r.vendor, filter: true }, { label: 'MR', val: r => r.mr }, { label: 'PO', val: r => r.order }, { label: 'Vendor Roll No', val: r => r.vendorRoll },
      ]} action={r => <><RowBtn short label="Barcode" icon={<Barcode size={16} />} onClick={() => setLabel(r)} />{may('update') && <RowBtn short label="Change bin" icon={<MapPin size={16} />} onClick={() => setMoving(r)} />}</>} />}
      {look && <RollDetail roll={data?.rolls.find(r => r.id === look.id) ?? look} onClose={() => setLook(undefined)} />}
      {label && <Labels onClose={() => setLabel(undefined)} labels={[{ code: label.id, lines: [itemName(label), `${showQty(label.received)} ${label.unit}`] }]} />}
      {moving && <ChangeBin roll={moving} bins={data?.bins ?? []} act={act} busy={!!busy} onClose={() => setMoving(undefined)} />}
    </Page>
  )
}

/** One roll: what came, what is there now in KG, MTR and YD, and all that happened to it. */
const RollDetail = ({ roll, onClose }: { roll: Roll; onClose: () => void }) => {
  const { data, error } = useLive<{ rows: Movement[] }>(`store/roll?id=${encodeURIComponent(roll.id)}`, 20_000)
  return <PopUp wide="most" title={`${roll.id}, ${itemName(roll)}`} onClose={onClose}>
    {roll.kind && <><h3>As it came</h3><Conversion i={roll} qty={roll.originalQty} unit={kindOf(roll, roll.originalUnit)} by={roll.measuredBy} />
      <h3>Available now</h3><Conversion name="In stock" i={roll} qty={roll.available} unit={roll.kind} /></>}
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
      {(data || !error) && <DataTable tick name={`Stock ledger ${at}`} rows={data?.rows} id={m => String(m.id)} empty="No movement in this month." unit={unit} cols={[
        { label: 'Time', val: m => m.on, cell: m => <span className="nowrap">{showWhen(m.on)}</span> }, { label: 'Document', val: m => m.document }, { label: 'Movement', val: m => m.what, filter: true }, { label: 'Roll ID', val: m => m.stock }, { label: 'Item', val: itemName, filter: true }, { label: 'Stock type', val: m => m.place, filter: true },
        { label: 'In', num: true, val: m => Number(m.came) || null, cell: m => (Number(m.came) ? showQty(m.came) : '') }, { label: 'Out', num: true, val: m => Number(m.went) || null, cell: m => (Number(m.went) ? showQty(m.went) : '') }, { label: 'Balance of roll', num: true, val: m => Number(m.balance), cell: m => showQty(m.balance) }, { label: 'Unit', val: unit }, { label: 'Typed as', num: true, val: m => (m.entered ? `${showQty(m.entered)} ${m.enteredUnit}` : '') }, { label: 'GSM', num: true, val: m => (m.kind && Number(m.gsm)) || null }, { label: 'Width (IN)', num: true, val: m => (m.kind && Number(m.width)) || null }, { label: 'By', val: m => m.by, filter: true },
      ]} />}
    </Page>
  )
}
