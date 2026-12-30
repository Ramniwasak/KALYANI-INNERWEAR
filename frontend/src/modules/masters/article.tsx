import Autocomplete, { createFilterOptions } from '@mui/material/Autocomplete'
import Checkbox from '@mui/material/Checkbox'
import OutlinedInput from '@mui/material/OutlinedInput'
import TextField from '@mui/material/TextField'
import { useMemo, useState } from 'react'
import { saveRows } from '../../api/masters'
import { say, useData } from '../../api/store'
import { Btn, Check, Field, Form, FormView, Num, plural, Select, Text } from '../../components/kit'
import { articleLines, masterDef, PRICES, rowErrors, sizeNumber, SIZES, type MasterDef } from '../../domain/masters'
import { why } from '../../login/server'
import { can } from '../../navigation/modules'

type Option = { id: string; name: string; make?: boolean }
const match = createFilterOptions<Option>()

/** A list to choose from, one or several. A name that is not in its master yet can be added from here. */
const Pick = ({ to, label, value, onChange, many }: { to: string; label: string; value: string[]; onChange: (ids: string[]) => void; many?: boolean }) => {
  const s = useData()
  const [busy, setBusy] = useState(false)
  const master = masterDef(to).name, ids = value.join(), mayAdd = can(`/masters/${to}`, 'add')
  // The same lists as long as nothing changed: a new one would make the field forget what is being typed.
  const options = useMemo((): Option[] => s.masters[to].map(r => ({ id: r.id, name: r.name })), [s.masters[to]])
  const chosen = useMemo(() => ids.split(',').flatMap(id => options.find(o => o.id === id) ?? []), [ids, options])
  const pick = async (next: Option[]) => {
    const fresh = next.find(o => o.make)
    if (!fresh) return onChange(next.map(o => o.id))
    setBusy(true)
    try {
      const [made] = await saveRows(to, [{ name: fresh.name }])
      onChange([...(many ? value : []), made.id])
      say(`${made.name} is added to the ${master} master`)
    } catch (e) { say(why(e), true) }
    setBusy(false)
  }
  const shared = {
    options, disabled: busy, size: 'small' as const, handleHomeEndKeys: true,
    getOptionLabel: (o: Option) => o.name, getOptionKey: (o: Option) => (o.make ? 'make' : o.id), isOptionEqualToValue: (a: Option, b: Option) => a.id === b.id,
    noOptionsText: mayAdd ? `The ${master} master is empty. Type a name to add it.` : `Not in the ${master} master`,
    filterOptions: (all: Option[], state: Parameters<typeof match>[1]) => {
      const name = state.inputValue.trim(), found = match(all, state)
      return mayAdd && name && !all.some(o => o.name.toLowerCase() === name.toLowerCase()) ? [...found, { id: '', name, make: true }] : found
    },
  }
  const text = (o: Option) => (o.make ? `Add "${o.name}" to the ${master} master` : o.name)
  const hint = options.length ? undefined : `The ${master} master is empty. ${mayAdd ? 'Type a name here to add the first one.' : 'Ask the admin to fill it.'}`
  return (
    <Field label={label} hint={hint}>{id => (many
      ? <Autocomplete {...shared} id={id} multiple disableCloseOnSelect value={chosen} onChange={(_, next) => pick(next)}
          renderOption={({ key, ...p }, o, { selected }) => <li key={key} {...p}>{!o.make && <Checkbox size="small" checked={selected} tabIndex={-1} />}{text(o)}</li>}
          renderInput={p => <TextField {...p} placeholder={chosen.length ? '' : 'Tick one or more'} />} />
      : <Autocomplete {...shared} id={id} value={chosen[0] ?? null} onChange={(_, next) => pick(next ? [next] : [])}
          renderOption={({ key, ...p }, o) => <li key={key} {...p}>{text(o)}</li>}
          renderInput={p => <TextField {...p} placeholder="Select" />} />
    )}</Field>
  )
}

/** Bra sizes or panty sizes to tick. After the first tick the other kind is closed, until all ticks are gone. */
const Sizes = ({ on, set }: { on: string[]; set: (sizes: string[]) => void }) => {
  const groups = Object.entries(SIZES)
  const kind = groups.find(([, all]) => on.some(x => all.includes(x)))?.[0]
  return (
    <fieldset className="several">
      <legend>Sizes</legend>
      {groups.map(([name, all]) => (
        <fieldset key={name} disabled={!!kind && kind !== name} className="size-row">
          <legend>{name}</legend>
          <div>
            <Check checked={all.every(x => on.includes(x))} onChange={yes => set(yes ? all : [])}><b>All</b></Check>
            {all.map(x => <Check key={x} checked={on.includes(x)} onChange={yes => set(yes ? all.filter(y => y === x || on.includes(y)) : on.filter(y => y !== x))}>{name === 'Panty' ? `${x} (${sizeNumber(x)})` : x}</Check>)}
          </div>
        </fieldset>
      ))}
    </fieldset>
  )
}

