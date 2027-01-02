import NativeSelect from '@mui/material/NativeSelect'
import OutlinedInput from '@mui/material/OutlinedInput'
import { showQty } from '../../domain/store'
import { allUnits, KINDS, unitName, type Kind, type Measured } from '../../domain/units'

/** KG, MTR or YD for one quantity of fabric. Other material has no choice. */
export const UnitPick = ({ i, value, onChange, label }: { i: Measured; value: Kind | ''; onChange: (unit: Kind) => void; label: string }) => (
  <NativeSelect fullWidth className="unit-pick" input={<OutlinedInput size="small" />} value={value || i.kind} inputProps={{ 'aria-label': label }} onChange={e => onChange(e.target.value as Kind)}>
    {KINDS.map(k => <option key={k} value={k}>{unitName(i, k)}</option>)}
  </NativeSelect>
)

/** The same quantity in the two other units, under the box where it is typed. */
export const Also = ({ i, qty, unit }: { i: Measured; qty: string; unit: Kind | '' }) => {
  const now = unit || i.kind, all = allUnits(i, qty, now)
  if (!all || !Number(qty)) return null
  const known = KINDS.filter(k => k !== now && all[k])
  return <small className="also" aria-live="polite">{known.map(k => <span key={k}>= {showQty(all[k])} {k}</span>)}{known.length < 2 && <span>GSM and Width (IN) are missing</span>}</small>
}

/** One quantity of fabric with all that it is worked out from. */
export const Conversion = ({ i, qty, unit, by, name = 'Original Qty' }: { i: Measured; qty: string; unit: Kind | ''; by?: string; name?: string }) => {
  const all = allUnits(i, qty, unit || i.kind)
  if (!all) return null
  return <dl className="conversion" aria-live="polite">
    <div><dt>{name}</dt><dd>{showQty(qty)} {unitName(i, unit)}</dd></div>
    <div><dt>GSM</dt><dd>{i.gsm || 'Missing'}</dd></div><div><dt>Width</dt><dd>{i.width ? `${i.width} IN` : 'Missing'}</dd></div>{by && <div><dt>Measured by</dt><dd>{by}</dd></div>}
    {KINDS.map(k => <div key={k} className="to"><dt>{k}</dt><dd>{all[k] ? showQty(all[k]) : '–'}</dd></div>)}
  </dl>
}
