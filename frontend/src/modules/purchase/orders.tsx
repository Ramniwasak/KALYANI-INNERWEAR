import { useState } from 'react'
import { run, useData } from '../../api/store'
import { Btn, CodePicker, Form, FormView, Num, Page, QtyInput, Select, Text, useParam, vendorsOf } from '../../components/kit'
import * as act from '../../domain/actions'
import { skuName } from '../../domain/logic'
import { codeOf, sizesOf } from '../../domain/masters'
import type { Qty } from '../../domain/types'
import { OrderTable } from './order-list'

export const FgPurchase = () => {
  const [adding, setAdding] = useParam('new')
  return (
    <Page about="Imported finished goods. After QC they go to the unpack store, then branding." action={<Btn kind="primary" onClick={() => setAdding('1')}>New FG purchase</Btn>}>
      <OrderTable type="fg" empty="No FG purchase yet." />
      {adding && <NewFg onClose={() => setAdding('')} />}
    </Page>
  )
}

const NewFg = ({ onClose }: { onClose: () => void }) => {
  const s = useData()
  const [a, setA] = useState({ vendor: '', due: '', rate: '' })
  const [sku, setSku] = useState({ article: '', colour: '', cup: '' })
  const [q, setQ] = useState<Qty>({})
  return (
    <FormView title="New FG purchase" onClose={onClose}>
      <Form submit="Save FG purchase" onSubmit={() => {
        if (run(d => act.createFgPurchase(d, { ...a, ...sku, q, rate: Number(a.rate) }), id => `${id} saved and sent to the vendor`)) onClose()
      }}>
        <div className="grid">
          <Select label="Vendor" value={a.vendor} onChange={vendor => setA({ ...a, vendor })} options={vendorsOf(s, 'Finished goods')} />
          <Text label="Due date" type="date" value={a.due} onChange={due => setA({ ...a, due })} />
          <Num label="Rate for 1 piece" value={a.rate} onChange={rate => setA({ ...a, rate })} />
          <CodePicker label="Item code" onPick={v => { setQ(Object.fromEntries(sizesOf(s, v.article).map(k => [k, 0]))); setSku(v) }} />
        </div>
        {sku.article && <p><b>{codeOf(s, sku)}</b> {skuName(s, sku)}</p>}
        {sku.article && <QtyInput name="Pieces of each size" value={q} onChange={setQ} />}
      </Form>
    </FormView>
  )
}
