import { useData } from '../../api/store'
import { Num, Select, Text } from '../../components/kit'
import { today } from '../../domain/actions'
import type { FieldDef } from '../../domain/masters'

const HINTS: Record<string, string> = { phone: '10 digits. It is the user name for the login.', email: 'The password and the OTP go to this address.', gstNo: 'The PAN is filled from it.', measures: 'Blank: worked out from the name.', converts: 'Yes: KG, MTR and YD go into each other. Only for fabric.', c1Email: 'For the password and the OTP.', ownerEmail: 'For the password and the OTP.' }

/** One field of a master, with the input that fits it. */
export const FieldInput = ({ f, master, value, onChange, error, auto }: { auto?: boolean; f: FieldDef; master: string; value: string | undefined; onChange: (value: string) => void; error?: string }) => {
  const s = useData()
  const p = { label: f.short ?? f.label, need: !f.optional, error, value: value ?? '', onChange }
  if (f.kind === 'ref') return <Select {...p} options={s.masters[f.to!].map(o => ({ id: o.id, name: o.name }))} />
  if (f.kind === 'choice') return <Select {...p} options={f.choices!.map(c => ({ id: c, name: c }))} hint={HINTS[f.key]} />
  if (f.kind === 'number') return <Num {...p} />
  if (f.kind === 'date') return <Text {...p} type="date" max={today()} />
  return <Text {...p} auto={auto} suggest={f.suggest ? [...new Set(s.masters[master].map(r => r[f.key]).filter(Boolean))] : undefined} hint={HINTS[f.key]} />
}
