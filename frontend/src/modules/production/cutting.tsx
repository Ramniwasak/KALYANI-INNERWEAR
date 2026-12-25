import { useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { run, useData } from '../../api/store'
import { Code, Codes, codesText, LOT_PLACE, lotCols } from '../../components/cells'
import { DataTable } from '../../components/DataTable'
import { Btn, Form, FormView, Labels, Num, Page, plural, QtyInput, QtyView, ScanBox, Select, showNum, Status, Text, useParam, type LabelData } from '../../components/kit'
import { LotRecord, PlanRecord } from '../../components/records'
import * as act from '../../domain/actions'
import { linesTotal, skuName, total, unitOf } from '../../domain/logic'
import { codeOf, label } from '../../domain/masters'
import { openLines } from '../../domain/sources'
import type { Challan, CutPlan, FabricType, Lot, Qty, SkuQty } from '../../domain/types'

const lotState = (p: CutPlan) => (p.type === 'ASTER' ? 'Lining, no LOT' : p.lines.every(l => l.lots) ? 'Made' : 'To make')

export const CutPlans = () => {
  const s = useData()
  const [open, setOpen] = useState<string>()
  const [record, setRecord] = useParam('open')
  const waiting = s.challans.filter(c => c.issuedOn && !c.plannedOn)
  const current = waiting.find(c => c.id === open)
  return (
    <Page about="Decide who cuts how much, at which table and in which layer.">
      <h2>Fabric waiting for a cut plan</h2>
      <DataTable name="Waiting for cut plan" rows={waiting} id={c => c.id} empty="No fabric is waiting for a cut plan." cols={[
        { label: 'Challan', val: c => c.id }, { label: 'Issued', val: c => c.issuedOn!, date: true }, { label: 'Item code', val: c => codesText(s, c.lines), cell: c => <Codes lines={c.lines} /> },
        { label: 'Fabric', val: c => c.rolls.map(r => label(s, 'item', r.item)).join(', '), cell: c => c.rolls.map(r => <div key={r.id}>{label(s, 'item', r.item)}, {showNum(r.qty)} {unitOf(s, r.item)}</div>) },
        { label: 'Pieces', num: true, sum: true, val: c => linesTotal(c.lines) },
      ]} action={c => <Btn kind="primary" onClick={() => setOpen(c.id)}>Make cut plan</Btn>} />
      <h2>Cut plans</h2>
      <DataTable name="Cut plans" rows={[...s.plans].reverse()} id={p => p.id} onOpen={p => setRecord(p.id)} empty="No cut plan yet." cols={[
        { label: 'Cut plan', val: p => p.id }, { label: 'Date', val: p => p.date, date: true }, { label: 'Challan', val: p => p.challan }, { label: 'Item code', val: p => codesText(s, p.lines), cell: p => <Codes lines={p.lines} /> },
        { label: 'Fabric', val: p => label(s, 'item', p.fabric), filter: true }, { label: 'Fabric type', val: p => p.type, filter: true }, { label: 'Layer', num: true, val: p => p.layer },
        { label: 'Table', val: p => label(s, 'table', p.table), filter: true }, { label: 'Master code', val: p => p.person, filter: true },
        { label: 'Pieces', num: true, sum: true, val: p => linesTotal(p.lines) },
        { label: 'LOTs', filter: true, val: p => lotState(p), cell: p => <Status tone={lotState(p) === 'Made' ? 'good' : lotState(p) === 'To make' ? 'wait' : 'plain'}>{lotState(p)}</Status> },
      ]} />
      {current && <PlanForm c={current} onClose={() => setOpen(undefined)} />}
      {record && !current && <PlanRecord id={record} onClose={() => setRecord('')} />}
    </Page>
  )
}

const PlanForm = ({ c, onClose }: { c: Challan; onClose: () => void }) => {
  const s = useData()
  const fabrics = [...new Set(c.rolls.map(r => r.item))]
  const typeOf = (fabric: string) => (s.masters.bomFabric.find(b => b.item === fabric && c.lines.some(l => l.article === b.article))?.type ?? 'MAIN') as FabricType
  const start = [...fabrics].sort((a, b) => Number(typeOf(b) === 'MAIN') - Number(typeOf(a) === 'MAIN'))
  const [rows, setRows] = useState(start.map((fabric, key) => ({ key, fabric, type: typeOf(fabric), layer: String(key + 1), table: '', person: '', lines: c.lines })))
  const change = (key: number, patch: object) => setRows(rs => rs.map(r => r.key === key ? { ...r, ...patch } : r))
  const main = rows.filter(r => r.type === 'MAIN').reduce((n, r) => n + linesTotal(r.lines), 0), issued = linesTotal(c.lines)
  const left = c.lines.map(l => ({ ...l, q: Object.fromEntries(Object.entries(l.q).map(([k, n]) => [k, Math.max(0, n - rows.filter(r => r.type === 'MAIN').reduce((a, r) => a + (r.lines.find(x => codeOf(s, x) === codeOf(s, l))?.q[k] ?? 0), 0))])) }))
  return (
    <FormView title={`Cut plan for ${c.id}`} onClose={onClose}>
      <Form submit="Save cut plan" onSubmit={() => {
        if (run(d => act.createPlans(d, c.id, rows.map(({ key: _, layer, ...r }) => ({ ...r, layer: Number(layer) }))), ids => `${ids.join(', ')} saved. Next step: make LOTs.`)) onClose()
      }}>
        <p>Fabric is issued for {showNum(issued)} pcs. Every row gets its own cut plan number.</p>
        {rows.map((r, i) => (
          <fieldset key={r.key} className="line">
            <legend>Row {i + 1}</legend>
            <Select label="Fabric" value={r.fabric} onChange={fabric => change(r.key, { fabric, type: typeOf(fabric) })} options={fabrics.map(id => ({ id, name: label(s, 'item', id) }))} />
            <Select label="Fabric type" value={r.type} onChange={type => change(r.key, { type: type || 'MAIN' })} options={[{ id: 'MAIN', name: 'MAIN' }, { id: 'ASTER', name: 'ASTER (lining)' }]} />
            <Num label="Layer" value={r.layer} onChange={layer => change(r.key, { layer })} />
            <Select label="Table" value={r.table} onChange={table => change(r.key, { table })} options={s.masters.table} />
            <Text label="Master code" value={r.person} onChange={person => change(r.key, { person })} hint="Who cuts it" />
            {r.lines.map((l, k) => <QtyInput key={codeOf(s, l)} name={`${codeOf(s, l)} ${skuName(s, l)}`} value={l.q} onChange={q => change(r.key, { lines: r.lines.map((x, n) => n === k ? { ...x, q } : x) })} />)}
            {rows.length > 1 && <Btn kind="quiet" onClick={() => setRows(rows.filter(x => x.key !== r.key))}>Remove row</Btn>}
          </fieldset>
        ))}
        <Btn onClick={() => setRows([...rows, { ...rows[0], key: Math.max(...rows.map(r => r.key)) + 1, table: '', person: '', lines: left }])}>Add row</Btn>
        <p className="sum">Planned from MAIN fabric <b className={main > issued ? 'bad-text' : ''}>{showNum(main)} of {showNum(issued)} pcs</b></p>
      </Form>
    </FormView>
  )
}

export const MakeLots = () => {
  const s = useData()
  const [open, setOpen] = useState<{ plan: string; line: number }>()
  const [labels, setLabels] = useState<LabelData[]>()
  const [record, setRecord] = useParam('open')
  const lots = [...s.lots].reverse()
  const waiting = openLines(s).filter(x => x.p.type === 'MAIN')
  const current = waiting.find(x => x.p.id === open?.plan && x.i === open.line)
  return (
    <Page about="When cutting is done, write the real pieces of each LOT. Every LOT gets its number and barcode.">
      <h2>Cut plans without LOT</h2>
      <DataTable name="Cut plans without LOT" rows={waiting} id={x => `${x.p.id}-${x.i}`} empty="Every cut plan has its LOTs." cols={[
        { label: 'Cut plan', val: x => x.p.id }, { label: 'Date', val: x => x.p.date, date: true }, { label: 'Item code', val: x => codesText(s, [x.line]), cell: x => <Code x={x.line} /> },
        { label: 'Table', val: x => label(s, 'table', x.p.table), filter: true }, { label: 'Master code', val: x => x.p.person, filter: true }, { label: 'Planned', num: true, sum: true, val: x => total(x.line.q), cell: x => <QtyView q={x.line.q} /> },
      ]} action={x => <Btn kind="primary" onClick={() => setOpen({ plan: x.p.id, line: x.i })}>Make LOTs</Btn>} />
      <h2>LOTs</h2>
      <DataTable name="LOTs" rows={lots} id={l => l.id} onOpen={l => setRecord(l.id)} empty="No LOT yet." cols={lotCols(s, lots, [{ label: 'Status', filter: true, val: l => LOT_PLACE[l.loc], cell: l => <Status tone={l.loc === 'ready' ? 'wait' : 'good'}>{LOT_PLACE[l.loc]}</Status> }])} />
      {current && <LotForm plan={current.p.id} line={current.i} sku={current.line} onClose={() => setOpen(undefined)} onLabels={setLabels} />}
      {record && !current && <LotRecord id={record} onClose={() => setRecord('')} onLabel={setLabels} />}
      {labels && <Labels labels={labels} onClose={() => setLabels(undefined)} />}
    </Page>
  )
}

const LotForm = ({ plan, line, sku, onClose, onLabels }: { plan: string; line: number; sku: SkuQty; onClose: () => void; onLabels: (l: LabelData[]) => void }) => {
  const s = useData()
  const [lots, setLots] = useState<{ q: Qty; shade: string }[]>([{ q: sku.q, shade: '' }])
  const cut = lots.reduce((n, l) => n + total(l.q), 0), planned = total(sku.q)
  const change = (i: number, patch: object) => setLots(lots.map((l, k) => k === i ? { ...l, ...patch } : l))
  const left = Object.fromEntries(Object.entries(sku.q).map(([k, n]) => [k, Math.max(0, n - lots.reduce((a, l) => a + (l.q[k] ?? 0), 0))]))
  return (
    <FormView title={`Make LOTs from ${plan}`} onClose={onClose}>
      <Form submit={`Make ${plural(lots.length, 'LOT')} and ${lots.length === 1 ? 'barcode' : 'barcodes'}`} onSubmit={() => {
        const done = run(d => act.makeLots(d, plan, line, lots), ids => `${ids.join(', ')} made`)
        if (done) { onClose(); onLabels(done.result.map((code, i) => ({ code, lines: [`${codeOf(s, sku)} ${skuName(s, sku)}`, `${showNum(total(lots[i].q))} pcs`] }))) }
      }}>
        <p><b>{codeOf(s, sku)}</b> {skuName(s, sku)}</p>
        {lots.map((l, i) => (
          <fieldset key={i} className="line">
            <legend>LOT {i + 1}</legend>
            <Text label="Shade no" value={l.shade} onChange={shade => change(i, { shade })} />
            <QtyInput name="Pieces really cut" value={l.q} onChange={q => change(i, { q })} />
          </fieldset>
        ))}
        <div className="actions">
          <Btn onClick={() => setLots([...lots, { q: left, shade: lots.at(-1)!.shade }])}>Add LOT</Btn>
          {lots.length > 1 && <Btn kind="quiet" onClick={() => setLots(lots.slice(0, -1))}>Remove last</Btn>}
        </div>
        <p className="sum">Cut <b className={cut > planned ? 'bad-text' : ''}>{showNum(cut)}</b> of {showNum(planned)} planned pcs</p>
      </Form>
    </FormView>
  )
}

const LotTable = ({ name, rows, empty, action, rack }: { name: string; rows: Lot[]; empty: string; action?: (l: Lot) => ReactNode; rack?: boolean }) => {
  const s = useData()
  const go = useNavigate()
  return <DataTable name={name} rows={rows} id={l => l.id} empty={empty} action={action} onOpen={l => go(`/lots?open=${l.id}`)} cols={lotCols(s, rows, rack ? [{ label: 'Rack', val: l => l.rack, filter: true }] : [])} />
}

export const Cutted1 = () => {
  const s = useData()
  const [rack, setRack] = useState('')
  const take = (id: string) => run(d => act.moveLot(d, id, 'cutted1', rack), `${id.trim().toUpperCase()} is in Cutted 1, rack ${rack.toUpperCase()}`)
  return (
    <Page about="Store of cut fabric. Enter the rack, then scan the LOTs that you put there.">
      <div className="search"><Text label="Rack number" value={rack} onChange={setRack} hint="It stays the same for the next LOTs until you change it." /></div>
      <ScanBox label="Scan LOT barcode to receive" hint="NK-00001" onScan={take} />
      <h2>Ready LOTs, not received</h2>
      <LotTable name="Ready LOTs" rows={s.lots.filter(l => l.loc === 'ready')} empty="Every ready LOT is received." action={l => <Btn kind="primary" onClick={() => take(l.id)}>Receive</Btn>} />
      <h2>In Cutted 1</h2>
      <LotTable name="Cutted 1" rows={s.lots.filter(l => l.loc === 'cutted1')} empty="Cutted 1 is empty." rack />
    </Page>
  )
}

export const Cutted2 = () => {
  const s = useData()
  const take = (id: string) => run(d => act.moveLot(d, id, 'cutted2'), `${id.trim().toUpperCase()} is in Cutted 2`)
  return (
    <Page about="LOTs that go to stitching vendors. Scan the LOT when Cutted 1 gives it.">
      <ScanBox label="Scan LOT barcode to take from Cutted 1" hint="NK-00001" onScan={take} />
      <h2>Waiting in Cutted 1</h2>
      <LotTable name="Waiting in Cutted 1" rows={s.lots.filter(l => l.loc === 'cutted1')} empty="No LOT is waiting in Cutted 1." action={l => <Btn kind="primary" onClick={() => take(l.id)}>Take to Cutted 2</Btn>} />
      <h2>In Cutted 2</h2>
      <LotTable name="Cutted 2" rows={s.lots.filter(l => l.loc === 'cutted2')} empty="Cutted 2 is empty." />
    </Page>
  )
}
