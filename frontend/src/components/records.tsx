import { Link } from 'react-router-dom'
import { useData } from '../api/store'
import { traceLot } from '../domain/history'
import { FLOW, lineName, lineUnit, linesTotal, skuName, total, unitOf } from '../domain/logic'
import { codeOf, label } from '../domain/masters'
import { Code, LOT_PLACE, lotLabel, PACK_PLACE, when } from './cells'
import { Table } from './DataTable'
import { Btn, Facts, FormView, History, QtyView, showNum, type LabelData } from './kit'

/** Details of one record, with its history. Opened from a list, or with ?open=<number> in the address. */
interface Props { id: string; onClose: () => void }
const Missing = ({ id, onClose }: Props) => <FormView title={`${id} not found`} onClose={onClose}><p>There is no record with this number.</p></FormView>

const Trace = ({ lot }: { lot: string }) => {
  const s = useData()
  return (
    <section><h2>Path of the LOT</h2><ol className="trace">
      {traceLot(s, lot).map((x, i) => <li key={i}><b>{x.what}</b><span>{when(x.date)}</span>{x.id === lot ? <span>{x.id}</span> : <Link to={`${x.path}?open=${x.id}`}>{x.id}</Link>}</li>)}
    </ol></section>
  )
}

export const LotRecord = ({ id, onClose, onLabel }: Props & { onLabel?: (l: LabelData[]) => void }) => {
  const s = useData()
  const l = s.lots.find(x => x.id === id)
  if (!l) return <Missing id={id} onClose={onClose} />
  return (
    <FormView title={`LOT ${l.id}`} onClose={onClose} action={onLabel && <Btn onClick={() => onLabel([lotLabel(s, l)])}>Barcode label</Btn>}>
      <Facts facts={[['Item Code', codeOf(s, l)], ['Article', skuName(s, l)], ['Pieces', <QtyView q={l.q} />], ['Now at', LOT_PLACE[l.loc]], ['Rack', l.rack], ['Shade', l.shade], ['Master code', l.person], ['Table', label(s, 'table', l.table)], ['Made on', when(l.date)]]} />
      <Trace lot={l.id} />
      <History id={l.id} />
    </FormView>
  )
}

export const PackRecord = ({ id, onClose }: Props) => {
  const s = useData()
  const p = s.packs.find(x => x.id === id)
  if (!p) return <Missing id={id} onClose={onClose} />
  return (
    <FormView title={`Goods ${p.id}`} onClose={onClose}>
      <Facts facts={[['Item Code', codeOf(s, p)], ['Article', skuName(s, p)], ['Pieces', <QtyView q={p.q} />], ['Now at', PACK_PLACE[p.loc]], ['Since', when(p.since)], ['LOT', p.lot], ['Vendor', label(s, 'vendor', p.vendor)], ['Issued on', when(p.issueDate)], ['Received by main godown', p.received ? showNum(total(p.received)) : '']]} />
      {p.kind === 'own' && <Trace lot={p.lot} />}
      <History id={p.id} />
    </FormView>
  )
}

export const RollRecord = ({ id, onClose }: Props) => {
  const s = useData()
  const r = s.rolls.find(x => x.id === id)
  if (!r) return <Missing id={id} onClose={onClose} />
  const u = unitOf(s, r.item), used = s.challans.filter(c => c.rolls.some(x => x.id === id))
  return (
    <FormView title={`Roll ${r.id}`} onClose={onClose}>
      <Facts facts={[['Item', label(s, 'item', r.item)], ['Came in', `${showNum(r.qty)} ${u}`], ['In stock now', `${showNum(r.bal)} ${u}`], ['Bin', `${label(s, 'warehouse', r.warehouse)} / ${label(s, 'bin', r.bin)}`], ['Vendor', label(s, 'vendor', r.vendor)], ['From', r.source === 'job' ? 'Job work' : 'Purchase'], ['Gate entry', r.inward], ['Stock in on', when(r.date)], ['GSM', r.gsm], ['Width', r.width], ['Dying Shade', r.dyeShade], ['Cutting Shade', r.cutShade], ['Reserve article', r.reserve], ['Remarks', r.remarks]]} />
      {used.length > 0 && <><h2>Used in</h2><ul>{used.map(c => <li key={c.id}><Link to={`/challan?open=${c.id}`}>{c.id}</Link>, {when(c.date)}</li>)}</ul></>}
      <History id={r.id} />
    </FormView>
  )
}

