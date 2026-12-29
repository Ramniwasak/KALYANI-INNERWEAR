import { useState } from 'react'
import { run, useData } from '../../api/store'
import { Codes, codesText } from '../../components/cells'
import { DataTable, Table } from '../../components/DataTable'
import { Btn, Check, CodePicker, Form, FormView, Page, plural, QtyInput, ScanBox, showNum, Status, useParam, zero } from '../../components/kit'
import { ChallanRecord } from '../../components/records'
import * as act from '../../domain/actions'
import { linesTotal, piecesFromFabric, skuName, splitBySize, unitOf } from '../../domain/logic'
import { codeOf, label, sizesOf } from '../../domain/masters'
import type { SkuQty } from '../../domain/types'

export const FabricChallan = () => {
  const s = useData()
  const [adding, setAdding] = useParam('new')
  const [open, setOpen] = useParam('open')
  const rows = [...s.challans].reverse()
  return (
    <Page about="Issue rolls for one or more item codes, with the pieces of each size. The challan takes the rolls out of stock." action={<Btn kind="primary" onClick={() => setAdding('1')}>New challan</Btn>}>
      <DataTable name="Fabric challans" rows={rows} id={c => c.id} onOpen={c => setOpen(c.id)} empty="No fabric challan yet." cols={[
        { label: 'Challan', val: c => c.id }, { label: 'Date', val: c => c.date, date: true },
        { label: 'Item code', val: c => codesText(s, c.lines), cell: c => <Codes lines={c.lines} /> },
        { label: 'Rolls', val: c => c.rolls.map(r => `${r.id} ${label(s, 'item', r.item)}`).join(', '), cell: c => c.rolls.map(r => <div key={r.id}>{r.id}, {label(s, 'item', r.item)}, {showNum(r.qty)} {unitOf(s, r.item)}</div>) },
        { label: 'Pieces', num: true, sum: true, val: c => linesTotal(c.lines) },
        { label: 'Status', filter: true, val: c => (c.plannedOn ? 'Cut plan made' : c.issuedOn ? 'In cutting' : 'To scan'), cell: c => c.plannedOn ? <Status tone="good">Cut plan made</Status> : c.issuedOn ? <Status tone="plain">In cutting</Status> : <Status tone="wait">Scan {c.scanned.length} of {c.rolls.length}</Status> },
      ]} />
      {adding && <NewChallan onClose={() => setAdding('')} />}
      {open && <ChallanRecord id={open} onClose={() => setOpen('')} />}
    </Page>
  )
}

const NewChallan = ({ onClose }: { onClose: () => void }) => {
  const s = useData()
  const [lines, setLines] = useState<SkuQty[]>([])
  const [picked, setPicked] = useState<string[]>([])
  const bom = s.masters.bomFabric.filter(b => lines.some(l => l.article === b.article))
  const rolls = s.rolls.filter(r => r.bal > 0 && bom.some(b => b.item === r.item))
  const taken = rolls.filter(r => picked.includes(r.id))
  const each = piecesFromFabric(s, lines.map(l => l.article), taken.map(r => ({ item: r.item, qty: r.bal })))
  const drop = (i: number) => { const rest = lines.filter((_, k) => k !== i); setLines(rest); setPicked(picked.filter(id => s.masters.bomFabric.some(b => b.item === s.rolls.find(r => r.id === id)!.item && rest.some(l => l.article === b.article)))) }
  return (
    <FormView title="New fabric challan" onClose={onClose}>
      <Form submit="Make challan" onSubmit={() => { if (run(d => act.createChallan(d, { lines, rolls: picked }), id => `${id} made. Now scan the rolls to cutting.`)) onClose() }}>
        <CodePicker label="Add item code" onPick={x => { if (!lines.some(l => codeOf(s, l) === codeOf(s, x))) setLines([...lines, { ...x, q: Object.fromEntries(sizesOf(s, x.article).map(k => [k, 0])) }]) }} />
        {lines.length > 0 && <>
          <h3>Rolls in stock</h3>
          <Table rows={rolls} id={r => r.id} empty={bom.length ? 'No roll of this fabric is in stock.' : 'These articles have no BOM for fabric (M9).'} cols={[
            { label: 'Select', cell: r => <Check checked={picked.includes(r.id)} onChange={on => setPicked(on ? [...picked, r.id] : picked.filter(x => x !== r.id))}>{r.id}</Check> },
            { label: 'Fabric', cell: r => <>{label(s, 'item', r.item)}<small>{bom.find(b => b.item === r.item)?.type}{r.cutShade && `, shade ${r.cutShade}`}{r.reserve && `, for ${r.reserve}`}</small></> },
            { label: 'Qty', num: true, cell: r => `${showNum(r.bal)} ${unitOf(s, r.item)}` },
            { label: 'Bin', cell: r => `${label(s, 'warehouse', r.warehouse)} / ${label(s, 'bin', r.bin)}` },
          ]} />
          <h3>Pieces of each size</h3>
          {each > 0 && <p className="actions"><Btn onClick={() => setLines(lines.map(l => ({ ...l, q: { ...zero(l.q), ...splitBySize(s, l.article, each) } })))}>Fill from BOM</Btn><span className="hint">MAIN fabric is enough for {showNum(each * lines.length)} pcs{lines.length > 1 && `, ${showNum(each)} of each item code`}.</span></p>}
          {lines.map((l, i) => (
            <fieldset key={codeOf(s, l)} className="line">
              <legend>{codeOf(s, l)} {skuName(s, l)}</legend>
              <QtyInput name="Pieces" value={l.q} onChange={q => setLines(lines.map((x, k) => k === i ? { ...x, q } : x))} />
              <Btn kind="quiet" onClick={() => drop(i)}>Remove</Btn>
            </fieldset>
          ))}
          <p className="sum">{plural(picked.length, 'roll')} selected, <b>{showNum(linesTotal(lines))} pcs</b></p>
        </>}
      </Form>
    </FormView>
  )
}

export const ScanCutting = () => {
  const s = useData()
  const open = s.challans.filter(c => !c.issuedOn)
  return (
    <Page about="Scan each roll when it reaches cutting. When every roll of a challan is scanned, it goes to the cut plan.">
      <ScanBox label="Scan roll barcode" hint="R-0001" onScan={code => run(d => act.scanRoll(d, code), r => r.left ? `Scanned. ${plural(r.left, 'roll')} left on ${r.challan}.` : `${r.challan} is complete. Next step: cut plan.`)} />
      <h2>Waiting for scan</h2>
      <DataTable name="Rolls to scan" rows={open.flatMap(c => c.rolls.map(r => ({ c, r })))} id={x => x.r.id} empty="Every challan is scanned." cols={[
        { label: 'Roll', val: x => x.r.id }, { label: 'Challan', val: x => x.c.id, filter: true }, { label: 'Item code', val: x => codesText(s, x.c.lines), cell: x => <Codes lines={x.c.lines} /> },
        { label: 'Fabric', val: x => label(s, 'item', x.r.item), filter: true }, { label: 'Qty', num: true, val: x => x.r.qty, cell: x => `${showNum(x.r.qty)} ${unitOf(s, x.r.item)}` },
        { label: 'Status', filter: true, val: x => (x.c.scanned.includes(x.r.id) ? 'Scanned' : 'Not scanned'), cell: x => x.c.scanned.includes(x.r.id) ? <Status tone="good">Scanned</Status> : <Status tone="wait">Not scanned</Status> },
      ]} />
    </Page>
  )
}
