import Checkbox from '@mui/material/Checkbox'
import { KeyRound, Mail, MessagesSquare, Plus, Power, Share2, ShieldCheck } from 'lucide-react'
import { useState } from 'react'
import { useLive } from '../api/live'
import { say, saved } from '../api/store'
import { DataTable } from '../components/DataTable'
import { Btn, Form, FormView, LoadError, Page, PopUp, RowBtn, Status, Text } from '../components/kit'
import { ALL_MODULES, type Right, type Rights } from '../navigation/modules'
import { ChatSettings } from './ChatSettings'
import { usePerson } from './Gate'
import { OpenForOthers } from './OpenForOthers'
import { SendingGmail } from './SendingGmail'
import { api, why } from './server'

interface User { id: number; name: string; admin: boolean; active: boolean; lastLogin: string | null; rights: Rights }
const when = (t: string | null) => (t ? new Date(t).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : 'Never')

/** For the main admin, and for the admin of a tab, sub tab or sheet. The server refuses these calls for everyone else. */
export const Users = () => {
  const { user: me, admin: main } = usePerson()
  const { data, error, loading, reload, put } = useLive<{ users: User[]; pages: string[] }>('users')
  const pages = data?.pages ?? []
  const [rightsOf, setRightsOf] = useState<User>()
  const [form, setForm] = useState<User | 'new'>()
  const [mail, setMail] = useState(false)
  const [chat, setChat] = useState(false)
  const [others, setOthers] = useState(false)
  /** Shows at once. When the server refuses it, the list goes back to what is true. */
  const turn = async (u: User) => {
    put(d => ({ ...d, users: d.users.map(x => (x.id === u.id ? { ...x, active: !u.active } : x)) }))
    try { await api(`users/${u.id}`, 'PATCH', { active: !u.active }); say(u.active ? `${u.name} cannot log in now` : `${u.name} can log in now`) } catch (e) {
      put(d => ({ ...d, users: d.users.map(x => (x.id === u.id ? { ...x, active: u.active } : x)) }))
      say(why(e), true)
    }
    reload()
  }
  return (
    <Page about={main ? 'People who can log in, and what each of them may do. A new user can do nothing until you give rights.' : 'What other users may do on the sheets where you are the admin.'} action={main && <><Btn icon={<Share2 size={16} />} onClick={() => setOthers(true)}>Open for others</Btn><Btn icon={<Mail size={16} />} onClick={() => setMail(true)}>Sending Gmail</Btn><Btn icon={<MessagesSquare size={16} />} onClick={() => setChat(true)}>Chat settings</Btn><Btn kind="primary" icon={<Plus size={18} />} onClick={() => setForm('new')}>Add user</Btn></>}>
      <LoadError error={error} old={!!data} loading={loading} retry={reload} />
      {(data || !error) && <DataTable name="Users" empty="No user yet." rows={data?.users} id={u => String(u.id)} cols={[
        { label: 'User name', val: u => u.name, cell: u => <b>{u.name}</b> },
        { label: 'Rights', cell: u => <Summary user={u} pages={pages} /> },
        ...(main ? [{ label: 'Login', val: (u: User) => (u.active ? 'On' : 'Off'), cell: (u: User) => <Status tone={u.active ? 'good' : 'bad'}>{u.active ? 'On' : 'Off'}</Status> },
        { label: 'Last login', val: (u: User) => when(u.lastLogin) }] : []),
      ]} action={u => <>{!u.admin && <RowBtn label="Rights" icon={<ShieldCheck size={16} />} onClick={() => setRightsOf(u)} />}{main && <RowBtn short label="New password" icon={<KeyRound size={16} />} onClick={() => setForm(u)} />}{main && u.name !== me && <RowBtn short label={u.active ? 'Turn login off' : 'Turn login on'} icon={<Power size={16} />} onClick={() => turn(u)} />}</>} />}
      {rightsOf && <RightsForm user={rightsOf} pages={pages} main={main} onClose={() => setRightsOf(undefined)} onDone={reload} />}
      {others && <OpenForOthers onClose={() => setOthers(false)} />}
      {chat && <ChatSettings onClose={() => setChat(false)} />}
      {mail && <SendingGmail onClose={() => setMail(false)} />}
      {form && <Edit user={form} onClose={() => setForm(undefined)} onDone={reload} />}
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
      say(user === 'new' ? `${name.trim().toLowerCase()} is added. Now press Rights to say what this user may do.` : `New password saved for ${user.name}`)
      onDone(); onClose()
    } catch (e) { setError(why(e)); setBusy(false) }
  }
  return (
    <PopUp title={user === 'new' ? 'Add user' : `New password for ${user.name}`} onClose={onClose}>
      <form noValidate onSubmit={e => { e.preventDefault(); save() }}>
        {error && <p className="note bad" role="alert">{error}</p>}
        {user === 'new' && <Text label="User name" value={name} onChange={setName} auto />}
        <Text label="Password" value={password} onChange={setPassword} auto={user !== 'new'} hint="8 letters or more, not only numbers. Tell it to the person yourself." />
        <div className="form-end"><Btn onClick={onClose}>Cancel</Btn><Btn type="submit" kind="primary" busy={busy}>Save</Btn></div>
      </form>
    </PopUp>
  )
}

