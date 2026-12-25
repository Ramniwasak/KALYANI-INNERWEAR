import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { fileSources, useFiles } from '../../api/files'
import { useData } from '../../api/store'
import { DataTable, type Col } from '../../components/DataTable'
import { Page, showDate, useParam } from '../../components/kit'
import { RollRecord } from '../../components/records'
import { round, stockOf, unitOf } from '../../domain/logic'
import { label } from '../../domain/masters'
import { softwareSources } from '../../domain/sources'
import type { DataRow } from '../../domain/formats'
import type { Roll, State } from '../../domain/types'
import { PackTable } from '../dispatch/packing'
import { PACK_PLACE } from '../../components/cells'

const fabrics = (s: State) => new Set(s.masters.item.filter(i => i.kind === 'Fabric').map(i => i.id))
const FileNote = ({ to }: { to: string }) => <p className="hint">From entries in this software. Your ERP stock file does not say which lines are fabric, so it opens in the <Link to={to}>Stock report</Link>.</p>

const rollCols = (s: State, received: boolean): Col<Roll>[] => [
  { label: 'Roll ID', val: r => r.id }, { label: 'Stock in', val: r => r.date, date: true }, { label: 'Fabric', val: r => label(s, 'item', r.item), filter: true }, { label: 'Vendor', val: r => label(s, 'vendor', r.vendor), filter: true },
  { label: 'From', val: r => (r.source === 'job' ? 'Job work' : 'Purchase'), filter: true }, { label: received ? 'Qty received' : 'Qty in stock', num: true, sum: true, val: r => (received ? r.qty : r.bal) }, { label: 'Unit', val: r => unitOf(s, r.item) },
  { label: 'GSM', val: r => r.gsm }, { label: 'Width', val: r => r.width }, { label: 'Dying Shade', val: r => r.dyeShade }, { label: 'Cutting Shade', val: r => r.cutShade }, { label: 'Reserve article', val: r => r.reserve, filter: true },
  { label: 'Warehouse', val: r => label(s, 'warehouse', r.warehouse), filter: true }, { label: 'Bin', val: r => label(s, 'bin', r.bin) }, ...(received ? [{ label: 'Gate entry', val: (r: Roll) => r.inward }] : []),
]
const Rolls = ({ received }: { received: boolean }) => {
  const s = useData()
  const [open, setOpen] = useParam('open')
  const only = fabrics(s)
  const rows = s.rolls.filter(r => only.has(r.item) && (received || r.bal > 0)).reverse()
  return (
    <Page about={received ? 'Fabric taken into stock after QC. Fabric back from job work has a new roll ID.' : 'Fabric rolls in stock now.'}>
      <DataTable name={received ? 'Fabric received' : 'Fabric stock roll wise'} rows={rows} id={r => r.id} empty="No fabric roll here." onOpen={r => setOpen(r.id)} cols={rollCols(s, received)} unit={r => unitOf(s, r.item)} />
      <FileNote to="/reports/stock" />
      {open && <RollRecord id={open} onClose={() => setOpen('')} />}
    </Page>
  )
}
export const FabricReceived = () => <Rolls received />
export const FabricStock = () => <Rolls received={false} />

export const FabricStockItem = () => {
  const s = useData()
  const only = fabrics(s)
  const rows = s.masters.item.filter(i => only.has(i.id)).map(i => ({ i, in: round(s.rolls.filter(r => r.item === i.id).reduce((n, r) => n + r.qty, 0)), stock: stockOf(s, i.id), rolls: s.rolls.filter(r => r.item === i.id && r.bal > 0).length }))
  return (
    <Page about="Each fabric: received till now, issued, and in stock.">
      <DataTable name="Fabric stock item wise" rows={rows} id={r => r.i.id} empty="No fabric in the Item master." unit={r => unitOf(s, r.i.id)} cols={[
        { label: 'Fabric', val: r => r.i.name }, { label: 'Category', val: r => label(s, 'category', r.i.category), filter: true }, { label: 'Colour', val: r => label(s, 'colour', r.i.colour), filter: true },
        { label: 'Received', num: true, sum: true, val: r => r.in }, { label: 'Issued', num: true, sum: true, val: r => round(r.in - r.stock) }, { label: 'In stock', num: true, sum: true, val: r => r.stock }, { label: 'Unit', val: r => unitOf(s, r.i.id) }, { label: 'Rolls', num: true, sum: true, val: r => r.rolls },
      ]} />
      <FileNote to="/reports/stock" />
    </Page>
  )
}

export const WipStock = () => {
  const s = useData()
  return (
    <Page about="Goods back from vendors and not yet sent to the main godown.">
      <PackTable name="WIP stock" rows={s.packs.filter(p => p.loc !== 'out')} empty="No goods in WIP." extra={[{ label: 'Now at', val: p => PACK_PLACE[p.loc], filter: true }]} />
    </Page>
  )
}

/** Stock that the FG software sends. Until it does, the figures of the shortage file are shown when it is open. */
const FgStock = ({ field, title }: { field: 'main' | 'dispatch'; title: string }) => {
  const s = useData()
  const { files } = useFiles()
  const file = files.shortage
  const rows = useMemo(() => ((file ? fileSources(files) : softwareSources(s)).shortage ?? []).filter(r => r[field]), [files, file, s, field])
  const col = (label: string, key: string, more: Partial<Col<DataRow>> = {}): Col<DataRow> => ({ label, val: r => r[key] ?? null, ...more })
  return (
    <Page about="This stock belongs to the FG software. Here you can only see it.">
      <p className="data-from">{file ? <>From {file.fileName}, opened {showDate(file.loadedAt.slice(0, 10))}.</> : <>This is sample data. Open the all godown shortage report in <Link to="/files">Your ERP files</Link> to see your real stock here.</>}</p>
      <DataTable wide name={title} rows={rows} id={(_, i) => String(i)} empty="No stock." cols={[
        col('Brand', 'brand', { filter: true }), col('Category', 'category', { filter: true }), col('Item Code', 'code'), col('Item Name', 'name', { filter: true }), col('Colour', 'colour', { filter: true }), col('Cup', 'cup', { filter: true }), col('Size', 'size', { filter: true }),
        col(title, field, { num: true, sum: true }), ...(field === 'dispatch' ? [col('Pending Order', 'pending', { num: true, sum: true })] : []),
      ]} />
    </Page>
  )
}
export const MainStock = () => <FgStock field="main" title="Main godown stock" />
export const DispatchStock = () => <FgStock field="dispatch" title="Dispatch stock" />
