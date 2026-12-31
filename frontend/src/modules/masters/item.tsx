import { useState } from 'react'
import { saveRows } from '../../api/masters'
import { say, useData } from '../../api/store'
import { Btn, Check, Form, FormView, plural } from '../../components/kit'
import { fieldText, find, itemLines, optionsOf, rowErrors, withLevel, type FieldDef, type MasterDef } from '../../domain/masters'
import type { Row } from '../../domain/types'
import { why } from '../../login/server'
import { FieldInput } from './field-input'
import { Pick } from './pick'

/** The three levels stand first in the form. */
const LEVELS = ['itemType', 'category', 'subCategory1']

/** Raw material. A new item is made in every ticked colour at once, each with its own Item Code. */
export const ItemForm = ({ def, row, onClose }: { def: MasterDef; row: Row | 'new'; onClose: () => void }) => {
  const s = useData()
  const fresh = row === 'new'
  const [v, setV] = useState<Record<string, string>>(fresh ? {} : row)
  const [colours, setColours] = useState<string[]>([])
  const [everywhere, setEverywhere] = useState(false)
  const [busy, setBusy] = useState(false)
  const items = s.masters.item
  const name = (fresh ? v.name ?? '' : row.name).trim().toLowerCase()
  const alike = name ? items.filter(r => r.name.toLowerCase() === name && (fresh || r.id !== row.id)) : []
  const colourName = (id: string) => find(s, 'colour', id)?.name ?? 'no colour'
  const field = (key: string) => def.fields.find(f => f.key === key)!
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
      const errors = rowErrors(def, r, items)
      if (errors.length) return say((all.length > 1 || alike.length ? `${colourName(r.colour)}: ` : '') + errors.join('. '), true)
    }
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
    return <Pick key={f.key} to={f.to!} label={f.label + (f.optional ? ' (optional)' : '')} rows={rows}
      // Without an item type all categories can still be chosen, only a new one cannot be made
      above={f.key === 'category' && typeof above === 'string' && rows?.length ? undefined : above} mayMake={typeof above !== 'string'}
      value={byName ? rows!.filter(r => r.name === value).map(r => r.id) : value ? [value] : []}
      onChange={([id = ''], [text = '']) => setV(old => withLevel(s, old, f.key, byName ? text : id))} />
  }
  return (
    <FormView title={fresh ? `Add to ${def.name}` : `Edit ${def.name}`} onClose={onClose}>
      <Form submit={busy ? 'Saving…' : fresh && lines.length > 1 ? `Save ${lines.length} items` : 'Save'} disabled={busy} onSubmit={save}>
        <div className="grid">{LEVELS.map(k => pick(field(k)))}</div>
        <div className="pair">
          <FieldInput f={field('name')} master="item" value={v.name} onChange={x => setV({ ...v, name: x })} />
          {fresh ? <Pick many to="colour" label="Colour Name (tick all colours of this item)" value={colours} onChange={setColours} /> : pick(field('colour'))}
        </div>
        {fresh && !!alike.length && <p className="note">{alike[0].name} is already there in: {alike.map(r => `${colourName(r.colour)} (${r.id})`).join(', ')}. To add more colours, tick only the new ones. <Btn onClick={() => setV({ ...alike[0], id: '', savedOn: '', name: alike[0].name })}>Use its details</Btn></p>}
        <div className="grid">{def.fields.filter(f => ![...LEVELS, 'name', 'colour'].includes(f.key)).map(f => <FieldInput key={f.key} f={f} master="item" value={v[f.key]} onChange={x => setV({ ...v, [f.key]: x })} />)}</div>
        {fresh && <p className="hint" aria-live="polite">{colours.length ? `${plural(colours.length, 'colour')} = ${plural(colours.length, 'item')}, each with its own Item Code. All other details are the same.` : 'Each ticked colour becomes its own item with its own Item Code. Without a tick it is one item without a colour.'}</p>}
        {!fresh && !!alike.length && <Check checked={everywhere} onChange={setEverywhere}>Make the same change in the other {plural(alike.length, 'colour')} of {row.name} ({alike.map(r => fieldText(s, field('colour'), r) || 'no colour').join(', ')})</Check>}
      </Form>
    </FormView>
  )
}
