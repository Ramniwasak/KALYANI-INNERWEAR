import { Barcode, MapPin } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useLive } from '../../api/live'
import { DataTable, type Col } from '../../components/DataTable'
import { Btn, Form, Labels, LoadError, Page, PopUp, RowBtn, Select, Text } from '../../components/kit'
import { today } from '../../domain/actions'
import { noFilters } from '../../domain/table'
import { byItem, itemName, showQty, type ItemInfo, type Movement, type Roll } from '../../domain/store'
import { showWhen, useStorePage, type Act } from './common'

type Place = 'qc' | 'available' | 'hold' | 'rejected'
const PLACES: [Place, string][] = [['available', 'Available'], ['qc', 'QC pending'], ['hold', 'On hold'], ['rejected', 'Rejected']]
const places = <T extends Record<Place, string | number>>(): Col<T>[] => PLACES.map(([key, label]) => ({ label, num: true, sum: true, val: r => Number(r[key]), cell: r => (Number(r[key]) ? key === 'available' ? <b>{showQty(r[key])}</b> : showQty(r[key]) : <span className="zero">0</span>) }))
const unit = (r: ItemInfo) => r.unit

export const StockPage = () => {
  const { data, error, loading, reload, act, busy, may } = useStorePage<{ rolls: Roll[]; bins: { id: string; name: string }[] }>('stock')
  const [only, setOnly] = useState<string>() // blank: all rolls. Nothing: the list of items
  const [moving, setMoving] = useState<Roll>()
  const [label, setLabel] = useState<Roll>()
  const items = useMemo(() => data && byItem(data.rolls), [data])
  return (
    <Page about="What is in the store now. Production can take only what is Available. The numbers come from the stock ledger and cannot be typed." action={<><Btn pressed={only === undefined} onClick={() => setOnly(undefined)}>By item</Btn><Btn pressed={only !== undefined} onClick={() => setOnly('')}>By roll</Btn></>}>
      <LoadError error={error} old={!!data} loading={loading} retry={reload} />
      {(data || !error) && only === undefined && <DataTable tick name="Stock by item" rows={items} id={i => i.item} empty="No stock yet. It comes from an MR." unit={unit} onOpen={i => setOnly(i.item)} cols={[
        { label: 'Item', val: itemName }, { label: 'Item Code', val: i => i.item }, { label: 'Technical Name', val: i => i.technicalName }, { label: 'Item Type', val: i => i.itemType, filter: true }, { label: 'Category', val: i => i.category, filter: true }, ...places<ReturnType<typeof byItem>[number]>(), { label: 'Unit', val: unit, filter: true }, { label: 'Rolls', num: true, val: i => i.rolls },
      ]} />}
      {(data || !error) && only !== undefined && <DataTable key={only} tick name="Stock by roll" rows={data?.rolls} id={r => r.id} empty="No stock yet. It comes from an MR." unit={unit} start={only ? { ...noFilters, is: { 'Item Code': only } } : undefined} cols={[
        { label: 'Roll ID', val: r => r.id, cell: r => <b>{r.id}</b> }, { label: 'Item', val: itemName }, { label: 'Item Code', val: r => r.item, filter: true }, { label: 'Item Type', val: r => r.itemType, filter: true }, { label: 'Category', val: r => r.category, filter: true }, ...places<Roll>(), { label: 'Unit', val: unit, filter: true },
        { label: 'Place', val: r => [r.binName, r.warehouse].filter(Boolean).join(', '), filter: true }, { label: 'Received', num: true, val: r => Number(r.received), cell: r => showQty(r.received) }, { label: 'Date', val: r => r.date, date: true }, { label: 'Party Name', val: r => r.vendor, filter: true }, { label: 'MR', val: r => r.mr }, { label: 'PO', val: r => r.order }, { label: 'Vendor Roll No', val: r => r.vendorRoll },
      ]} action={r => <><RowBtn short label="Barcode" icon={<Barcode size={16} />} onClick={() => setLabel(r)} />{may('update') && <RowBtn short label="Change bin" icon={<MapPin size={16} />} onClick={() => setMoving(r)} />}</>} />}
      {label && <Labels onClose={() => setLabel(undefined)} labels={[{ code: label.id, lines: [itemName(label), `${showQty(label.received)} ${label.unit}`] }]} />}
      {moving && <ChangeBin roll={moving} bins={data?.bins ?? []} act={act} busy={!!busy} onClose={() => setMoving(undefined)} />}
    </Page>
  )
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
        { label: 'In', num: true, val: m => Number(m.came) || null, cell: m => (Number(m.came) ? showQty(m.came) : '') }, { label: 'Out', num: true, val: m => Number(m.went) || null, cell: m => (Number(m.went) ? showQty(m.went) : '') }, { label: 'Balance of roll', num: true, val: m => Number(m.balance), cell: m => showQty(m.balance) }, { label: 'Unit', val: unit }, { label: 'By', val: m => m.by, filter: true },
      ]} />}
    </Page>
  )
}
