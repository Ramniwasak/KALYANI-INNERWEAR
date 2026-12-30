import OutlinedInput from '@mui/material/OutlinedInput'
import { useEffect, useState, type FormEvent } from 'react'
import { Btn, Facts, Field } from '../components/kit'
import logo from './logo.png'
import { api, why, type Vendor } from './server'

/** All that a vendor sees after the login for now: the own details, and a form to change the password. */
export const VendorHome = ({ vendor, logout }: { vendor: Vendor; logout: () => void }) => {
  const [changing, setChanging] = useState(false)
  const [done, setDone] = useState(false)
  useEffect(() => { document.title = `${vendor.name} · Kalyani` }, [vendor.name])
  return (
    <main className="gate">
      <img src={logo} width="442" height="198" alt="Kalyani, Comfort Within" />
      {changing ? <ChangePassword phone={vendor.phone} onClose={ok => { setChanging(false); setDone(ok) }} /> : <section className="gate-box">
        <h1>{vendor.name}</h1>
        {done && <p className="note" role="status">Your new password is saved. Use it from the next login.</p>}
        <Facts facts={[['Vendor ID', vendor.id], ['Work', vendor.work], ['Phone', vendor.phone], ['Gmail', vendor.email]]} />
        <p className="hint">Is something wrong here? Tell Kalyani.</p>
        <Btn kind="primary" onClick={() => { setDone(false); setChanging(true) }}>Change password</Btn>
        <div className="otp-more"><Btn kind="quiet" onClick={logout}>Logout</Btn></div>
      </section>}
    </main>
  )
}

const ChangePassword = ({ phone, onClose }: { phone: string; onClose: (saved: boolean) => void }) => {
  const [v, setV] = useState({ old: '', new: '', same: '' })
  const [show, setShow] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!v.old || !v.new) return setError('Type the present password and the new one.')
    if (v.new !== v.same) return setError('The two new passwords are not the same.')
    setBusy(true); setError('')
    try { await api('vendor/password', 'POST', { old: v.old, new: v.new }); onClose(true) } catch (x) { setError(why(x)); setBusy(false) }
  }
  const box = (key: keyof typeof v, label: string, hint?: string) => (
    <Field label={label} hint={hint}>{id => <OutlinedInput id={id} fullWidth autoFocus={key === 'old'} type={show ? 'text' : 'password'} autoComplete={key === 'old' ? 'current-password' : 'new-password'}
      slotProps={{ input: { autoCapitalize: 'none', spellCheck: false } }} value={v[key]} onChange={e => setV({ ...v, [key]: e.target.value })} />}</Field>
  )
  return (
    <form className="gate-box" onSubmit={submit} noValidate>
      <h1>Change password</h1>
      {error && <p className="note bad" role="alert">{error}</p>}
      <input type="text" autoComplete="username" value={phone} readOnly hidden />
      {box('old', 'Present password')}
      {box('new', 'New password', '8 letters or more, not only numbers.')}
      {box('same', 'New password again')}
      <Btn type="submit" kind="primary" disabled={busy}>{busy ? 'Please wait…' : 'Save new password'}</Btn>
      <div className="otp-more"><Btn kind="quiet" onClick={() => onClose(false)}>Cancel</Btn><Btn kind="quiet" onClick={() => setShow(!show)}>{show ? 'Hide passwords' : 'Show passwords'}</Btn></div>
    </form>
  )
}