const LABEL: Record<string, string> = { mrp: 'MRP', wsp: 'WSP', boxMrp: 'Box MRP' }

/** One form makes all lines of an article: every colour in every cup in every size. */
export const NewArticle = ({ def, onClose }: { def: MasterDef; onClose: () => void }) => {
  const s = useData()
  const [v, setV] = useState<Record<string, string>>({ active: 'Active' })
  const [colours, setColours] = useState<string[]>([])
  const [cups, setCups] = useState<string[]>([])
  const [sizes, setSizes] = useState<string[]>([])
  const [prices, setPrices] = useState<Record<string, Record<string, string>>>({})
  const [busy, setBusy] = useState(false)
  const p = (key: string) => ({ value: v[key] ?? '', onChange: (x: string) => setV(old => ({ ...old, [key]: x })) })
  const typed = (key: string) => [...new Set(s.masters.article.map(r => r[key]).filter(Boolean))]
  const choices = (key: string) => def.fields.find(f => f.key === key)!.choices!.map(c => ({ id: c, name: c }))
  const items = colours.length * Math.max(cups.length, 1)
  const lines = articleLines(v, colours, cups, sizes, prices)
  const save = async () => {
    // Without a colour or size there is no line yet, so one blank line says what is missing.
    for (const r of lines.length ? lines : [{ ...v, colour: colours[0] ?? '', size: sizes[0] ?? '' }]) {
      const errors = rowErrors(def, r, s.masters.article)
      if (errors.length) return say((lines.length > 1 ? `${[s.masters.colour.find(c => c.id === r.colour)?.name, s.masters.cup.find(c => c.id === r.cup)?.name, r.size].filter(Boolean).join(', ')}: ` : '') + errors.join('. '), true)
    }
    setBusy(true)
    try {
      const made = await saveRows('article', lines)
      say(`Saved in the database: ${plural(new Set(made.map(r => r.itemCode)).size, 'item code')}, ${plural(made.length, 'line')}`)
      onClose()
    } catch (e) { say(why(e), true); setBusy(false) }
  }
  return (
    <FormView title="Add to Article" onClose={onClose}>
      <Form submit={busy ? 'Saving…' : 'Save'} disabled={busy} onSubmit={save}>
        <div className="grid">
          <Select label="Type" {...p('type')} options={choices('type')} />
          <Pick to="brand" label="Brand" value={v.brand ? [v.brand] : []} onChange={([id = '']) => p('brand').onChange(id)} />
          <Pick to="fgCategory" label="Article Category" value={v.fgCategory ? [v.fgCategory] : []} onChange={([id = '']) => p('fgCategory').onChange(id)} />
          <Text label="Article Name" {...p('name')} suggest={typed('name')} />
        </div>
        <div className="pair">
          <Pick many to="cup" label="Cup" value={cups} onChange={setCups} />
          <Pick many to="colour" label="Colour" value={colours} onChange={setColours} />
        </div>
        <div className="grid">
          <Text label="HSN Code (optional)" {...p('hsnCode')} suggest={typed('hsnCode')} />
          <Text label="Packing Type (optional)" {...p('packingType')} suggest={typed('packingType')} />
          <Num label="Packing Qty (optional)" {...p('packingQty')} />
          <Text label="Remarks (optional)" {...p('remarks')} />
        </div>
        <Sizes on={sizes} set={setSizes} />
        {!!sizes.length && <div className="prices">
          <table>
            <thead><tr><th scope="col">Size</th>{PRICES.map(k => <th key={k} scope="col">{LABEL[k]}</th>)}</tr></thead>
            <tbody>{sizes.map(z => <tr key={z}><th scope="row">{z}</th>{PRICES.map(k => <td key={k}>
              <OutlinedInput size="small" type="number" value={prices[z]?.[k] ?? ''} onChange={e => setPrices(old => ({ ...old, [z]: { ...old[z], [k]: e.target.value } }))} slotProps={{ input: { inputMode: 'decimal', min: 0, step: 'any', 'aria-label': `${LABEL[k]}, size ${z}` } }} />
            </td>)}</tr>)}</tbody>
          </table>
          {sizes.length > 1 && <Btn onClick={() => setPrices(old => ({ ...old, ...Object.fromEntries(sizes.map(z => [z, old[sizes[0]] ?? {}])) }))}>Copy the prices of {sizes[0]} to all sizes</Btn>}
        </div>}
        <p className="hint" aria-live="polite">{items ? `${cups.length ? `${plural(cups.length, 'cup')} x ` : ''}${plural(colours.length, 'colour')} = ${plural(items, 'item code')}${sizes.length ? `, with ${plural(lines.length, 'line')} for the sizes` : ''}. ` : ''}Item codes and barcodes come by themselves: article code, cup code, colour code and size, such as 10010200432. To use your own barcode, open the line after saving, or upload an Excel sheet.</p>
      </Form>
    </FormView>
  )
}
