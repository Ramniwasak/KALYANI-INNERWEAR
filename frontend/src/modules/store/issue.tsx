import Autocomplete from '@mui/material/Autocomplete'
import IconButton from '@mui/material/IconButton'
import OutlinedInput from '@mui/material/OutlinedInput'
import TextField from '@mui/material/TextField'
import { Plus, Printer, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { say } from '../../api/store'
import { DataTable, Table } from '../../components/DataTable'
import { Btn, Facts, Field, Form, FormView, LoadError, Num, Page, ScanBox, Section, Select, showDate, Steps, Text, useParam } from '../../components/kit'
import { RecordWait } from '../../components/wait'
import { today } from '../../domain/actions'
import { qtyByUnit } from '../../domain/po'
import { availableAs, boughtIn, byItem, itemName, joinPicks, showQty, takeFrom, type Issue, type IssueLists, type Pick, type Roll, type ScanLine } from '../../domain/store'
import { inUnit, unitName, type Kind, type Measured } from '../../domain/units'
import { Documents } from '../chat/documents'
import { CancelBtn, CancelDoc, ItemCell, Mark, Other, Qty, Record, showWhen, Trail, useFormKey, useStorePage, type Act } from './common'
import { Also, UnitPick } from './units'

/** The Issue Unit of the item, or else the unit it was bought in. Without GSM and width a roll in KG stays in KG. */
const first = (i: Measured & { issueUnit: Kind | '' }, bought: Kind | ''): Kind | '' => (i.issueUnit && inUnit(i, '1', i.kind, i.issueUnit) ? i.issueUnit : bought)
const goesTo = (i: Issue) => i.vendor || i.to

export const MaterialIssue = () => {
  const { data, error, loading, reload, act, busy, may, older } = useStorePage<{ issues: Issue[]; lists: IssueLists | null }>('issue')
  const [open, setOpen] = useParam('open')
  const [cancelling, setCancelling] = useState(false)
  const current = data?.issues.find(i => i.id === open), scanned = current?.lines.filter(l => l.scannedOn).length ?? 0
  const fresh = <Btn kind="primary" icon={<Plus size={18} />} disabled={!data} onClick={() => setOpen('new')}>New issue</Btn>
  return (
    <Page about="Give material to cutting or to a vendor. Only available stock can go out, and it is deducted at once." action={may('add') && fresh}>
      <LoadError error={error} old={!!data} loading={loading} retry={reload} />
      {(data || !error) && <DataTable tick quick="Status" name="Material issue" rows={data?.issues} id={i => i.id} empty="Nothing was issued yet." first={may('add') && fresh} onOpen={i => setOpen(i.id)} cols={[
        { label: 'Issue No', val: i => i.id }, { label: 'Date', val: i => i.date, date: true }, { label: 'To', val: goesTo, filter: true }, { label: 'For Article', val: i => i.article, filter: true }, { label: 'Lot or order no', val: i => i.reference },
        { label: 'Items', val: i => [...new Set(i.lines.map(itemName))].join(', ') }, { label: 'Qty', num: true, val: i => qtyByUnit(i.lines) }, { label: 'Status', filter: true, order: ['Issued', 'Completed', 'Cancelled'], val: i => i.status, cell: i => <Mark status={i.status} /> }, { label: 'Made by', val: i => i.madeBy, filter: true },
      ]} />}
      {older}
      {open === 'new' && data?.lists && may('add') && <IssueForm lists={data.lists} act={act} busy={!!busy} onClose={() => setOpen('')} onDone={setOpen} />}
      {open && !data && !error && <FormView plain title="Material issue" onClose={() => setOpen('')}><RecordWait /></FormView>}
      {current && <FormView plain title={current.id} mark={<Mark status={current.status} />} onClose={() => setOpen('')} action={<Btn icon={<Printer size={16} />} onClick={() => window.print()}>Print</Btn>}>
        <Record side={<>
          <section className="panel"><h2>Progress</h2><Steps steps={current.status === 'Cancelled' ? [{ name: 'Cancelled', state: 'bad' }] : [{ name: 'Issued', state: 'done', more: `by ${current.madeBy}` },
            ...(current.to === 'Cutting' ? [{ name: 'Scanned at cutting', state: current.status === 'Completed' ? 'done' as const : 'next' as const, more: `${scanned} of ${current.lines.length}` }] : [{ name: `With ${current.vendor}`, state: 'done' as const }])]} /></section>
          <Documents page="issue" code={current.id} />
          <Trail id={current.id} at={`${current.savedOn} ${scanned}`} />
          {current.status !== 'Cancelled' && may('delete') && <Other><CancelBtn onClick={() => setCancelling(true)} /></Other>}
        </>}>
          <div className="panel">
            <Facts facts={[['To', goesTo(current)], ['Date', showDate(current.date)], ['For Article', current.article], ['Lot or order no', current.reference], ['Remarks', current.remarks], ['Total Qty', qtyByUnit(current.lines)]]} />
            <Table rows={current.lines} id={l => String(l.id)} empty="" cols={[{ label: 'Roll ID', cell: l => <b>{l.stock}</b> }, { label: 'Item', cell: l => <ItemCell i={l} /> }, { label: 'Qty', num: true, cell: l => <><Qty n={l.qty} unit={l.unit} />{l.unit !== l.stockUnit && <small className="nowrap">= {showQty(l.stockQty)} {l.stockUnit}</small>}</> },
              ...(current.lines.some(l => l.kind) ? [{ label: 'GSM', num: true, cell: (l: Issue['lines'][number]) => l.kind && l.gsm }, { label: 'Width (IN)', num: true, cell: (l: Issue['lines'][number]) => l.kind && l.width }] : []),
              ...(current.to === 'Cutting' ? [{ label: 'Scanned', cell: (l: Issue['lines'][number]) => l.scannedOn && <>{l.scannedBy}<small>{showWhen(l.scannedOn)}</small></> }] : []), { label: 'Came back', num: true, cell: l => (Number(l.returned) ? <Qty n={l.returned} unit={l.unit} /> : '') }]} />
          </div>
        </Record>
      </FormView>}
      {current && cancelling && <CancelDoc id={current.id} savedOn={current.savedOn} act={act} onClose={() => setCancelling(false)} text="All of it goes back into the available stock." />}
    </Page>
  )
}

const IssueForm = ({ lists, act, busy, onClose, onDone }: { lists: IssueLists; act: Act; busy: boolean; onClose: () => void; onDone: (id: string) => void }) => {
  const form = useFormKey()
  const [v, setV] = useState({ to: 'Cutting', vendor: '', date: today(), article: '', reference: '', remarks: '' })
  const [picks, setPicks] = useState<Pick[]>([])
  const [item, setItem] = useState(''), [qty, setQty] = useState(''), [unit, setUnit] = useState<Kind | ''>('')
  const p = (key: keyof typeof v) => ({ value: v[key], onChange: (x: string) => setV(old => ({ ...old, [key]: x })) })
  const items = useMemo(() => byItem(lists.rolls), [lists.rolls]), rolls = useMemo(() => new Map(lists.rolls.map(r => [r.id, r])), [lists.rolls])
  const chosen = items.find(i => i.item === item), newest = lists.newestFirst.includes(item)
  /** All rolls bought in one unit: that one. */
  const boughtOf = (x: Measured & { item: string }) => { const all = new Set(lists.rolls.filter(r => r.item === x.item).map(boughtIn)); return all.size === 1 ? [...all][0] : x.kind }
  const scan = (text: string) => {
    const roll = rolls.get(text.trim().toUpperCase())
    if (!roll) return say(`${text.trim()} is not in the available stock`, true)
    if (picks.some(x => x.stock === roll.id)) return say(`${roll.id} is in the list already`, true)
    setPicks([...picks, { stock: roll.id, qty: availableAs(roll, first(roll, boughtIn(roll))), unit: first(roll, boughtIn(roll)) }])
  }
  const take = () => {
    if (!chosen || !(Number(qty) > 0)) return say('Choose the item and type the quantity', true)
    const { picks: more, short } = takeFrom(lists.rolls, item, Number(qty), newest, unit, picks)
    if (short) return say(`${showQty(short)} ${unitName(chosen, unit)} is missing. Only the available stock can go out.`, true)
    setPicks(joinPicks(picks, more, lists.rolls)); setQty(''); setItem('')
  }
  const availableOf = (r: Roll, x: Pick) => availableAs(r, x.unit)
  /** The same material in another unit. */
  const turn = (r: Roll, x: Pick, to: Kind) => {
    const all = Number(x.qty) === Number(availableOf(r, x)), next = all ? availableAs(r, to) : inUnit(r, x.qty, x.unit, to)
    if (x.qty && !next) return say(`GSM and Width (IN) of ${r.id} are missing, so it stays in ${unitName(r, x.unit)}`, true)
    setPicks(picks.map(y => (y.stock === x.stock ? { ...y, qty: next, unit: to } : y)))
  }
  const save = async () => {
    if (!picks.length) return say('Add at least one roll', true)
    const id = await act('save', { ...v, vendor: v.to === 'Vendor' ? v.vendor : '', form, lines: picks }, x => `${x} is issued. The stock is deducted.`)
    if (id) onDone(id)
  }
  return (
    <FormView title="New Material issue" onClose={onClose} plain><div className="panel po-form issue-form">
      <Section title="Choose the material"><div className="issue-pick">
        <ScanBox label="Scan or type a roll" hint="F0101270001" onScan={scan} />
        <div className="by-item"><b>Or take a quantity of an item</b>
          <Field label="Item" hint={chosen && `Available ${showQty(chosen.available)} ${chosen.unit}${(['KG', 'MTR', 'YD'] as const).filter(k => chosen.kind && k !== chosen.kind && chosen.in[k] !== null).map(k => ` = ${showQty(chosen.in[k]!)} ${k}`).join('')} in ${chosen.rolls} rolls. The ${newest ? 'newest' : 'oldest'} is taken first.`}>{id => <Autocomplete id={id} size="small" options={items} value={chosen ?? null} onChange={(_, x) => { setItem(x?.item ?? ''); setUnit(x ? first(x, boughtOf(x)) : '') }} getOptionLabel={itemName} getOptionKey={x => x.item} isOptionEqualToValue={(a, b) => a.item === b.item} noOptionsText="Nothing is available"
            renderOption={({ key, ...x }, o) => <li key={key} {...x}><span>{itemName(o)}<small>{o.item}, {showQty(o.available)} {o.unit}</small></span></li>} renderInput={x => <TextField {...x} />} />}</Field>
          <div className="qty-add"><Num label="Qty" unit={chosen?.kind ? undefined : chosen?.unit} value={qty} onChange={setQty} />{chosen?.kind && <UnitPick i={chosen} value={unit} onChange={setUnit} label="Unit of the quantity" />}<Btn icon={<Plus size={16} />} onClick={take}>Add</Btn></div>
        </div>
      </div></Section>
      <Form submit="Issue" busy={busy} onSubmit={save}>
        {picks.length > 0 && <div className="po-lines"><table>
          <thead><tr><th>Roll ID</th><th>Item</th><th>Place</th><th className="num">Available</th><th className="num">Qty to give</th><th>Unit</th><th><span className="sr">Remove</span></th></tr></thead>
          <tbody>{picks.map(x => { const r = rolls.get(x.stock); return <tr key={x.stock}><td><b>{x.stock}</b></td><td className="po-article" data-label="Item">{r && <ItemCell i={r} />}</td><td data-label="Place">{[r?.binName, r?.warehouse].filter(Boolean).join(', ')}</td><td className="num" data-label="Available">{r ? <><Qty n={availableAs(r, boughtIn(r))} unit={unitName(r, boughtIn(r)) || r.unit} />{r.kind && <small>{r.gsm && r.width ? `GSM ${r.gsm}, ${r.width} IN` : 'No GSM or width'}</small>}</> : 'Gone'}</td>
            <td data-label="Qty to give"><OutlinedInput size="small" fullWidth type="number" error={!r || Number(x.qty) > Number(availableOf(r, x))} value={x.qty} onChange={e => setPicks(picks.map(y => (y.stock === x.stock ? { ...y, qty: e.target.value } : y)))} slotProps={{ input: { 'aria-label': `Qty, ${x.stock}`, inputMode: 'decimal', min: 0, step: 'any' } }} />{r && <Also i={r} qty={x.qty} unit={x.unit} />}</td>
            {r?.kind ? <td data-label="Unit"><UnitPick i={r} value={x.unit} onChange={to => turn(r, x, to)} label={`Unit, ${x.stock}`} /></td> : <td className="po-unit">{r?.unit}</td>}
            <td className="po-remove"><IconButton aria-label={`Remove ${x.stock}`} onClick={() => setPicks(picks.filter(y => y.stock !== x.stock))}><Trash2 size={16} /></IconButton></td></tr> })}</tbody>
        </table></div>}
        <Section title="Where it goes"><div className="grid">
          <Select label="To" need blank="Select" {...p('to')} options={[{ id: 'Cutting', name: 'Cutting' }, { id: 'Vendor', name: 'Vendor (stitching, job work)' }]} />
          {v.to === 'Vendor' && <Select label="Vendor" need {...p('vendor')} options={lists.vendors} />}
          <Text label="Date" need type="date" max={today()} {...p('date')} /><Text label="For Article" suggest={lists.articles} {...p('article')} /><Text label="Lot or order no" {...p('reference')} /><Text label="Remarks" {...p('remarks')} />
        </div></Section>
      </Form>
    </div></FormView>
  )
}

export const ScanAtCutting = () => {
  const { data, error, loading, reload, act, may } = useStorePage<{ lines: ScanLine[] }>('scan')
  const lines = data?.lines
  const cols = [{ label: 'Roll ID', val: (l: ScanLine) => l.stock, cell: (l: ScanLine) => <b>{l.stock}</b> }, { label: 'Item', val: itemName }, { label: 'Qty', num: true, val: (l: ScanLine) => `${showQty(l.qty)} ${l.unit}` }, { label: 'For Article', val: (l: ScanLine) => l.article, filter: true }, { label: 'Issue No', val: (l: ScanLine) => l.issue, filter: true },
    { label: 'Status', filter: true, order: ['On the way', 'Scanned today'], val: (l: ScanLine) => (l.scannedOn ? 'Scanned today' : 'On the way'), cell: (l: ScanLine) => (l.scannedOn ? <>Scanned<small>{l.scannedBy}, {showWhen(l.scannedOn)}</small></> : <Mark status="Issued" />) }]
  return (
    <Page about="Scan each roll when it reaches cutting. An issue is completed when all its rolls were scanned.">
      <LoadError error={error} old={!!data} loading={loading} retry={reload} />
      {may('update') && <ScanBox label="Scan the roll that came to cutting" hint="F0101270001" onScan={code => { act('scan', { code }, x => `${x} is at cutting`) }} />}
      <div className="gap" />
      {(data || !error) && <DataTable quick="Status" name="Scan at cutting" rows={lines} id={l => String(l.id)} empty="No roll is on the way to cutting." cols={cols} />}
    </Page>
  )
}
