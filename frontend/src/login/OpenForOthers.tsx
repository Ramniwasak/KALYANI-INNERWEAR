import { useEffect, useState } from 'react'
import { say } from '../api/store'
import { ANDROID_APP } from '../app/tokens'
import { Btn, PopUp, Text } from '../components/kit'
import { TextWait } from '../components/wait'
import { ApiError, api, why } from './server'

interface Link { state: 'off' | 'starting' | 'on'; link: string; error: string; note: string; ready: boolean; domain: string }
const page = (to: string, name: string) => <a href={to} target="_blank" rel="noreferrer">{name}</a>

/** A web address that stays the same, for other people, while this laptop is on. Only for the main admin. */
export const OpenForOthers = ({ onClose }: { onClose: () => void }) => {
  const [now, setNow] = useState<Link>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [change, setChange] = useState(false)
  const [token, setToken] = useState('')
  const [domain, setDomain] = useState('')
  const call = async (body?: object) => {
    try {
      const got = await api<Link>('outside', body && 'PUT', body)
      if (got.ready === undefined) throw new ApiError('', 404) // before version 26 there was another link
      setNow(got); setError(''); return true
    } catch (e) { setError(e instanceof ApiError && e.status === 404 ? 'This needs the newest version. Close the black window, start Kalyani again and type y.' : why(e)); return false }
  }
  const put = async (body: object) => { setBusy(true); const ok = await call(body); setBusy(false); return ok }
  useEffect(() => { call() }, [])
  useEffect(() => {
    if (now?.state !== 'starting') return
    const t = setTimeout(() => call(), 2000)
    return () => clearTimeout(t)
  }, [now])
  const save = async () => { if (await put({ token, domain })) { setToken(''); setChange(false) } }
  const copy = async () => {
    try { await navigator.clipboard.writeText(now!.link); say('Link copied') } catch { say('Could not copy. Select the link and copy it.', true) }
  }
  const problem = error || now?.error
  const setup = now && (!now.ready || change)
  return (
    <PopUp title="Open for others" onClose={onClose}>
      <p>Gives a link that opens this software on any phone or laptop. The link stays the same, also after an update. Everybody needs their own login: users from this page, vendors with their mobile number.</p>
      {problem && <p className="note bad" role="alert">{problem}</p>}
      {!now && !problem && <TextWait lines={7} />}
      {setup ? (
        <form noValidate onSubmit={e => { e.preventDefault(); save() }}>
          <p>The link comes from the free service ngrok. You do this <b>only once</b>:</p>
          <ol className="steps">
            <li>Open {page('https://dashboard.ngrok.com/signup', 'ngrok sign up')} and make a free account. It is easiest with the Google button. No card is needed.</li>
            <li>Open {page('https://dashboard.ngrok.com/get-started/your-authtoken', 'Your Authtoken')} and press Copy.</li>
            <li>Paste it in the box below and press Save and turn on.</li>
          </ol>
          <Text label="ngrok token" type="password" value={token} onChange={setToken} hint="It is like a password: do not send it to anybody. It is kept only on this laptop." />
          <Text label="ngrok domain (can stay blank)" value={domain} onChange={setDomain} hint="Fill it only when the software asks for it." />
          <div className="form-end"><Btn onClick={change ? () => setChange(false) : onClose}>{change ? 'Back' : 'Close'}</Btn><Btn type="submit" kind="primary" busy={busy} disabled={!token.trim()}>Save and turn on</Btn></div>
        </form>
      ) : now && <>
        {now.state === 'starting' && <p className="note working" role="status">Opening the link and checking that it works. This can take a minute…</p>}
        {now.state === 'on' && <p className="note" role="status"><a href={now.link} target="_blank" rel="noreferrer">{now.link}</a></p>}
        {now.state === 'off' && now.domain && <p>Your link is <b>{now.domain}</b>. It is off now, so nobody can open it.</p>}
        {now.note && <p className="note bad" role="alert">{now.note}</p>}
        <ul className="steps">
          <li>Android phone: the Kalyani app is easier than the browser. Send {page(ANDROID_APP, 'the app')} and this link. The app asks for the link only once.</li>
          <li>In a browser: the first time, people see a page of ngrok. They press <b>Visit Site</b>, and then the login comes.</li>
          <li>It works while this laptop is on, has internet and the black window is open. The laptop must not sleep.</li>
          <li>After an update the same link opens again by itself. People refresh the page and log in again.</li>
          <li>It stays on until you press Turn off. Send the link only to people you know.</li>
          <li>Free limit in a month: 1 GB and 20,000 requests.</li>
        </ul>
        <div className="form-end">
          <Btn onClick={onClose}>Close</Btn>
          {now.state !== 'starting' && <Btn onClick={() => { setDomain(''); setChange(true) }}>Change token</Btn>}
          {now.state === 'off' ? <Btn kind="primary" busy={busy} onClick={() => put({ on: true })}>Turn on</Btn> : <Btn busy={busy} onClick={() => put({ on: false })}>Turn off</Btn>}
          {now.state === 'on' && <Btn kind="primary" onClick={copy}>Copy link</Btn>}
        </div>
      </>}
    </PopUp>
  )
}
