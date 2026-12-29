import { useState } from 'react'
import { run, useData } from '../../api/store'
import { Btn, Form, FormView, Num, Page, Select, Text, useParam, vendorsOf } from '../../components/kit'
import * as act from '../../domain/actions'
import { materialForJob, unitOf } from '../../domain/logic'
import { Needs, OrderTable } from '../purchase/order-list'

export const JobWork = () => {
  const [adding, setAdding] = useParam('new')
  return (
    <Page about="Send grey or white fabric for colouring. It comes back through gate entry, MR and QC, and gets a new roll ID." action={<Btn kind="primary" onClick={() => setAdding('1')}>New order</Btn>}>
      <OrderTable type="job" empty="No subcontracting order yet." />
      {adding && <NewJob onClose={() => setAdding('')} />}
    </Page>
  )
}

const NewJob = ({ onClose }: { onClose: () => void }) => {
  const s = useData()
  const [a, setA] = useState({ vendor: '', due: '', item: '', qty: '', rate: '' })
  const rateOf = (vendor: string, item: string) => s.masters.jobRate.find(r => r.vendor === vendor && r.item === item)?.rate
  const outputs = s.masters.item.filter(i => s.masters.bomJob.some(b => b.output === i.id))
  const needs = a.item && Number(a.qty) > 0 ? materialForJob(s, a.item, Number(a.qty)) : []
  return (
    <FormView title="New subcontracting order" onClose={onClose}>
      <Form submit="Issue material to vendor" onSubmit={() => {
        if (run(d => act.createJob(d, { ...a, qty: Number(a.qty), rate: Number(a.rate) }), id => `${id} made and material issued`)) onClose()
      }}>
        <div className="grid">
          <Select label="Vendor" value={a.vendor} onChange={vendor => setA({ ...a, vendor, rate: rateOf(vendor, a.item) ?? a.rate })} options={vendorsOf(s, 'Job work')} />
          <Text label="Due date" type="date" value={a.due} onChange={due => setA({ ...a, due })} />
          <Select label="Item you want back" value={a.item} onChange={item => setA({ ...a, item, rate: rateOf(a.vendor, item) ?? a.rate })} options={outputs} hint="Items that have a subcontracting BOM (M12)" />
          <Num label="Qty" unit={unitOf(s, a.item)} value={a.qty} onChange={qty => setA({ ...a, qty })} />
          <Num label="Rate" value={a.rate} onChange={rate => setA({ ...a, rate })} />
        </div>
        {needs.length > 0 && <><h3>Material to send, from BOM</h3><Needs needs={needs} /></>}
      </Form>
    </FormView>
  )
}
