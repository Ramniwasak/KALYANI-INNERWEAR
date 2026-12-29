import { useRef, useState, type FormEvent } from 'react'
import { api, why } from './api'
import type { Me } from './App'
import logo from './logo.png'

export function Login({ done }: { done: (me: Me) => void }) {
  const [user, setUser] = useState(''), [password, setPassword] = useState(''), [show, setShow] = useState(false)
  const [error, setError] = useState(''), [busy, setBusy] = useState(false)
  const field = useRef<HTMLInputElement>(null)
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setError('')
    try { done(await api<Me>('login', 'POST', { user, password })) } catch (x) { setError(why(x)); setBusy(false); field.current?.select() }
  }
  return <main className="login">
    <img src={logo} width="442" height="198" alt="Kalyani, Comfort Within" />
    <form onSubmit={submit}>
      <h1>Login</h1>
      {error && <p className="say bad" role="alert">{error}</p>}
      <label htmlFor="user">User name</label>
      <input id="user" value={user} onChange={e => setUser(e.target.value)} autoComplete="username" autoCapitalize="none" spellCheck={false} autoFocus required />
      <label htmlFor="password">Password</label>
      <div className="secret">
        <input id="password" ref={field} type={show ? 'text' : 'password'} value={password} onChange={e => setPassword(e.target.value)} autoComplete="current-password" autoCapitalize="none" spellCheck={false} required />
        <button type="button" aria-pressed={show} aria-label="Show password" onClick={() => setShow(!show)}>{show ? 'Hide' : 'Show'}</button>
      </div>
      <button className="b go" disabled={busy}>{busy ? 'Please wait…' : 'Login'}</button>
      <p className="note">Forgot your password? Ask the admin for a new one.</p>
    </form>
  </main>
}
