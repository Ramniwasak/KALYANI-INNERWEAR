import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { copyFromBrowser, inBrowser, loadMasters } from '../../api/masters'
import { Btn, plural } from '../../components/kit'
import { ApiError, why } from '../../login/server'

const READ_AGAIN = 30_000
/** Chosen until the page is opened again, or until the first row is saved. */
let startEmpty = false

/** After login: reads the masters from the database before any page opens, and again now and then for what others saved. */
export const Database = ({ children }: { children: ReactNode }) => {
  const [state, setState] = useState<'reading' | 'ready' | 'empty' | 'old' | 'error'>('reading')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const last = useRef(0)
  const { pathname } = useLocation()

  const read = useCallback(async () => {
    last.current = Date.now()
    try { setState(await loadMasters() || startEmpty ? 'ready' : 'empty'); setError('') } catch (e) {
      const status = (e as ApiError).status
      last.current = 0
      // When the server does not answer or the login has ended, the gate covers everything by itself.
      if (status > 0 && status !== 403) setState(s => (status === 404 ? 'old' : s === 'ready' ? s : 'error'))
      setError(why(e))
    }
  }, [])
  useEffect(() => {
    const maybe = () => { if (!document.hidden && Date.now() - last.current > READ_AGAIN) read() }
    maybe()
    document.addEventListener('visibilitychange', maybe)
    return () => document.removeEventListener('visibilitychange', maybe)
  }, [read, pathname])

  if (state === 'ready') return children
  const copy = async () => {
    setBusy(true); setError('')
    try { await copyFromBrowser(); setState('ready') } catch (e) {
      if ((e as ApiError).status === 409) await read()
      else setError(why(e))
    }
    setBusy(false)
  }
  const { lines, typed } = state === 'empty' ? inBrowser() : { lines: 0, typed: 0 }
  return (
    <main className="gate"><section className="gate-box" aria-live="polite">
      {state === 'reading' && <p>Opening the masters…</p>}
      {state === 'old' && <>
        <h1>This laptop needs the new version</h1>
        <p>An older Start Kalyani is running. Your data is safe in MySQL.</p>
        <ol><li>Close its black window.</li><li>Double-click <b>Start Kalyani</b>. Type <b>y</b> when it asks to get the new version.</li><li>Does this message come again? Then replace the two files in the folder <b>Kalyani MySQL Test</b> on the Desktop with the ones of the newest zip, and start again.</li></ol>
      </>}
      {state === 'error' && <><h1>Something went wrong</h1><p>{error}</p></>}
      {state === 'empty' && <>
        <h1>The masters are empty</h1>
        <p>The database has no rows yet. You can start empty, or copy what this browser has. It has {plural(lines, 'line')}: {typed ? <><b>{plural(typed, 'line')}</b> typed or changed by you, the rest is sample data.</> : 'all of it is sample data.'}</p>
        {error && <p className="note bad" role="alert">{error}</p>}
      </>}
      {state === 'empty' ? <><Btn kind="primary" disabled={busy} onClick={() => { startEmpty = true; setState('ready') }}>Start empty</Btn><Btn kind="primary" disabled={busy} onClick={copy}>{busy ? 'Copying…' : 'Copy to MySQL'}</Btn></>
        : state !== 'reading' && <Btn kind="primary" onClick={() => { setState('reading'); read() }}>Try again</Btn>}
    </section></main>
  )
}
