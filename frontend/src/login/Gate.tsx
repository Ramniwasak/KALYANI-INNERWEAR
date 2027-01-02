import OutlinedInput from '@mui/material/OutlinedInput'
import { Activity, createContext, useCallback, useContext, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { forgetChat } from '../api/chat'
import { forgetLive, onStale } from '../api/live'
import { forgetNotices } from '../api/notices'
import { forgetMasters, onSaved } from '../api/store'
import { Btn, Field } from '../components/kit'
import { AppWait, TextWait } from '../components/wait'
import { keepOnlyMine, leaveAll } from '../layout/workspace'
import { setRights, type Rights } from '../navigation/modules'
import { Brand } from './Brand'
import { VendorHome, VendorWait } from './VendorHome'
import { Otp } from './Otp'
import { allowed, api, ApiError, forget, ON_WEB, onProblem, why, type Me, type OtpAsked, type Vendor } from './server'

/** connect: the browser will ask for permission, so it waits for a press. off: no server. blocked: permission refused. */
type State = 'opening' | 'connect' | 'off' | 'blocked' | 'error' | 'login' | 'in'
interface Person { user: string; admin: boolean; rights: Rights; vendor?: Vendor; logout: () => void }

const Who = createContext<Person | null>(null)
export const usePerson = () => useContext(Who)!

const CHECK_AGAIN = 60_000

/** Who used this browser last, only as the kind of page, so that the right frame stands there while the server is asked. */
const KIND = 'kalyani-frame'
const kindOf = () => { try { return localStorage.getItem(KIND) } catch { return null } }
const keepKind = (kind: 'office' | 'vendor' | '') => { try { if (kind) localStorage.setItem(KIND, kind); else localStorage.removeItem(KIND) } catch { /* then the login page stands there */ } }

/**
 * The software opens only after the server has said who is logged in. There is no check in the browser itself:
 * when the server does not answer, nobody gets in. When a login ends, the pages are covered but kept, so typed work
 * is still there after the same person logs in again.
 */
export const Gate = ({ children }: { children: ReactNode }) => {
  const [state, setState] = useState<State>('opening')
  const [me, setMe] = useState<Omit<Person, 'logout'> | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const last = useRef(0)
  const person = useRef('') // whose lists are in memory
  const [kind] = useState(kindOf)
  const { pathname } = useLocation()

  const enter = useCallback((m: Me) => {
    last.current = Date.now()
    if (m.user) {
      const next = { user: m.user, admin: m.admin, rights: m.rights ?? {}, vendor: m.vendor }
      if (person.current !== m.user) { person.current = m.user; forgetLive(); forgetMasters(); forgetChat(); forgetNotices() }
      if (setRights(next)) keepOnlyMine()
      keepKind(m.vendor ? 'vendor' : 'office')
      setMe(next); setState('in')
    } else { forget(); setState('login') }
  }, [])
  const check = useCallback(async () => {
    try { enter(await api<Me>('me')) } catch (e) { if ((e as ApiError).status > 0) { setError(why(e)); setState('error') } }
  }, [enter])
  const again = async () => { setBusy(true); await check(); setBusy(false) }

  useEffect(() => {
    onProblem(async e => {
      if (e.status) { forget(); setState('login') } else setState(ON_WEB && await allowed() === 'denied' ? 'blocked' : 'off')
    })
    if (!ON_WEB) check()
    else allowed().then(p => { if (p === 'granted') check(); else setState(p === 'denied' ? 'blocked' : 'connect') })
  }, [check])

  // The login may have ended meanwhile, or somebody was turned off: ask again while the software is used.
  const inside = state === 'in'
  useEffect(() => {
    if (!inside) return
    const maybe = () => { if (!document.hidden && Date.now() - last.current > CHECK_AGAIN) { last.current = Date.now(); check() } }
    maybe()
    document.addEventListener('visibilitychange', maybe)
    const stop = onSaved(maybe), rights = onStale('me', check) // somebody changed the rights of a user
    return () => { document.removeEventListener('visibilitychange', maybe); stop(); rights() }
  }, [inside, pathname, check])

  const logout = async () => {
    if (!await leaveAll()) return
    try { await api('logout', 'POST', {}) } catch { /* the gate already shows why */ }
    forget(); keepKind('')
    person.current = ''; setMe(null); forgetLive(); forgetMasters(); forgetChat(); forgetNotices()
    setState(s => (s === 'in' ? 'login' : s))
  }

  if (state === 'opening' && kind) return kind === 'vendor' ? <VendorWait /> : <AppWait />
  return <>
    {state !== 'in' && <main className="gate">
      <Brand />
      {state === 'login' ? <Login done={enter} /> : <section className="gate-box" aria-live="polite">
        {state === 'opening' && <TextWait lines={5} />}
        {state === 'connect' && <>
          <h1>Connect to this laptop</h1>
          <p>The login is checked on the laptop, so <b>Start Kalyani</b> must be running there.</p>
          <p>If the browser asks for permission, press <b>Allow</b>.</p>
        </>}
        {state === 'off' && <>
          <h1>Software is not running</h1>
          <p>Nobody can log in until it runs.</p>
          <ol>
            {ON_WEB && <li>Use the laptop that has the software. This link does not work on a phone or another computer yet.</li>}
            <li>Open the folder <b>Kalyani MySQL Test</b> on the Desktop.</li>
            <li>Double-click <b>Start Kalyani</b> and keep its window open.</li>
          </ol>
        </>}
        {state === 'blocked' && <>
          <h1>The browser has blocked it</h1>
          <ol>
            <li>Press the icon on the left of the web address, at the top.</li>
            <li>Allow <b>Apps on device</b> or <b>Local network access</b>.</li>
            <li>Open this page again.</li>
          </ol>
        </>}
        {state === 'error' && <><h1>Something went wrong</h1><p>{error}</p></>}
        {state !== 'opening' && <Btn kind="primary" onClick={again} busy={busy}>{state === 'connect' ? 'Connect' : 'Try again'}</Btn>}
      </section>}
    </main>}
    {me && <Activity key={me.user} mode={inside ? 'visible' : 'hidden'}><Who.Provider value={{ ...me, logout }}>{me.vendor ? <VendorHome vendor={me.vendor} logout={logout} /> : children}</Who.Provider></Activity>}
  </>
}

const Login = ({ done }: { done: (me: Me) => void }) => {
  const [user, setUser] = useState('')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [asked, setAsked] = useState<OtpAsked>()
  const secret = useRef<HTMLInputElement>(null)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!user.trim() || !password) return setError('Type your user name and password.')
    setBusy(true); setError('')
    try {
      const got = await api<Me | OtpAsked>('login', 'POST', { user, password })
      if ('otp' in got) { setAsked(got); setPassword(''); setBusy(false) } else done(got)
    } catch (x) { setError(why(x)); setBusy(false); secret.current?.select() }
  }
  if (asked) return <Otp key={asked.otp} asked={asked} again={setAsked} done={done} back={() => setAsked(undefined)} />
  const plain = { autoCapitalize: 'none', spellCheck: false }
  return (
    <form className="gate-box" onSubmit={submit} noValidate>
      <h1>Login</h1>
      {error && <p className="note bad" role="alert">{error}</p>}
      <Field label="User name" hint="Vendor: your mobile number">{id => <OutlinedInput id={id} fullWidth autoFocus autoComplete="username" slotProps={{ input: plain }} value={user} onChange={e => setUser(e.target.value)} />}</Field>
      <Field label="Password">{id => <OutlinedInput id={id} fullWidth inputRef={secret} type={show ? 'text' : 'password'} autoComplete="current-password" slotProps={{ input: plain }} value={password} onChange={e => setPassword(e.target.value)}
        endAdornment={<button type="button" className="show-secret" aria-label="Show password" aria-pressed={show} onClick={() => setShow(!show)}>{show ? 'Hide' : 'Show'}</button>} />}</Field>
      <Btn type="submit" kind="primary" busy={busy}>Login</Btn>
      <p className="hint">Forgot your password? Ask the admin for a new one. Vendor: ask Kalyani.</p>
    </form>
  )
}