export const ChallanRecord = ({ id, onClose }: Props) => {
  const s = useData()
  const c = s.challans.find(x => x.id === id)
  if (!c) return <Missing id={id} onClose={onClose} />
  return (
    <FormView title={`Fabric challan ${c.id}`} onClose={onClose}>
      <Facts facts={[['Date', when(c.date)], ['Scanned to cutting', c.issuedOn ? when(c.issuedOn) : `${c.scanned.length} of ${c.rolls.length} rolls`], ['Cut plan made', when(c.plannedOn)], ['Pieces', showNum(linesTotal(c.lines))]]} />
      <h2>Item codes</h2>
      <Table rows={c.lines} id={l => codeOf(s, l)} empty="" cols={[{ label: 'Item Code', cell: l => <Code x={l} /> }, { label: 'Pieces', num: true, cell: l => <QtyView q={l.q} /> }]} />
      <h2>Rolls</h2>
      <Table rows={c.rolls} id={r => r.id} empty="" cols={[{ label: 'Roll ID', val: r => r.id }, { label: 'Fabric', val: r => label(s, 'item', r.item) }, { label: 'Qty', num: true, val: r => `${showNum(r.qty)} ${unitOf(s, r.item)}` }, { label: 'Scanned', val: r => (c.scanned.includes(r.id) ? 'Yes' : 'No') }]} />
      <History id={c.id} />
    </FormView>
  )
}

export const PlanRecord = ({ id, onClose }: Props) => {
  const s = useData()
  const p = s.plans.find(x => x.id === id)
  if (!p) return <Missing id={id} onClose={onClose} />
  return (
    <FormView title={`Cut plan ${p.id}`} onClose={onClose}>
      <Facts facts={[['Date', when(p.date)], ['Fabric challan', <Link to={`/challan?open=${p.challan}`}>{p.challan}</Link>], ['Fabric', label(s, 'item', p.fabric)], ['Fabric type', p.type], ['Layer', String(p.layer)], ['Table', label(s, 'table', p.table)], ['Master code', p.person]]} />
      <Table rows={p.lines} id={l => codeOf(s, l)} empty="" cols={[{ label: 'Item Code', cell: l => <Code x={l} /> }, { label: 'Planned', num: true, cell: l => <QtyView q={l.q} /> },
        { label: 'LOTs', cell: l => l.lots?.length ? l.lots.map(x => <div key={x}><Link to={`/lots?open=${x}`}>{x}</Link></div>) : p.type === 'ASTER' ? 'Lining, no LOT' : 'Not made' }]} />
      <History id={p.id} />
    </FormView>
  )
}

const STAGE = { mr: 'MR pending', qc: 'QC pending', approval: 'Approval pending', stock: 'Stock in pending', reject: 'QC rejected', done: 'Finished' } as const
export const InwardRecord = ({ id, onClose }: Props) => {
  const s = useData()
  const i = s.inwards.find(x => x.id === id)
  const line = s.orders.find(o => o.id === i?.order)?.lines[i?.line ?? 0]
  if (!i || !line) return <Missing id={id} onClose={onClose} />
  const u = lineUnit(s, i.type, line)
  return (
    <FormView title={`Gate entry ${i.id}`} onClose={onClose}>
      <Facts facts={[['Type', FLOW[i.type]], ['Vendor', label(s, 'vendor', i.vendor)], ['Order', i.order], ["Vendor's challan", i.vendorChallan], ['Goods', lineName(s, i.type, line)], ['Qty', <QtyView q={i.q} unit={u} />], ['Now at', STAGE[i.stage]], ['Gate date', when(i.date)], ['MR', i.mrNo ? `${i.mrNo}, ${when(i.mrDate)}` : ''], ['QC', i.qcNo ? `${i.qcNo}, ${when(i.qcDate)}` : ''], ['Rejected', i.qcRejected && total(i.qcRejected) ? `${showNum(total(i.qcRejected))} ${u}, ${i.note ?? ''}` : ''], ['Debit note', i.debitNo ?? '']]} />
      <History id={i.id} />
    </FormView>
  )
}
