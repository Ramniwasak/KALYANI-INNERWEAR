import type { ReactNode } from 'react'
import * as act from '../domain/actions'
import { packGap, skuName, total } from '../domain/logic'
import { codeOf, label } from '../domain/masters'
import type { Pack } from '../domain/types'
import { run, useData } from '../store'
import { Page, QtyView, ScanBox, showDate, showNum, Status, Table } from '../ui/kit'

const PackTable = ({ rows, empty, action }: { rows: Pack[]; empty: string; action?: (p: Pack) => ReactNode }) => {
  const s = useData()
  return <Table rows={rows} id={p => p.id} empty={empty} action={action} cols={[
    { label: 'Goods ID', cell: p => <><b>{p.id}</b><small>{p.kind === 'fg' ? 'Imported' : 'Own'}, since {showDate(p.since)}</small></> },
    { label: 'Lot', cell: p => <>{p.lot}<small>Issued {showDate(p.issueDate)}</small></> },
    { label: 'Item code', cell: p => <><b>{codeOf(s, p)}</b><small className="wrap">{skuName(s, p)}</small></> },
    { label: 'Vendor', cell: p => label(s, 'vendor', p.vendor) },
    { label: 'Qty', num: true, cell: p => <QtyView q={p.q} /> },
  ]} />
}

export const Unpack = () => {
  const s = useData()
  return (
    <Page about="Goods back from vendors, kept by lot. Own lots go to WIP packing, imported goods go to branding.">
      <PackTable rows={s.packs.filter(p => p.loc === 'unpack')} empty="The unpack store is empty." action={p => p.kind === 'fg'
        ? <button className="primary" onClick={() => run(d => act.movePack(d, p.id, 'branding'), `${p.id} sent to branding`)}>To branding</button>
        : <button className="primary" onClick={() => run(d => act.movePack(d, p.id, 'wip'), `${p.id} sent to WIP packing`)}>To WIP packing</button>} />
    </Page>
  )
}

export const Branding = () => {
  const s = useData()
  return (
    <Page about="Imported goods get our brand here, then go to WIP packing.">
      <PackTable rows={s.packs.filter(p => p.loc === 'branding')} empty="Nothing is in branding." action={p => <button className="primary" onClick={() => run(d => act.movePack(d, p.id, 'wip'), `${p.id} sent to WIP packing`)}>Branding done</button>} />
    </Page>
  )
}

export const Wip = () => {
  const s = useData()
  return (
    <Page about="Pack the goods, then mark them packed so they can be scanned out.">
      <PackTable rows={s.packs.filter(p => p.loc === 'wip')} empty="Nothing is waiting for packing." action={p => <button className="primary" onClick={() => run(d => act.movePack(d, p.id, 'packed'), `${p.id} packed. Next step: scan out.`)}>Packed</button>} />
    </Page>
  )
}

export const ScanOut = () => {
  const s = useData()
  const out = (id: string) => run(d => act.scanOut(d, id), `${id.trim().toUpperCase()} scanned out to the main godown`)
  return (
    <Page about="Last step of this software. The main godown receives the goods in the FG software.">
      <ScanBox label="Scan goods barcode" hint="U-0001" onScan={out} />
      <h2>Packed, ready to go out</h2>
      <PackTable rows={s.packs.filter(p => p.loc === 'packed')} empty="Nothing is ready. First pack goods in WIP packing." action={p => <button className="primary" onClick={() => out(p.id)}>Scan out</button>} />
      <h2>Sent to main godown</h2>
      <Table rows={s.packs.filter(p => p.loc === 'out').reverse()} id={p => p.id} empty="Nothing is scanned out yet." cols={[
        { label: 'Goods ID', cell: p => <><b>{p.id}</b><small>Out {showDate(p.since)}</small></> }, { label: 'Item code', cell: p => <><b>{codeOf(s, p)}</b><small className="wrap">{skuName(s, p)}</small></> },
        { label: 'Scanned out', num: true, cell: p => showNum(total(p.q)) }, { label: 'Received', num: true, cell: p => p.received ? showNum(total(p.received)) : '' },
        { label: 'Status', cell: p => { const gap = packGap(p); return gap === null ? <Status tone="wait">Not received yet</Status> : gap ? <Status tone="bad">Gap {showNum(gap)} pcs</Status> : <Status tone="good">Matched</Status> } },
      ]} />
    </Page>
  )
}
