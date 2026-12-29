import { useState } from 'react'
import { run, useData } from '../../api/store'
import { DataTable } from '../../components/DataTable'
import { Btn, Form, FormView, Num, Page, QtyInput, showNum, Text, useParam, zero } from '../../components/kit'
import { InwardRecord } from '../../components/records'
import * as act from '../../domain/actions'
import { total } from '../../domain/logic'
import { label } from '../../domain/masters'
import type { Inward } from '../../domain/types'
import { goods, inwardCols, unit, Waiting } from '../purchase/waiting'

export const QC = () => <Waiting stage="qc" about="Check the goods and write the rejected quantity, if any." button={() => 'QC check'} empty="Nothing is waiting for QC." form={(i, close) => <QCForm key={i.id} i={i} onClose={close} />} />

const QCForm = ({ i, onClose }: { i: Inward; onClose: () => void }) => {
  const s = useData()
  const [q, setQ] = useState(zero(i.q))
  const [note, setNote] = useState('')
  const bad = total(q)
  return (
    <FormView title={`QC check for ${i.id}`} onClose={onClose}>
      <Form submit="Save QC result" onSubmit={() => {
        if (run(d => act.qcCheck(d, i.id, q, note), i.type === 'raw' ? `${i.id} checked. Next step: QC approval.` : `${i.id} checked`)) onClose()
      }}>
        <p>{goods(s, i)}</p>
        <QtyInput name="Rejected quantity" unit={unit(s, i)} value={q} max={i.q} onChange={setQ} />
        <p className="sum">Good quantity <b>{showNum(total(i.q) - bad)} {unit(s, i)}</b></p>
        {bad > 0 && <Text label="Reason for rejection" value={note} onChange={setNote} />}
      </Form>
    </FormView>
  )
}

export const Approval = () => {
  const s = useData()
  return <Waiting stage="approval" about="Raw material goes to stock only after this approval." button={() => 'Decide'} empty="Nothing is waiting for approval."
    extra={[{ label: 'QC result', val: i => (total(i.qcRejected) ? `Reject ${total(i.qcRejected)} ${unit(s, i)}: ${i.note}` : 'All good'), cell: i => total(i.qcRejected) ? <span className="bad-text">Reject {showNum(total(i.qcRejected))} {unit(s, i)}: {i.note}</span> : 'All good' }]}
    form={(i, close) => {
      const bad = total(i.qcRejected), good = total(i.q) - bad
      return (
        <FormView title={`Approve ${i.id}?`} onClose={close}>
          <p>{goods(s, i)} from {label(s, 'vendor', i.vendor)}, {showNum(total(i.q))} {unit(s, i)}.</p>
          <p>{bad ? `QC rejected ${showNum(bad)} ${unit(s, i)}: ${i.note}.` : 'QC found no problem.'}</p>
          <div className="form-end">
            <Btn kind="danger" onClick={() => { if (run(d => act.approveQc(d, i.id, false), `${i.id} rejected`)) close() }}>Reject all</Btn>
            {good > 0 && <Btn kind="primary" onClick={() => { if (run(d => act.approveQc(d, i.id, true), `${showNum(good)} ${unit(s, i)} approved`)) close() }}>Approve {showNum(good)} {unit(s, i)}</Btn>}
          </div>
        </FormView>
      )
    }} />
}

export const Rejected = () => {
  const s = useData()
  const [open, setOpen] = useState<string>()
  const [record, setRecord] = useParam('open')
  const [rate, setRate] = useState('')
  const rows = s.inwards.filter(i => i.stage === 'reject')
  return (
    <Page about="For rejected raw material: agree a new price and take it in stock, or make a debit note and return it.">
      <DataTable name="QC rejected" rows={rows} id={i => i.id} empty="Nothing is rejected." onOpen={i => setRecord(i.id)} cols={[...inwardCols(s), { label: 'Reason', val: i => i.note ?? '' }, { label: 'Debit note', val: i => i.debitNo ?? 'None' }]}
        action={i => i.type !== 'raw' ? <span className="hint">On hold</span>
          : i.decision === 'debit' ? <Btn kind="primary" onClick={() => run(d => act.returnMaterial(d, i.id), `${i.id} returned to the vendor`)}>Material returned</Btn>
            : <><Btn onClick={() => run(d => act.debitNote(d, i.id), no => `Debit note ${no} made`)}>Debit note</Btn><Btn kind="primary" onClick={() => { setRate(''); setOpen(i.id) }}>New price</Btn></>} />
      {rows.some(i => i.type !== 'raw') && <p className="hint">Rejected job work, stitched and imported goods stay on hold here. What to do with them is not decided yet.</p>}
      {record && !open && <InwardRecord id={record} onClose={() => setRecord('')} />}
      {open && <FormView title={`New price for ${open}`} onClose={() => setOpen(undefined)}>
        <Form submit="Accept at this price" onSubmit={() => { if (run(d => act.negotiate(d, open, Number(rate)), `${open} accepted. Next step: stock in.`)) setOpen(undefined) }}>
          <Num label="New rate" value={rate} onChange={setRate} hint={`P.O. rate is ${showNum(rows.find(i => i.id === open)?.rate ?? 0)}`} />
        </Form>
      </FormView>}
    </Page>
  )
}
