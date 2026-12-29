import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { api, why } from './api'

interface User { id: number; name: string; admin: boolean; active: boolean; lastLogin: string | null }

const when = (t: string | null) => t ? new Date(t).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : 'Never'

/** Admin only: the server refuses these calls for everyone else. */
export function Users({ me }: { me: string }) {
  const [users, setUsers] = useState<User[] | null>(null)
  const [form, setForm] = useState<User | 'new' | null>(null) // the small form that is open
  const [name, setName] = useState(''), [password, setPassword] = useState('')
  const [say, setSay] = useState({ bad: false, text: '' }), [busy, setBusy] = useState(false)

  const load = useCallback(async () => setUsers((await api<{ users: User[] }>('users')).users), [])
  useEffect(() => { load().catch(e => setSay({ bad: true, text: why(e) })) }, [load])

  const open = (f: User | 'new' | null) => { setForm(f); setName(''); setPassword(''); setSay({ bad: false, text: '' }) }
  const send = async (path: string, method: string, body: unknown, good: string) => {
    setBusy(true)
    try { await api(path, method, body); open(null); setSay({ bad: false, text: good }); await load() } catch (e) { setSay({ bad: true, text: why(e) }) } finally { setBusy(false) }
  }
  const save = (e: FormEvent) => {
    e.preventDefault()
    if (form === 'new') send('users', 'POST', { name, password }, `${name.trim().toLowerCase()} can login now.`)
    else if (form) send(`users/${form.id}`, 'PATCH', { password }, `New password is saved for ${form.name}.`)
  }

  return <main>
    <div className="line"><h1>Users</h1><button className="b go" onClick={() => open('new')}>Add user</button></div>
    {say.text && <p className={'say ' + (say.bad ? 'bad' : 'good')} role="status">{say.text}</p>}
    {form && <form className="card" onSubmit={save} key={form === 'new' ? 'new' : form.id}>
      <h2>{form === 'new' ? 'Add user' : `New password for ${form.name}`}</h2>
      {form === 'new' && <><label htmlFor="name">User name</label><input id="name" value={name} onChange={e => setName(e.target.value)} autoComplete="off" autoCapitalize="none" spellCheck={false} autoFocus required /></>}
      <label htmlFor="new">Password</label>
      <input id="new" value={password} onChange={e => setPassword(e.target.value)} autoComplete="off" autoCapitalize="none" spellCheck={false} autoFocus={form !== 'new'} minLength={8} required aria-describedby="hint" />
      <p className="note" id="hint">8 letters or more, not only numbers. Tell it to the person yourself.</p>
      <div className="acts"><button className="b go" disabled={busy}>Save</button><button type="button" className="b" onClick={() => open(null)}>Cancel</button></div>
    </form>}
    {users && <ul className="users">{users.map(u => <li key={u.id} className={u.active ? '' : 'off'}>
      <div><b>{u.name}</b>{u.admin && <i>Admin</i>}{!u.active && <i>Off</i>}<p className="note">Last login: {when(u.lastLogin)}</p></div>
      <div className="acts">
        <button className="b" disabled={busy} onClick={() => open(u)}>New password</button>
        {u.name !== me && <button className="b" disabled={busy} onClick={() => send(`users/${u.id}`, 'PATCH', { active: !u.active }, u.active ? `${u.name} cannot login now.` : `${u.name} can login now.`)}>{u.active ? 'Turn off' : 'Turn on'}</button>}
      </div>
    </li>)}</ul>}
  </main>
}
