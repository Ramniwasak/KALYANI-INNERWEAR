import { useState } from 'react'
import { run, useData } from '../../api/store'
import { Btn, CodePicker, Form, FormView, Num, Page, QtyInput, Select, showNum, Text, useParam, vendorsOf } from '../../components/kit'
import * as act from '../../domain/actions'
import { skuName, unitOf } from '../../domain/logic'
import { codeOf, sizesOf } from '../../domain/masters'
import type { Qty } from '../../domain/types'
import { OrderTable } from './order-list'

const blankLine = () => ({ key: Math.random(), item: '', article: '', qty: '', rate: '' })

export const PurchaseOrders = () => {
  const [adding, setAdding] = useParam('new')
  return (
    <Page about="Make the P.O., approve or destroy it, then send it to the vendor." action={<Btn kind="primary" onClick={() => setAdding('1')}>New P.O.</Btn>}>
      <OrderTable type="raw" empty="No P.O. yet. Make the first one with New P.O." />
      {adding && <NewPO onClose={() => setAdding('')} />}
    </Page>
  )
}

const NewPO = ({ onClose }: { onClose: () => void }) => {
  const s = useData()
  const [head, setHead] = useState({ vendor: '', due: '', terms: '' })
  const [lines, setLines] = useState([blankLine()])
  const rateOf = (vendor: string, item: string) => s.masters.vendorRate.find(r => r.vendor === vendor && r.item === item)?.rate ?? ''
  const change = (key: number, patch: Partial<ReturnType<typeof blankLine>>) => setLines(ls => ls.map(l => l.key === key ? { ...l, ...patch } : l))
  const value = lines.reduce((n, l) => n + Number(l.qty) * Number(l.rate), 0)
  return (
    <FormView title="New P.O." onClose={onClose}>
      <Form submit="Save P.O." onSubmit={() => {
        if (run(d => act.createPO(d, { ...head, lines: lines.map(l => ({ item: l.item, article: l.article, qty: Number(l.qty), rate: Number(l.rate) })) }), id => `${id} saved. It needs approval.`)) onClose()
      }}>
        <div className="grid">
          <Select label="Vendor" value={head.vendor} options={vendorsOf(s, 'Raw material')} onChange={vendor => { setHead({ ...head, vendor }); setLines(ls => ls.map(l => ({ ...l, rate: rateOf(vendor, l.item) || l.rate }))) }} />
          <Text label="Due date" type="date" value={head.due} onChange={due => setHead({ ...head, due })} />
          <Select label="Terms (optional)" value={head.terms} onChange={terms => setHead({ ...head, terms })} options={s.masters.terms} />
        </div>
        {lines.map((l, i) => (
          <fieldset key={l.key} className="line">
            <legend>Material {i + 1}</legend>
            <Select label="Material" value={l.item} onChange={item => change(l.key, { item, rate: rateOf(head.vendor, item) || l.rate })} options={s.masters.item} />
            <Select label="For article" value={l.article} onChange={article => change(l.key, { article })} options={s.masters.article} />
            <Num label="Qty" unit={unitOf(s, l.item)} value={l.qty} onChange={qty => change(l.key, { qty })} />
            <Num label="Rate" value={l.rate} onChange={rate => change(l.key, { rate })} />
            {lines.length > 1 && <Btn kind="quiet" onClick={() => setLines(ls => ls.filter(x => x.key !== l.key))}>Remove</Btn>}
          </fieldset>
        ))}
        <Btn onClick={() => setLines([...lines, blankLine()])}>Add material</Btn>
        <p className="sum">P.O. value <b>₹ {showNum(value)}</b></p>
      </Form>
    </FormView>
  )
}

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
