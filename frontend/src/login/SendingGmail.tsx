import { useEffect, useRef, useState } from 'react'
import { say } from '../api/store'
import { Btn, PopUp, Text } from '../components/kit'
import { api, why } from './server'

/** A server before version 24 sends only the address. */
interface Mail { address: string; google?: boolean; ready?: boolean; signIn?: { state: 'off' | 'waiting' | 'done'; error: string } }
type Part = 'google' | 'setup' | 'password'

const Out = ({ to, children }: { to: string; children: string }) => <a href={to} target="_blank" rel="noreferrer">{children}</a>

/** The Gmail of the company that sends the passwords, OTPs and orders. Only for the main admin. */
export const SendingGmail = ({ onClose }: { onClose: () => void }) => {
  const [now, setNow] = useState<Mail>()
  const [part, setPart] = useState<Part>('google')
  const [error, setError] = useState('')
  const read = () => api<Mail>('mail').then(setNow, e => setError(why(e)))
  useEffect(() => { read() }, [])
  const go = (to: Part) => { setError(''); setPart(to) }
  const old = now && now.ready === undefined
  return (
    <PopUp title="Sending Gmail" onClose={onClose}>
      <p>This Gmail sends the passwords, OTPs and orders to your vendors. {now && (now.address ? <>Now it is <b>{now.address}</b>.</> : 'It is not set yet, so no vendor can log in.')}</p>
      {error && <p className="note bad" role="alert">{error}</p>}
      {old && <p className="note bad" role="alert">This needs version 24. Close the black window, start Kalyani again and type y.</p>}
      {now && !old && (part === 'password' ? <AppPassword address={now.address} onClose={onClose} onBack={() => go('google')} setError={setError} />
        : part === 'setup' || !now.ready ? <Setup again={now.ready!} onDone={m => { setNow(m); go('google') }} onBack={() => go('google')} onPassword={() => go('password')} setError={setError} />
          : <SignIn now={now} setNow={setNow} setError={setError} onClose={onClose} onSetup={() => go('setup')} onPassword={() => go('password')} />)}
    </PopUp>
  )
}

const SignIn = ({ now, setNow, setError, onClose, onSetup, onPassword }: { now: Mail; setNow: (m: Mail) => void; setError: (e: string) => void; onClose: () => void; onSetup: () => void; onPassword: () => void }) => {
  const [waiting, setWaiting] = useState(false)
  const [link, setLink] = useState('')
  const start = async () => {
    setError(''); setLink('')
    const tab = window.open('', '_blank')  // at once, or the browser blocks it
    try {
      const { go } = await api<{ go: string }>('mail/google', 'POST', {})
      if (tab) tab.location.href = go
      setLink(go); setWaiting(true)
    } catch (e) { tab?.close(); setError(why(e)) }
  }
  useEffect(() => {
    if (!waiting) return
    const t = setInterval(async () => {
      let m: Mail
      try { m = await api<Mail>('mail') } catch (e) { setWaiting(false); return setError(why(e)) }
      if (m.signIn!.state === 'waiting') return
      setWaiting(false); setNow(m)
      if (m.signIn!.state === 'done') { say(`${m.address} now sends the mails`); onClose() } else setError(m.signIn!.error)
    }, 2000)
    return () => clearInterval(t)
  }, [waiting])
  return <>
    <ol className="steps">
      <li>Press the button and choose the Google account: a normal Gmail or the Gmail of Kalyani.</li>
      <li>Google may say that it has not verified this app. This is your own app: press <b>Advanced</b>, then <b>Go to Kalyani</b>.</li>
      <li>Tick the box <b>Send email on your behalf</b> if you see it, and press <b>Continue</b>.</li>
    </ol>
    <p className="hint">The software can only send mails from this account. It cannot read any mail.</p>
    {waiting && <p className="note" role="status">Finish the sign-in in the Google tab. This box closes by itself. Is no tab open? <Out to={link}>Open Google</Out></p>}
    <div className="form-end">
      <Btn onClick={onClose}>Close</Btn>
      <Btn kind="primary" onClick={start}>{waiting ? 'Start again' : now.google ? 'Sign in again or change the Gmail' : 'Sign in with Google'}</Btn>
    </div>
    <div className="actions"><Btn kind="quiet" onClick={onSetup}>One-time setup</Btn><Btn kind="quiet" onClick={onPassword}>Use an app password instead</Btn></div>
  </>
}

