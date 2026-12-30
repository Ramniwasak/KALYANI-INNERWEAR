import { useEffect, useState } from 'react'
import { say } from '../api/store'
import { Btn, PopUp } from '../components/kit'
import { ApiError, api, why } from './server'

interface Link { state: 'off' | 'starting' | 'on'; link: string; error: string; note?: string }

/** A web address for testing with other people, while this laptop is on. Only for the main admin. */
export const OpenForOthers = ({ onClose }: { onClose: () => void }) => {
  const [now, setNow] = useState<Link>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const call = async (on?: boolean) => {
    try { setNow(await (on === undefined ? api<Link>('outside') : api<Link>('outside', 'PUT', { on }))); setError('') }
    catch (e) { setError(e instanceof ApiError && e.status === 404 ? 'This needs version 19. Close the black window, start Kalyani again and type y.' : why(e)) }
  }
  const turn = async (on: boolean) => { setBusy(true); await call(on); setBusy(false) }
  useEffect(() => { call() }, [])
  useEffect(() => {
    if (now?.state !== 'starting') return
    const t = setTimeout(() => call(), 2000)
    return () => clearTimeout(t)
  }, [now])
  const copy = async () => {
    try { await navigator.clipboard.writeText(now!.link); say('Link copied') } catch { say('Could not copy. Select the link and copy it.', true) }
  }
  const problem = error || now?.error
  return (
    <PopUp title="Open for others" onClose={onClose}>
      <p>Gives a link that opens this software on any phone or laptop, for testing. Everybody needs their own login: users from this page, vendors with their mobile number.</p>
      {problem && <p className="note bad" role="alert">{problem}</p>}
      {now?.state === 'starting' && <p className="note" role="status">Making the link and checking that it opens. This takes 1 or 2 minutes, and longer the first time (a download of 56 MB)…</p>}
      {now?.state === 'on' && <p className="note good" role="status"><a href={now.link} target="_blank" rel="noreferrer">{now.link}</a></p>}
      {now?.state === 'on' && now.note && <p className="note bad" role="alert">{now.note}</p>}
      <ul className="steps">
        <li>It works only while this laptop is on, has internet and the black window is open. The laptop must not sleep.</li>
        <li>Does a phone say that the address is not found? Turn off its WiFi, use mobile data and open the link again.</li>
        <li>Each time you turn it on, the link is a new one. Send the new link again.</li>
        <li>Anybody who has the link sees the login page. Send it only to people you know, and turn it off after testing.</li>
      </ul>
      <div className="form-end">
        <Btn onClick={onClose}>Close</Btn>
        {now?.state === 'on' && <Btn kind="primary" onClick={copy}>Copy link</Btn>}
        {now && (now.state === 'off' ? <Btn kind="primary" disabled={busy} onClick={() => turn(true)}>Turn on</Btn> : <Btn disabled={busy} onClick={() => turn(false)}>Turn off</Btn>)}
      </div>
    </PopUp>
  )
}
