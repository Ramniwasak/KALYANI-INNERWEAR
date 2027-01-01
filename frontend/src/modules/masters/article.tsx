import OutlinedInput from '@mui/material/OutlinedInput'
import { useState } from 'react'
import { saveRows } from '../../api/masters'
import { say, useData } from '../../api/store'
import { Btn, byField, Check, Form, FormView, Num, plural, Section, Select, Text, toWrong } from '../../components/kit'
import { articleLines, PRICES, rowProblems, sizeNumber, SIZES, type MasterDef } from '../../domain/masters'
import { why } from '../../login/server'
import { Pick } from './pick'

/** Bra sizes or panty sizes to tick. After the first tick the other kind is closed, until all ticks are gone. */
const Sizes = ({ on, set, error }: { error?: string; on: string[]; set: (sizes: string[]) => void }) => {
  const groups = Object.entries(SIZES)
  const kind = groups.find(([, all]) => on.some(x => all.includes(x)))?.[0]
  return (
    <fieldset className="several">
      <legend>Sizes<span className="need" title="Must be filled"> *</span></legend>
      {error && <small className="bad-text">{error}</small>}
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
  const [wrong, setWrong] = useState<Record<string, string>>({})
  const p = (key: string) => ({ value: v[key] ?? '', error: v[key] ? undefined : wrong[key], onChange: (x: string) => setV(old => ({ ...old, [key]: x })) })
  const typed = (key: string) => [...new Set(s.masters.article.map(r => r[key]).filter(Boolean))]
  const choices = (key: string) => def.fields.find(f => f.key === key)!.choices!.map(c => ({ id: c, name: c }))
  const items = colours.length * Math.max(cups.length, 1)
  const lines = articleLines(v, colours, cups, sizes, prices)
  const save = async () => {
    // Without a colour or size there is no line yet, so one blank line says what is missing.
    for (const r of lines.length ? lines : [{ ...v, colour: colours[0] ?? '', size: sizes[0] ?? '' }]) {
      const errors = rowProblems(def, r, s.masters.article)
      if (!errors.length) continue
      setWrong(byField(errors)); toWrong()
      return say((lines.length > 1 ? `${[s.masters.colour.find(c => c.id === r.colour)?.name, s.masters.cup.find(c => c.id === r.cup)?.name, r.size].filter(Boolean).join(', ')}: ` : '') + errors.map(e => e.text).join('. '), true)
    }
    setWrong({})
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
        <Section title="Article">
          <div className="grid">
            <Select label="Type" need {...p('type')} options={choices('type')} />
            <Pick to="brand" label="Brand" value={v.brand ? [v.brand] : []} onChange={([id = '']) => p('brand').onChange(id)} />
            <Pick to="fgCategory" label="Article Category" need error={p('fgCategory').error} value={v.fgCategory ? [v.fgCategory] : []} onChange={([id = '']) => p('fgCategory').onChange(id)} />
            <Text label="Article Name" need {...p('name')} suggest={typed('name')} />
          </div>
          <div className="pair">
            <Pick many to="cup" label="Cups" value={cups} onChange={setCups} />
            <Pick many to="colour" label="Colours" need error={colours.length ? undefined : wrong.colour} value={colours} onChange={setColours} />
          </div>
        </Section>
        <Section title="Packing and tax"><div className="grid">
          <Text label="HSN Code" {...p('hsnCode')} suggest={typed('hsnCode')} />
          <Text label="Packing Type" {...p('packingType')} suggest={typed('packingType')} />
          <Num label="Packing Qty" {...p('packingQty')} />
          <Text label="Remarks" {...p('remarks')} />
        </div></Section>
        <Section title="Sizes and prices">
          <Sizes on={sizes} set={setSizes} error={sizes.length ? undefined : wrong.size} />
        {!!sizes.length && <div className="prices">
          <table>
            <thead><tr><th scope="col">Size</th>{PRICES.map(k => <th key={k} scope="col">{LABEL[k]}</th>)}</tr></thead>
            <tbody>{sizes.map(z => <tr key={z}><th scope="row">{z}</th>{PRICES.map(k => <td key={k}>
              <OutlinedInput size="small" type="number" value={prices[z]?.[k] ?? ''} onChange={e => setPrices(old => ({ ...old, [z]: { ...old[z], [k]: e.target.value } }))} slotProps={{ input: { inputMode: 'decimal', min: 0, step: 'any', 'aria-label': `${LABEL[k]}, size ${z}` } }} />
            </td>)}</tr>)}</tbody>
          </table>
          {sizes.length > 1 && <Btn onClick={() => setPrices(old => ({ ...old, ...Object.fromEntries(sizes.map(z => [z, old[sizes[0]] ?? {}])) }))}>Copy the prices of {sizes[0]} to all sizes</Btn>}
        </div>}
        <p className="hint" aria-live="polite">{items ? `${cups.length ? `${plural(cups.length, 'cup')} x ` : ''}${plural(colours.length, 'colour')} = ${plural(items, 'item code')}${sizes.length ? `, with ${plural(lines.length, 'line')} for the sizes` : ''}. ` : ''}Item codes and barcodes come by themselves: article code, cup code, colour code and size, such as 10010200432. To use your own barcode, open the line after saving.</p>
        </Section>
      </Form>
    </FormView>
  )
}
