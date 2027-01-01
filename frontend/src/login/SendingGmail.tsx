import { useEffect, useRef, useState, type ReactNode } from 'react'
import { say } from '../api/store'
import { Btn, PopUp, Text } from '../components/kit'
import { TextWait } from '../components/wait'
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
      {now && <p>{now.address ? <>Passwords, OTPs and orders go to your vendors from <b>{now.address}</b>. To change it, press the button and choose another Gmail.</> : 'Choose the Gmail that sends the passwords, OTPs and orders to your vendors.'}</p>}
      {error && <p className="note bad" role="alert">{error}</p>}
      {!now && !error && <TextWait lines={4} />}
      {old && <p className="note bad" role="alert">This needs version 24. Close the black window, start Kalyani again and type y.</p>}
      {now && !old && (part === 'password' ? <AppPassword address={now.address} onClose={onClose} onBack={() => go('google')} setError={setError} />
        : part === 'setup' ? <Setup onDone={m => { setNow(m); go('google') }} onBack={() => go('google')} setError={setError} />
          : <SignIn now={now} setNow={setNow} setError={setError} onClose={onClose} onSetup={() => go('setup')} onPassword={() => go('password')} />)}
    </PopUp>
  )
}

/** One button. Everything else is needed seldom, so it is only a small link. */
const SignIn = ({ now, setNow, setError, onClose, onSetup, onPassword }: { now: Mail; setNow: (m: Mail) => void; setError: (e: string) => void; onClose: () => void; onSetup: () => void; onPassword: () => void }) => {
  const [waiting, setWaiting] = useState(false)
  const [link, setLink] = useState('')
  const [more, setMore] = useState(!now.ready)
  const start = async () => {
    if (!now.ready) return onSetup()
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
    {waiting && <div className="note working" role="status">
      <p>Log in with your Gmail in the Google tab. This box closes by itself.</p>
      <p>Does Google say that the app is not verified? Press <b>Advanced</b>, then <b>Go to Kalyani</b>. Tick <b>Send email on your behalf</b> if you see it.</p>
      <p>Is no tab open? <Out to={link}>Open Google</Out></p>
    </div>}
    <div className="one-button"><Btn kind="primary" onClick={start}>{waiting ? 'Start again' : 'Continue with Gmail'}</Btn></div>
    <div className="actions small-links">{more ? <><Btn kind="quiet" onClick={onSetup}>First-time setup</Btn><Btn kind="quiet" onClick={onPassword}>App password</Btn></> : <Btn kind="quiet" onClick={() => setMore(true)}>More</Btn>}</div>
  </>
}

const CONSOLE = 'https://console.cloud.google.com/'
const STEPS: { open: string; name: string; text: ReactNode }[] = [
  { name: 'Turn on Gmail', open: `${CONSOLE}apis/enableflow;apiid=gmail.googleapis.com`, text: <>Log in with your Gmail and press <b>Enable</b>. Is there no project yet? Make one with the name Kalyani.</> },
  { name: 'Give the name', open: `${CONSOLE}auth/branding`, text: <>Press <b>Get started</b>. App name: Kalyani. Choose your Gmail. Audience: <b>External</b>. Type your Gmail again and press <b>Create</b>.</> },
  { name: 'Publish', open: `${CONSOLE}auth/audience`, text: <>Press <b>Publish app</b> and confirm. Without this, the login ends after 7 days.</> },
  { name: 'Get the file', open: `${CONSOLE}auth/clients`, text: <>Press <b>Create client</b>, choose <b>Desktop app</b>, press <b>Create</b> and then <b>Download JSON</b>. Then choose that file here.</> },
]

/** Once for the company, one step at a time. The same file can be chosen on another laptop. */
const Setup = ({ onDone, onBack, setError }: { onDone: (m: Mail) => void; onBack: () => void; setError: (e: string) => void }) => {
  const [at, setAt] = useState(0)
  const file = useRef<HTMLInputElement>(null)
  const pick = async (f?: File) => {
    if (!f) return
    setError('')
    try { onDone(await api<Mail>('mail/google', 'PUT', { file: await f.text() })); say('The first-time setup is done. Now press the button and log in.') } catch (e) { setError(why(e)) }
    if (file.current) file.current.value = ''
  }
  const step = STEPS[at], last = at === STEPS.length - 1
  return <>
    <p className="hint">First-time setup at Google. It is needed only once. After it, you only press the button and log in.</p>
    <h3>Step {at + 1} of {STEPS.length}: {step.name}</h3>
    <p>{step.text}</p>
    <div className="one-button"><Btn kind={last ? undefined : 'primary'} onClick={() => window.open(step.open, '_blank', 'noopener,noreferrer')}>Open Google</Btn></div>
    {last && <>
      <div className="field"><label htmlFor="google-file">File from Google (.json)</label><input ref={file} id="google-file" type="file" accept=".json,application/json" onChange={e => pick(e.target.files?.[0])} /></div>
      <p className="hint">The file stays only on this laptop. Do not put it in a chat.</p>
    </>}
    <div className="form-end">
      <Btn onClick={() => at ? setAt(at - 1) : onBack()}>Back</Btn>
      {!last && <Btn onClick={() => setAt(at + 1)}>Done, next step</Btn>}
    </div>
    {!last && <div className="actions small-links"><Btn kind="quiet" onClick={() => setAt(STEPS.length - 1)}>I have the file already</Btn></div>}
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
      <div className="form-end"><Btn onClick={onBack}>Back</Btn><Btn type="submit" kind="primary" busy={busy}>Save and test</Btn></div>
      {busy && <p className="note working" role="status">Sending a test mail…</p>}
    </form>
  )
}
