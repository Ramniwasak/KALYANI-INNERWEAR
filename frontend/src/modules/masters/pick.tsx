import Autocomplete, { createFilterOptions } from '@mui/material/Autocomplete'
import Checkbox from '@mui/material/Checkbox'
import TextField from '@mui/material/TextField'
import { useMemo, useState } from 'react'
import { saveRows } from '../../api/masters'
import { say, useData } from '../../api/store'
import { Field } from '../../components/kit'
import { masterDef } from '../../domain/masters'
import type { Row } from '../../domain/types'
import { why } from '../../login/server'
import { can } from '../../navigation/modules'

type Option = { id: string; name: string; make?: boolean }
const match = createFilterOptions<Option>()

/**
 * A list to choose from, one or several. A name that is not in its master yet can be added from here. `rows` are the ones
 * that fit, when not all of the master do. `above` is what a new row needs apart from its name, or the text that says
 * what to choose first. Without `mayMake` nothing can be added.
 */
export const Pick = ({ to, label, value, onChange, many, rows, above = {}, mayMake = true, need, error }: { need?: boolean; error?: string; to: string; label: string; value: string[]; onChange: (ids: string[], names: string[]) => void; many?: boolean; rows?: Row[]; above?: Record<string, string> | string; mayMake?: boolean }) => {
  const s = useData()
  const [busy, setBusy] = useState(false)
  const master = masterDef(to).name, ids = value.join(), mayAdd = can(`/masters/${to}`, 'add') && mayMake && typeof above !== 'string', all = rows ?? s.masters[to]
  // The same lists as long as nothing changed: a new one would make the field forget what is being typed.
  const key = rows && rows.map(r => r.id).join()
  const options = useMemo((): Option[] => all.map(r => ({ id: r.id, name: r.name })), [s.masters[to], key])
  const chosen = useMemo(() => ids.split(',').flatMap(id => options.find(o => o.id === id) ?? []), [ids, options])
  const pick = async (next: Option[]) => {
    const fresh = next.find(o => o.make)
    if (!fresh) return onChange(next.map(o => o.id), next.map(o => o.name))
    setBusy(true)
    try {
      const [made] = await saveRows(to, [{ ...(above as Record<string, string>), name: fresh.name }])
      onChange([...(many ? value : []), made.id], [...(many ? chosen.map(o => o.name) : []), made.name])
      say(`${made.name} is added to the ${master} master`)
    } catch (e) { say(why(e), true) }
    setBusy(false)
  }
  const none = rows && s.masters[to].length ? `No ${master} fits here yet.` : `The ${master} master is empty.`
  const shared = {
    options, disabled: busy, size: 'small' as const, handleHomeEndKeys: true,
    getOptionLabel: (o: Option) => o.name, getOptionKey: (o: Option) => (o.make ? 'make' : o.id), isOptionEqualToValue: (a: Option, b: Option) => a.id === b.id,
    noOptionsText: typeof above === 'string' ? above : mayAdd ? `${none} Type a name to add it.` : `Not in the ${master} master`,
    filterOptions: (all: Option[], state: Parameters<typeof match>[1]) => {
      const name = state.inputValue.trim(), found = match(all, state)
      return mayAdd && name && !all.some(o => o.name.toLowerCase() === name.toLowerCase()) ? [...found, { id: '', name, make: true }] : found
    },
  }
  const text = (o: Option) => (o.make ? `Add "${o.name}" to the ${master} master` : o.name)
  const hint = options.length ? undefined : typeof above === 'string' ? above : `${none} ${mayAdd ? 'Type a name here to add the first one.' : 'Ask the admin to fill it.'}`
  return (
    <Field label={label} hint={hint} need={need} error={error}>{id => (many
      ? <Autocomplete {...shared} id={id} multiple disableCloseOnSelect value={chosen} onChange={(_, next) => pick(next)}
          renderOption={({ key, ...p }, o, { selected }) => <li key={key} {...p}>{!o.make && <Checkbox size="small" checked={selected} tabIndex={-1} />}{text(o)}</li>}
          renderInput={p => <TextField {...p} error={!!error} placeholder={chosen.length ? '' : 'Tick one or more'} />} />
      : <Autocomplete {...shared} id={id} value={chosen[0] ?? null} onChange={(_, next) => pick(next ? [next] : [])}
          renderOption={({ key, ...p }, o) => <li key={key} {...p}>{text(o)}</li>}
          renderInput={p => <TextField {...p} error={!!error} placeholder="Select" />} />
    )}</Field>
  )
}
