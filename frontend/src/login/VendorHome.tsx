import OutlinedInput from '@mui/material/OutlinedInput'
import { useEffect, useState, type FormEvent } from 'react'
import { say } from '../api/store'
import { Btn, Facts, Field, PopUp, ReadLine, ToastBox } from '../components/kit'
import { OrdersWait } from '../components/wait'
import { ChatButton, ChatPanel } from '../modules/chat/ChatPanel'
import { VendorGuide } from '../modules/guide/vendor-guide'
import { PriceList } from '../modules/vendor/PriceList'
import { VendorOrders } from '../modules/vendor/VendorOrders'
import { Brand } from './Brand'
import logo from './logo.png'
import { api, why, type Vendor } from './server'

/** The frame of the vendor pages, until it is known that the login is still good. */
export const VendorWait = () => <div className="vendor"><header className="vendor-bar"><img src={logo} width="442" height="198" alt="Kalyani" /></header><main><OrdersWait /></main></div>

/** What a vendor sees after the login: the own orders. The own details and the password are behind a button. */
export const VendorHome = ({ vendor, logout }: { vendor: Vendor; logout: () => void }) => {
  const [open, setOpen] = useState<'details' | 'password' | 'guide'>()
  const [tab, setTab] = useState<'orders' | 'prices'>('orders')
  const [seen, setSeen] = useState(false) // the price page is loaded when it is opened first, and then keeps what is typed
  useEffect(() => { document.title = `${vendor.name} · Kalyani` }, [vendor.name])
  if (open === 'password') return <main className="gate">
    <Brand />
    <ChangePassword phone={vendor.phone} onClose={ok => { setOpen(undefined); if (ok) say('Your new password is saved. Use it from the next login.') }} />
  </main>
  return (
    <div className="vendor">
      <ReadLine />
      <header className="vendor-bar"><img src={logo} width="442" height="198" alt="Kalyani" /><div className="vendor-who"><b>{vendor.name}</b>{vendor.person !== vendor.name && <small>{vendor.person}</small>}</div><ChatButton><span className="desk-only">Chat</span></ChatButton><Btn onClick={() => setOpen('guide')}>Guide</Btn><Btn onClick={() => setOpen('details')}>My details</Btn><Btn onClick={logout}>Logout</Btn></header>
      {vendor.work === 'Raw material' && <nav className="vendor-tabs" aria-label="Pages">
          <button aria-current={tab === 'orders' ? 'page' : undefined} onClick={() => setTab('orders')}>Your orders</button>
          <button aria-current={tab === 'prices' ? 'page' : undefined} onClick={() => { setTab('prices'); setSeen(true) }}>Your prices</button>
        </nav>}
      <main>
        <div className="appear" hidden={tab !== 'orders'}><VendorOrders vendor={vendor} /></div>
        {seen && <div className="appear" hidden={tab !== 'prices'}><PriceList /></div>}
      </main>
      {open === 'guide' && <VendorGuide raw={vendor.work === 'Raw material'} onClose={() => setOpen(undefined)} />}
      {open === 'details' && <PopUp title="My details" onClose={() => setOpen(undefined)}>
        <Facts facts={[['Vendor', vendor.name], ['Vendor ID', vendor.id], ['You are', `${vendor.person} (${vendor.who})`], ['Work', vendor.work], ['Phone', vendor.phone], ['OTP goes to', vendor.email]]} />
        <p className="hint">Is something wrong here? Tell Kalyani.</p>
        <div className="form-end"><Btn kind="primary" onClick={() => setOpen('password')}>Change password</Btn></div>
      </PopUp>}
      <ChatPanel />
      <ToastBox />
    </div>
  )
}

const ChangePassword = ({ phone, onClose }: { phone: string; onClose: (saved: boolean) => void }) => {
  const [v, setV] = useState({ old: '', new: '', same: '' })
  const [show, setShow] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!v.old || !v.new) return setError('Type the present password and the new one.')
    if (v.new !== v.same) return setError('The two new passwords are not the same.')
    setBusy(true); setError('')
    try { await api('vendor/password', 'POST', { old: v.old, new: v.new }); onClose(true) } catch (x) { setError(why(x)); setBusy(false) }
  }
  const box = (key: keyof typeof v, label: string, hint?: string) => (
    <Field label={label} hint={hint}>{id => <OutlinedInput id={id} fullWidth autoFocus={key === 'old'} type={show ? 'text' : 'password'} autoComplete={key === 'old' ? 'current-password' : 'new-password'}
      slotProps={{ input: { autoCapitalize: 'none', spellCheck: false } }} value={v[key]} onChange={e => setV({ ...v, [key]: e.target.value })} />}</Field>
  )
  return (
    <form className="gate-box" onSubmit={submit} noValidate>
      <h1>Change password</h1>
      {error && <p className="note bad" role="alert">{error}</p>}
      <input type="text" autoComplete="username" value={phone} readOnly hidden />
      {box('old', 'Present password')}
      {box('new', 'New password', '8 letters or more, not only numbers.')}
      {box('same', 'New password again')}
      <Btn type="submit" kind="primary" busy={busy}>Save new password</Btn>
      <div className="otp-more"><Btn kind="quiet" onClick={() => onClose(false)}>Cancel</Btn><Btn kind="quiet" onClick={() => setShow(!show)}>{show ? 'Hide passwords' : 'Show passwords'}</Btn></div>
    </form>
  )
}
