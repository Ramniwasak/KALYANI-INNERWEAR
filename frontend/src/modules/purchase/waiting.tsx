import { useState } from 'react'
import { useLocation } from 'react-router-dom'
import { useData } from '../../api/store'
import { DataTable, type Col } from '../../components/DataTable'
import { Btn, Page, QtyView, useParam } from '../../components/kit'
import { InwardRecord } from '../../components/records'
import * as act from '../../domain/actions'
import { days, FLOW, lineName, lineUnit, total } from '../../domain/logic'
import { label } from '../../domain/masters'
import type { FlowType, Inward, InwardStage, State } from '../../domain/types'
import { placeOf } from '../../navigation/modules'

export const lineOf = (s: State, i: Inward) => s.orders.find(o => o.id === i.order)!.lines[i.line]

export const goods = (s: State, i: Inward) => lineName(s, i.type, lineOf(s, i))

export const unit = (s: State, i: Inward) => lineUnit(s, i.type, lineOf(s, i))

export const inwardCols = (s: State): Col<Inward>[] => [
  { label: 'Gate entry', val: i => i.id }, { label: 'Date', val: i => i.date, date: true },
  { label: 'Type', val: i => FLOW[i.type] },
  { label: 'Vendor', val: i => label(s, 'vendor', i.vendor), filter: true }, { label: 'Order', val: i => i.order }, { label: "Vendor's challan", val: i => i.vendorChallan },
  { label: 'Goods', val: i => goods(s, i) },
  { label: 'Qty', num: true, val: i => total(i.q), cell: i => <QtyView q={i.q} unit={unit(s, i)} /> },
  { label: 'Days waiting', num: true, val: i => days(i.since, act.today()) },
]

export const TypeTabs = ({ rows, value, onChange }: { rows: { type: FlowType }[]; value: string; onChange: (v: string) => void }) => (
  <div className="tabs" role="group" aria-label="Type">
    {(['', 'raw', 'job', 'stitch', 'fg'] as const).map(t => (
      <Btn key={t} pressed={value === t} onClick={() => onChange(t)}>{t ? FLOW[t] : 'All'} ({rows.filter(r => !t || r.type === t).length})</Btn>
    ))}
  </div>
)

export const STAGE: Record<InwardStage, string> = { mr: 'MR pending', qc: 'QC pending', approval: 'Approval pending', stock: 'Stock in pending', reject: 'QC rejected', done: 'Finished' }

/** MR, QC check, QC approval and Stock in: one list of waiting goods, with a different form for each. */
export const Waiting = ({ stage, about, button, empty, form, extra = [] }: {
  stage: InwardStage; about: string; button: (i: Inward) => string; empty: string
  form: (i: Inward, close: () => void) => React.ReactNode; extra?: Col<Inward>[]
}) => {
  const s = useData()
  const [type, setType] = useState('')
  const [open, setOpen] = useState<string>()
  const [record, setRecord] = useParam('open')
  const { pathname } = useLocation()
  const all = s.inwards.filter(i => i.stage === stage)
  const current = all.find(i => i.id === open)
  return (
    <Page about={about}>
      <TypeTabs rows={all} value={type} onChange={setType} />
      <DataTable name={placeOf(pathname)!.page.name} rows={all.filter(i => !type || i.type === type)} id={i => i.id} empty={empty} onOpen={i => setRecord(i.id)} cols={[...inwardCols(s), ...extra]} action={i => <Btn kind="primary" onClick={() => setOpen(i.id)}>{button(i)}</Btn>} />
      {record && !current && <InwardRecord id={record} onClose={() => setRecord('')} />}
      {current && form(current, () => setOpen(undefined))}
    </Page>
  )
}
