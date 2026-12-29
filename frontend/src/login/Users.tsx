import { useCallback, useEffect, useState } from 'react'
import { say } from '../api/store'
import { DataTable } from '../components/DataTable'
import { Btn, Page, PopUp, Status, Text } from '../components/kit'
import { usePerson } from './Gate'
import { api, why } from './server'

interface User { id: number; name: string; admin: boolean; active: boolean; lastLogin: string | null }
const when = (t: string | null) => (t ? new Date(t).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : 'Never')

/** Admin only: the server refuses these calls for everyone else. */
export const Users = () => {
  const { user: me } = usePerson()
  const [users, setUsers] = useState<User[]>()
  const [form, setForm] = useState<User | 'new'>()
  const [error, setError] = useState('')
  const load = useCallback(async () => { try { setUsers((await api<{ users: User[] }>('users')).users); setError('') } catch (e) { setError(why(e)) } }, [])
  useEffect(() => { load() }, [load])
  const turn = async (u: User) => {
    try { await api(`users/${u.id}`, 'PATCH', { active: !u.active }); say(u.active ? `${u.name} cannot log in now` : `${u.name} can log in now`); await load() } catch (e) { say(why(e), true) }
  }
  return (
    <Page title="Users" about="People who can log in to the software." action={<Btn kind="primary" onClick={() => setForm('new')}>Add user</Btn>}>
      {error && <p className="note bad" role="alert">{error}</p>}
      {users && <DataTable name="Users" empty="No user yet." rows={users} id={u => String(u.id)} cols={[
        { label: 'User name', val: u => u.name, cell: u => <b>{u.name}</b> },
        { label: 'Type', val: u => (u.admin ? 'Admin' : 'User') },
        { label: 'Login', val: u => (u.active ? 'On' : 'Off'), cell: u => <Status tone={u.active ? 'good' : 'bad'}>{u.active ? 'On' : 'Off'}</Status> },
        { label: 'Last login', val: u => when(u.lastLogin) },
      ]} action={u => <><Btn onClick={() => setForm(u)}>New password</Btn>{u.name !== me && <Btn onClick={() => turn(u)}>{u.active ? 'Turn off' : 'Turn on'}</Btn>}</>} />}
      {form && <Edit user={form} onClose={() => setForm(undefined)} onDone={load} />}
    </Page>
  )
}

const Edit = ({ user, onClose, onDone }: { user: User | 'new'; onClose: () => void; onDone: () => void }) => {
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const save = async () => {
    setBusy(true); setError('')
    try {
      if (user === 'new') await api('users', 'POST', { name, password })
      else await api(`users/${user.id}`, 'PATCH', { password })
      say(user === 'new' ? `${name.trim().toLowerCase()} can log in now` : `New password saved for ${user.name}`)
      onDone(); onClose()
    } catch (e) { setError(why(e)); setBusy(false) }
  }
  return (
    <PopUp title={user === 'new' ? 'Add user' : `New password for ${user.name}`} onClose={onClose}>
      <form noValidate onSubmit={e => { e.preventDefault(); save() }}>
        {error && <p className="note bad" role="alert">{error}</p>}
        {user === 'new' && <Text label="User name" value={name} onChange={setName} auto />}
        <Text label="Password" value={password} onChange={setPassword} auto={user !== 'new'} hint="8 letters or more, not only numbers. Tell it to the person yourself." />
        <div className="form-end"><Btn onClick={onClose}>Cancel</Btn><Btn type="submit" kind="primary" disabled={busy}>Save</Btn></div>
      </form>
    </PopUp>
  )
}
