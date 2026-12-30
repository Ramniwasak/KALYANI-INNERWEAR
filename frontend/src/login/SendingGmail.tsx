import { useEffect, useState } from 'react'
import { say } from '../api/store'
import { Btn, PopUp, Text } from '../components/kit'
import { api, why } from './server'

/** The Gmail of the company that sends the passwords and OTPs. Only for the main admin. */
export const SendingGmail = ({ onClose }: { onClose: () => void }) => {
  const [now, setNow] = useState('')
  const [address, setAddress] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { api<{ address: string }>('mail').then(m => { setNow(m.address); setAddress(a => a || m.address) }, e => setError(why(e))) }, [])
  const save = async () => {
    setBusy(true); setError('')
    try { await api('mail', 'PUT', { address, password }); say(`Saved. A test mail was sent to ${address.trim()}`); onClose() } catch (e) { setError(why(e)); setBusy(false) }
  }
  return (
    <PopUp title="Sending Gmail" onClose={onClose}>
      <form noValidate onSubmit={e => { e.preventDefault(); save() }}>
        <p>This Gmail sends the passwords and OTPs to your vendors. {now ? <>Now it is <b>{now}</b>.</> : 'It is not set yet, so no vendor can log in.'}</p>
        <ol className="steps">
          <li>In that Google account, turn on <b>2-Step Verification</b>.</li>
          <li>Open <a href="https://myaccount.google.com/apppasswords" target="_blank" rel="noreferrer">Google app passwords</a>, type the name Kalyani and press Create.</li>
          <li>Google shows 16 letters. Copy them into the box below.</li>
        </ol>
        {error && <p className="note bad" role="alert">{error}</p>}
        <Text label="Gmail address" type="email" value={address} onChange={setAddress} />
        <Text label="App password" type="password" value={password} onChange={setPassword} hint="Not your normal Gmail password. It is kept only on this laptop." />
        <div className="form-end"><Btn onClick={onClose}>Cancel</Btn><Btn type="submit" kind="primary" disabled={busy}>{busy ? 'Sending a test mail…' : 'Save and test'}</Btn></div>
      </form>
    </PopUp>
  )
}