const COLUMNS: [Right, string][] = [['view', 'View'], ['add', 'Add'], ['update', 'Update'], ['delete', 'Delete'], ['admin', 'Admin']]
const NAMES = Object.fromEntries(COLUMNS) as Record<Right, string>
/** The tabs, sub tabs and sheets that rights can be given on. The server says which of them this person may manage. */
const tree = (pages: string[]) => ALL_MODULES.flatMap(main => {
  const subs = main.subs.map(s => ({ name: s.name, pages: s.pages.filter(p => pages.includes(p.path)) })).filter(s => s.pages.length)
  return subs.length ? [{ name: main.name, subs }] : []
})
const text = (has: Right[] = []) => (has.includes('admin') ? 'Admin' : has.map(r => NAMES[r]).join(', '))

/** The rights of a user in a few words, one line for each sub tab. */
const Summary = ({ user, pages }: { user: User; pages: string[] }) => {
  if (user.admin) return <>Main admin: all rights</>
  const lines = tree(pages).flatMap(m => m.subs.flatMap(s => {
    const same = new Map<string, string[]>()
    for (const p of s.pages) { const has = text(user.rights[p.path]); if (has) same.set(has, [...(same.get(has) ?? []), p.name]) }
    if (!same.size) return []
    return [`${s.name}: ${[...same].map(([has, on]) => `${has} (${on.length === s.pages.length ? 'all sheets' : on.length > 3 ? `${on.length} sheets` : on.join(', ')})`).join('; ')}`]
  }))
  return lines.length ? <>{lines.map(l => <div key={l}>{l}</div>)}</> : <Status tone="wait">No rights yet</Status>
}

/** One tick for a sheet, a whole sub tab or a whole tab. A line in the box: only some of the sheets below have it. */
const RightsForm = ({ user, pages, main, onClose, onDone }: { user: User; pages: string[]; main: boolean; onClose: () => void; onDone: () => void }) => {
  const [rights, setRights] = useState<Rights>(user.rights)
  const [busy, setBusy] = useState(false)
  // Only the main admin makes or changes an admin, so for others such a sheet is closed.
  const closed = (path: string) => !main && !!user.rights[path]?.includes('admin')
  const tick = (paths: string[], right: Right, on: boolean) => setRights(old => ({ ...old, ...Object.fromEntries(paths.filter(p => !closed(p)).map(p => {
    const has = new Set(old[p])
    if (on) { has.add(right).add('view'); if (right === 'admin') COLUMNS.forEach(([r]) => has.add(r)) }
    else if (right === 'view') has.clear()
    else { has.delete(right); has.delete('admin') }
    return [p, COLUMNS.map(([r]) => r).filter(r => has.has(r))]
  })) }))
  const save = async () => {
    const changed = pages.filter(p => text(rights[p]) !== text(user.rights[p]))
    if (!changed.length) return say('Nothing was changed')
    setBusy(true)
    try {
      await api(`users/${user.id}/rights`, 'PUT', { rights: Object.fromEntries(changed.map(p => [p, rights[p] ?? []])) })
      say(`Rights saved for ${user.name}`); saved(); onDone(); onClose()
    } catch (e) { say(why(e), true); setBusy(false) }
  }
  const line = (name: string, paths: string[], level: number) => (
    <tr key={`${level}${name}`} className={`level-${'abc'[level]}`}><th scope="row">{name}</th>
      {COLUMNS.filter(([r]) => main || r !== 'admin').map(([r, label]) => {
        const n = paths.filter(p => rights[p]?.includes(r)).length
        return <td key={r}><Checkbox checked={n === paths.length} indeterminate={n > 0 && n < paths.length} disabled={paths.every(closed)} onChange={() => tick(paths, r, n < paths.length)} slotProps={{ input: { 'aria-label': `${label}, ${name}` } }} /></td>
      })}
    </tr>
  )
  return (
    <FormView title={`Rights of ${user.name}`} onClose={onClose}>
      <Form submit="Save rights" busy={busy} onSubmit={save}>
        <p>Tick a tab or a sub tab to give the right on every sheet in it, or tick single sheets.</p>
        <div className="rights"><table>
          <thead><tr><th scope="col">Tab, sub tab, sheet</th>{COLUMNS.filter(([r]) => main || r !== 'admin').map(([r, label]) => <th key={r} scope="col">{label}</th>)}</tr></thead>
          <tbody>{tree(pages).flatMap(m => [line(m.name, m.subs.flatMap(s => s.pages.map(p => p.path)), 0), ...m.subs.flatMap(s => [line(s.name, s.pages.map(p => p.path), 1), ...s.pages.map(p => line(p.name, [p.path], 2))])])}</tbody>
        </table></div>
        {main ? <p className="hint">Admin: may do everything on that sheet, and may give View, Add, Update and Delete on it to other users. In Store nothing is deleted: Delete means cancel a document, and Admin means approve. Only you, the main admin, can make an admin, add a user or give a new password.</p>
          : <p className="hint">You see only the sheets where you are the admin.</p>}
      </Form>
    </FormView>
  )
}
