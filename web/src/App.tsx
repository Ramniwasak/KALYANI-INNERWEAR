import { useCallback, useEffect, useState } from 'react'
import { api, onLoggedOut, why } from './api'
import { Login } from './Login'
import logo from './logo.png'
import { Users } from './Users'

export interface Me { user: string | null; admin: boolean }

/** Nothing except the login page is drawn until the server says who is logged in. */
export function App() {
  const [me, setMe] = useState<Me | null>(null)
  const [error, setError] = useState('')
  const [page, setPage] = useState<'home' | 'users'>('home')

  const check = useCallback(async () => {
    try { setMe(await api<Me>('me')); setError('') } catch (e) { setError(why(e)) }
  }, [])
  useEffect(() => {
    onLoggedOut(check)
    check()
    // Coming back to the page: the login may have ended meanwhile
    const back = () => { if (!document.hidden) check() }
    document.addEventListener('visibilitychange', back)
    return () => document.removeEventListener('visibilitychange', back)
  }, [check])

  const logout = async () => {
    try { await api('logout', 'POST', {}); setPage('home'); setMe({ user: null, admin: false }) } catch (e) { setError(why(e)) }
  }

  if (!me) return <main className="wait">{error ? <><p role="alert">{error}</p><button className="b go" onClick={check}>Try again</button></> : <p>Opening…</p>}</main>
  if (!me.user) return <Login done={m => { setPage('home'); setError(''); setMe(m) }} />
  return <>
    <header>
      <button className="home" onClick={() => setPage('home')}><img src={logo} width="442" height="198" alt="Kalyani, go to home" /></button>
      {me.admin && <button className="tab" aria-current={page === 'users' ? 'page' : undefined} onClick={() => setPage('users')}>Users</button>}
      <span className="who">{me.user}</span>
      <button className="tab" onClick={logout}>Logout</button>
    </header>
    {error && <p className="say bad strip" role="alert">{error}</p>}
    {page === 'users' && me.admin ? <Users me={me.user} /> : <main>
      <h1>Welcome, {me.user}</h1>
      <p className="note">You are logged in. New screens will come here one by one.</p>
    </main>}
  </>
}