/** Once for the company. The same file can be chosen on another laptop. */
const Setup = ({ again, onDone, onBack, onPassword, setError }: { again: boolean; onDone: (m: Mail) => void; onBack: () => void; onPassword: () => void; setError: (e: string) => void }) => {
  const file = useRef<HTMLInputElement>(null)
  const pick = async (f?: File) => {
    if (!f) return
    setError('')
    try { onDone(await api<Mail>('mail/google', 'PUT', { file: await f.text() })); say('The setup is done. Now sign in with Google.') } catch (e) { setError(why(e)) }
    if (file.current) file.current.value = ''
  }
  return <>
    <p><b>One-time setup.</b> Only one person does this, once. After it there is only the button Sign in with Google.</p>
    <ol className="steps">
      <li>Open <Out to="https://console.cloud.google.com/apis/enableflow;apiid=gmail.googleapis.com">Gmail API</Out>, log in with your Google account and press <b>Enable</b>. Is there no project yet? Make one with the name Kalyani.</li>
      <li>Open <Out to="https://console.cloud.google.com/auth/branding">Branding</Out> and press <b>Get started</b>. App name: Kalyani. Choose your Gmail. Audience: <b>External</b>. Type your Gmail again and press <b>Create</b>.</li>
      <li>Open <Out to="https://console.cloud.google.com/auth/audience">Audience</Out> and press <b>Publish app</b>. Without this, the sign-in ends after 7 days.</li>
      <li>Open <Out to="https://console.cloud.google.com/auth/clients">Clients</Out>, press <b>Create client</b>, choose <b>Desktop app</b>, press <b>Create</b> and then <b>Download JSON</b>.</li>
      <li>Choose that file here:</li>
    </ol>
    <div className="field"><label htmlFor="google-file">File from Google (.json)</label><input ref={file} id="google-file" type="file" accept=".json,application/json" onChange={e => pick(e.target.files?.[0])} /></div>
    <p className="hint">The file stays only on this laptop. Do not put it in a chat. On your second laptop choose the same file.</p>
    <div className="actions">{again && <Btn kind="quiet" onClick={onBack}>Back</Btn>}<Btn kind="quiet" onClick={onPassword}>Use an app password instead</Btn></div>
  </>
}

const AppPassword = ({ address: start, onClose, onBack, setError }: { address: string; onClose: () => void; onBack: () => void; setError: (e: string) => void }) => {
  const [address, setAddress] = useState(start)
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const save = async () => {
    setBusy(true); setError('')
    try { await api('mail', 'PUT', { address, password }); say(`Saved. A test mail was sent to ${address.trim()}`); onClose() } catch (e) { setError(why(e)); setBusy(false) }
  }
  return (
    <form noValidate onSubmit={e => { e.preventDefault(); save() }}>
      <ol className="steps">
        <li>In that Google account, turn on <b>2-Step Verification</b>.</li>
        <li>Open <Out to="https://myaccount.google.com/apppasswords">Google app passwords</Out>, type the name Kalyani and press Create.</li>
        <li>Google shows 16 letters. Copy them into the box below.</li>
      </ol>
      <Text label="Gmail address" type="email" value={address} onChange={setAddress} />
      <Text label="App password" type="password" value={password} onChange={setPassword} hint="Not your normal Gmail password. It is kept only on this laptop." />
      <div className="form-end"><Btn onClick={onBack}>Back</Btn><Btn type="submit" kind="primary" disabled={busy}>{busy ? 'Sending a test mail…' : 'Save and test'}</Btn></div>
    </form>
  )
}
