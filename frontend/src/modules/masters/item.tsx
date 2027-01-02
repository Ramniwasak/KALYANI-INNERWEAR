import { useState } from 'react'
import { saveRows } from '../../api/masters'
import { say, useData } from '../../api/store'
import { Btn, byField, Check, Form, FormView, plural, Section, toWrong } from '../../components/kit'
import { fieldText, find, isFabric, itemLines, measureProblems, optionsOf, rowProblems, withLevel, type FieldDef, type MasterDef } from '../../domain/masters'
import type { Row } from '../../domain/types'
import { why } from '../../login/server'
import { FieldInput } from './field-input'
import { Pick } from './pick'

/** The three levels stand first in the form. */
const LEVELS = ['itemType', 'category', 'subCategory1']

/** The other fields in groups. A field that is in no group comes in the last one. */
const PARTS: [string, string[] | undefined][] = [['Technical details', ['technicalName', 'refCode', 'gsm', 'width']], ['Unit and tax', ['unit', 'purchaseUnit', 'issueUnit', 'hsnCode', 'gst']], ['Store and checking', undefined]]
const KNOWN = [...LEVELS, 'name', 'colour', ...PARTS.flatMap(([, keys]) => keys ?? [])]

/** Raw material. A new item is made in every ticked colour at once, each with its own Item Code. */
export const ItemForm = ({ def, row, onClose }: { def: MasterDef; row: Row | 'new'; onClose: () => void }) => {
  const s = useData()
  const fresh = row === 'new'
  const [v, setV] = useState<Record<string, string>>(fresh ? {} : row)
  const [colours, setColours] = useState<string[]>([])
  const [everywhere, setEverywhere] = useState(false)
  const [busy, setBusy] = useState(false)
  const [wrong, setWrong] = useState<Record<string, string>>({})
  const items = s.masters.item
  const name = (fresh ? v.name ?? '' : row.name).trim().toLowerCase()
  const alike = name ? items.filter(r => r.name.toLowerCase() === name && (fresh || r.id !== row.id)) : []
  const colourName = (id: string) => find(s, 'colour', id)?.name ?? 'no colour'
  const field = (key: string) => def.fields.find(f => f.key === key)!
  const fabric = isFabric(s, v)
  const lines = fresh ? itemLines(v, colours) : [v]

  /** The other colours of a changed item, with the same change. The levels go together. */
  const others = () => {
    if (fresh || !everywhere) return []
    const changed = def.fields.map(f => f.key).filter(k => k !== 'colour' && (v[k] ?? '') !== (row[k] ?? ''))
    const keys = changed.some(k => LEVELS.includes(k)) ? [...new Set([...changed, ...LEVELS])] : changed
    return keys.length ? alike.map(r => ({ ...r, ...Object.fromEntries(keys.map(k => [k, v[k] ?? ''])) })) : []
  }
  const save = async () => {
    const all = [...lines, ...others()]
    for (const r of all) {
      const errors = rowProblems(def, r, items), old = items.find(x => x.id === r.id)
      if (isFabric(s, r)) errors.push(...measureProblems(r).filter(p => !old || old[p.key!] !== r[p.key!]))
      if (!errors.length) continue
      setWrong(byField(errors)); toWrong()
      return say((all.length > 1 || alike.length ? `${colourName(r.colour)}: ` : '') + errors.map(e => e.text).join('. '), true)
    }
    setWrong({})
    setBusy(true)
    try {
      const made = await saveRows('item', all)
      say(!made.length ? 'Nothing was changed' : !fresh ? `${plural(made.length, 'item')} saved in the database`
        : made.length === 1 ? `Saved in the database. The Item Code is ${made[0].id}.` : `Saved in the database: ${made.length} item codes, ${made[0].id} to ${made[made.length - 1].id}`)
      onClose()
    } catch (e) { say(why(e), true); setBusy(false) }
  }

  const pick = (f: FieldDef) => {
    const byName = f.kind === 'name', rows = f.under ? optionsOf(s, f, v) : undefined, value = v[f.key] ?? ''
    const above = !f.under ? {} : v[f.under] ? { [f.under]: v[f.under] } : `Choose the ${field(f.under).label} first`
    return <Pick key={f.key} to={f.to!} label={f.label} need={!f.optional} error={v[f.key] ? undefined : wrong[f.key]} rows={rows}
      // Without an item type all categories can still be chosen, only a new one cannot be made
      above={f.key === 'category' && typeof above === 'string' && rows?.length ? undefined : above} mayMake={typeof above !== 'string'}
      value={byName ? rows!.filter(r => r.name === value).map(r => r.id) : value ? [value] : []}
      onChange={([id = ''], [text = '']) => setV(old => withLevel(s, old, f.key, byName ? text : id))} />
  }
  const input = (key: string) => <FieldInput key={key} f={field(key)} master="item" value={v[key]} error={wrong[key]} onChange={x => { setV({ ...v, [key]: x }); setWrong(({ [key]: _, ...rest }) => rest) }} />
  return (
    <FormView title={fresh ? `Add to ${def.name}` : `Update ${row.name}`} onClose={onClose}>
      <Form submit={fresh && lines.length > 1 ? `Save ${lines.length} items` : 'Save'} busy={busy} onSubmit={save}>
        <Section title="Item">
          <div className="grid">{LEVELS.map(k => pick(field(k)))}</div>
          <div className="pair">
            {input('name')}
            {fresh ? <Pick many to="colour" label="Colours" value={colours} onChange={setColours} /> : pick(field('colour'))}
          </div>
          {fresh && <p className="hint" aria-live="polite">{colours.length ? `${plural(colours.length, 'colour')} = ${plural(colours.length, 'item')}, each with its own Item Code. All other details are the same.` : 'Tick all colours of this item. Each one gets its own Item Code. Without a tick it is one item without a colour.'}</p>}
          {fresh && !!alike.length && <p className="note">{alike[0].name} is already there in: {alike.map(r => `${colourName(r.colour)} (${r.id})`).join(', ')}. To add more colours, tick only the new ones. <Btn onClick={() => setV({ ...alike[0], id: '', savedOn: '', name: alike[0].name })}>Use its details</Btn></p>}
        </Section>
        {PARTS.map(([title, keys]) => <Section key={title} title={title}><div className="grid">{def.fields.filter(f => (keys ? keys.includes(f.key) : !KNOWN.includes(f.key)) && (fabric || !['purchaseUnit', 'issueUnit'].includes(f.key))).map(f => input(f.key))}</div>
          {fabric && title === 'Unit and tax' && <p className="hint">Unit is the one the stock is counted in. Purchase Unit and Issue Unit are what a PO and a Material issue start with. Blank means the same unit.</p>}
          {fabric && title === 'Technical details' && <p className="hint">GSM and the full open width in inches turn KG into MTR and YD. For a tube of 30 inches type 60. The QC measures them again for each roll.</p>}</Section>)}
        {!fresh && !!alike.length && <Check checked={everywhere} onChange={setEverywhere}>Make the same change in the other {plural(alike.length, 'colour')} of {row.name} ({alike.map(r => fieldText(s, field('colour'), r) || 'no colour').join(', ')})</Check>}
      </Form>
    </FormView>
  )
}
