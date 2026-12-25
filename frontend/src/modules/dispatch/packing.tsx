import { useState, type ReactNode } from 'react'
import { run, useData } from '../../api/store'
import { packCols } from '../../components/cells'
import { DataTable, type Col } from '../../components/DataTable'
import { Btn, Page, ScanBox, showNum, Status } from '../../components/kit'
import { PackRecord } from '../../components/records'
import * as act from '../../domain/actions'
import { packGap, total } from '../../domain/logic'
import type { Pack } from '../../domain/types'

export const PackTable = ({ name, rows, empty, action, extra = [] }: { name: string; rows: Pack[]; empty: string; action?: (p: Pack) => ReactNode; extra?: Col<Pack>[] }) => {
  const s = useData()
  const [open, setOpen] = useState<string>()
  return <>
    <DataTable name={name} rows={rows} id={p => p.id} empty={empty} action={action} onOpen={p => setOpen(p.id)} cols={[...packCols(s, rows), ...extra]} />
    {open && <PackRecord id={open} onClose={() => setOpen(undefined)} />}
  </>
}

/** Goods sent to the main godown, and what the main godown received. */
export const SentOut = () => {
  const s = useData()
  return <PackTable name="Sent to main godown" rows={s.packs.filter(p => p.loc === 'out').reverse()} empty="Nothing is scanned out yet." extra={[
    { label: 'Received', num: true, sum: true, val: p => (p.received ? total(p.received) : null) },
    { label: 'Status', filter: true, val: p => gapText(p), cell: p => { const gap = packGap(p); return <Status tone={gap === null ? 'wait' : gap ? 'bad' : 'good'}>{gapText(p)}</Status> } },
  ]} />
}
const gapText = (p: Pack) => { const gap = packGap(p); return gap === null ? 'Not received yet' : gap ? `Gap ${showNum(gap)} pcs` : 'Matched' }

export const Unpack = () => {
  const s = useData()
  return (
    <Page about="Goods back from vendors, kept by LOT. Own LOTs go to WIP packing, imported goods go to branding.">
      <PackTable name="Unpack store" rows={s.packs.filter(p => p.loc === 'unpack')} empty="The unpack store is empty." action={p => p.kind === 'fg'
        ? <Btn kind="primary" onClick={() => run(d => act.movePack(d, p.id, 'branding'), `${p.id} sent to branding`)}>To branding</Btn>
        : <Btn kind="primary" onClick={() => run(d => act.movePack(d, p.id, 'wip'), `${p.id} sent to WIP packing`)}>To WIP packing</Btn>} />
    </Page>
  )
}

export const Branding = () => {
  const s = useData()
  return (
    <Page about="Imported goods get our brand here, then go to WIP packing.">
      <PackTable name="Branding" rows={s.packs.filter(p => p.loc === 'branding')} empty="Nothing is in branding." action={p => <Btn kind="primary" onClick={() => run(d => act.movePack(d, p.id, 'wip'), `${p.id} sent to WIP packing`)}>Branding done</Btn>} />
    </Page>
  )
}

export const Wip = () => {
  const s = useData()
  return (
    <Page about="Pack the goods, then mark them packed so they can be scanned out.">
      <PackTable name="WIP packing" rows={s.packs.filter(p => p.loc === 'wip')} empty="Nothing is waiting for packing." action={p => <Btn kind="primary" onClick={() => run(d => act.movePack(d, p.id, 'packed'), `${p.id} packed. Next step: scan out.`)}>Packed</Btn>} />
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
      <PackTable name="Ready to go out" rows={s.packs.filter(p => p.loc === 'packed')} empty="Nothing is ready. First pack goods in WIP packing." action={p => <Btn kind="primary" onClick={() => out(p.id)}>Scan out</Btn>} />
      <h2>Sent to main godown</h2>
      <SentOut />
    </Page>
  )
}
