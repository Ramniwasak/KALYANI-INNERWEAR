import OutlinedInput from '@mui/material/OutlinedInput'
import { useState, type FormEvent } from 'react'
import { Btn, Field } from '../components/kit'
import { api, why, type Me, type OtpAsked } from './server'

/** Second step for a vendor, after the right password. */
export const Otp = ({ asked, again, done, back }: { asked: OtpAsked; again: (next: OtpAsked) => void; done: (me: Me) => void; back: () => void }) => {
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (code.length !== 6) return setError('Type the 6 numbers of the OTP.')
    setBusy(true); setError('')
    try { done(await api<Me>('login/otp', 'POST', { otp: asked.otp, code })) } catch (x) { setError(why(x)); setCode(''); setBusy(false) }
  }
  const another = async () => {
    setBusy(true); setError('')
    try { again(await api<OtpAsked>('login/again', 'POST', { otp: asked.otp })) } catch (x) { setError(why(x)); setBusy(false) }
  }
  return (
    <form className="gate-box" onSubmit={submit} noValidate>
      <h1>Type the OTP</h1>
      <p>We sent an OTP to <b>{asked.sentTo}</b>. It is valid for 10 minutes.</p>
      {error && <p className="note bad" role="alert">{error}</p>}
      <Field label="OTP" hint="Not there? Look in Spam too.">{id => <OutlinedInput id={id} fullWidth autoFocus autoComplete="one-time-code" slotProps={{ input: { inputMode: 'numeric' } }} value={code} onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} />}</Field>
      <Btn type="submit" kind="primary" disabled={busy}>{busy ? 'Please wait…' : 'Login'}</Btn>
      <div className="otp-more"><Btn kind="quiet" onClick={back}>Back</Btn><Btn kind="quiet" onClick={another} disabled={busy}>Send a new OTP</Btn></div>
    </form>
  )
}
