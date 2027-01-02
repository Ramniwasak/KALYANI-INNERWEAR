import Autocomplete from '@mui/material/Autocomplete'
import Badge from '@mui/material/Badge'
import Drawer from '@mui/material/Drawer'
import IconButton from '@mui/material/IconButton'
import InputAdornment from '@mui/material/InputAdornment'
import Menu from '@mui/material/Menu'
import MenuItem from '@mui/material/MenuItem'
import OutlinedInput from '@mui/material/OutlinedInput'
import Tooltip from '@mui/material/Tooltip'
import useMediaQuery from '@mui/material/useMediaQuery'
import { Bell, BookOpen, ChevronDown, Clock, House, Layers, ListTodo, LogOut, Menu as MenuIcon, PanelLeftClose, PanelLeftOpen, ScanBarcode, Search, Smartphone, Star, Users, X } from 'lucide-react'
import { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useFiles } from '../api/files'
import { resetSample, useData, useMasters } from '../api/store'
import { ANDROID_APP, WIDE } from '../app/tokens'
import { Btn, PopUp, ReadLine, ToastBox } from '../components/kit'
import { usePerson } from '../login/Gate'
import logo from '../login/logo.png'
import { ChatButton, ChatPanel, Line } from '../modules/chat/ChatPanel'
import { alertsOf } from '../modules/dashboard/alerts'
import { choose, placeOf, PLACES, shown, START, TASKS, type Place } from '../navigation/modules'
import { search, type Hit } from './search'
import { ModuleTree, Sidebar } from './Sidebar'
import { closePage, mayLeave, setSideMenu, useQuestion, useWorkspace, visit } from './workspace'

/** The browser offers this when the software can be installed as an app. */
interface InstallEvent extends Event { prompt: () => Promise<unknown> }
let install: InstallEvent | null = null
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); install = e as InstallEvent })

/** The browser of an Android phone. The app itself has another name (android/). */
const ANDROID = /Mozilla.*Android/.test(navigator.userAgent)

const GlobalSearch = ({ onDone, auto }: { onDone?: () => void; auto?: boolean }) => {
  const s = useData()
  const { files } = useFiles()
  const go = useNavigate()
  const [text, setText] = useState('')
  const late = useDeferredValue(text)
  const ready = useMasters()
  const hits = useMemo(() => search(s, files, late).filter(h => ready || h.group === 'Pages'), [s, files, late, ready])
  return (
    <Autocomplete<Hit, false, false, true> className="global-search" freeSolo clearOnBlur={false} options={hits} filterOptions={x => x} groupBy={h => h.group} getOptionLabel={h => (typeof h === 'string' ? h : h.text)} getOptionKey={h => (typeof h === 'string' ? h : h.group + h.to)}
      inputValue={text} value={null} autoHighlight onInputChange={(_, v, why) => { if (why !== 'reset') setText(v) }}
      onChange={(_, h) => { if (h && typeof h !== 'string') { setText(''); go(h.to); onDone?.() } }}
      renderOption={({ key, ...props }, h) => <li key={key} {...props}><span className="hit"><b>{h.text}</b><small>{h.more}</small></span></li>}
      renderInput={p => <OutlinedInput {...p.slotProps.input} inputProps={{ ...p.slotProps.htmlInput, 'aria-label': 'Search everything' }} fullWidth size="small" autoFocus={auto} placeholder={shown('/lots') ? 'Search LOT, article, vendor or page' : 'Search vendor or page'} startAdornment={<InputAdornment position="start"><Search size={18} /></InputAdornment>} />} />
  )
}

const LinkMenu = ({ label, icon, paths, empty }: { label: string; icon: ReactNode; paths: string[]; empty: string }) => {
  const [at, setAt] = useState<Element | null>(null)
  return <>
    <Tooltip title={label}><IconButton aria-label={label} aria-haspopup="menu" onClick={e => setAt(e.currentTarget)}>{icon}</IconButton></Tooltip>
    <Menu anchorEl={at} open={!!at} onClose={() => setAt(null)}>
      {paths.length ? paths.map(p => { const x = placeOf(p); return x && <MenuItem key={p} component={Link} to={p} onClick={() => setAt(null)}>{x.page.name}<small className="menu-where">{x.main.name}</small></MenuItem> }) : <MenuItem disabled>{empty}</MenuItem>}
    </Menu>
  </>
}

const Profile = () => {
  const [at, setAt] = useState<Element | null>(null)
  const [reset, setReset] = useState(false)
  const person = usePerson()
  const close = () => setAt(null)
  return <>
    <button className="profile" aria-label={`Profile of ${person.user}`} aria-haspopup="menu" aria-expanded={!!at} onClick={e => setAt(e.currentTarget)}>
      <i aria-hidden="true">{person.user.slice(0, 1).toUpperCase()}</i><span className="desk-only">Profile</span><ChevronDown size={16} className="desk-only" />
    </button>
    <Menu anchorEl={at} open={!!at} onClose={close} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }} slotProps={{ paper: { sx: { minWidth: 220 } } }}>
      <li className="profile-name" role="presentation"><b>{person.user}</b><small>{person.admin ? 'Main admin' : 'User'}</small></li>
      <MenuItem component={Link} to="/guide" onClick={close}><BookOpen size={18} />Guide</MenuItem>
      {shown('/users') && <MenuItem component={Link} to="/users" onClick={close}><Users size={18} />Manage users</MenuItem>}
      {ANDROID && <MenuItem component="a" href={ANDROID_APP} onClick={close}><Smartphone size={18} />Get the Android app</MenuItem>}
      {install && <MenuItem onClick={() => { install!.prompt(); install = null; close() }}>Install as an app</MenuItem>}
      {shown('/stitching') && <MenuItem component={Link} to="/vendor" onClick={close}>Vendor login</MenuItem>}
      {shown('/') && <MenuItem onClick={() => { close(); setReset(true) }}>Reset sample data</MenuItem>}
      <MenuItem onClick={() => { close(); person.logout() }}><LogOut size={18} />Logout</MenuItem>
    </Menu>
    {reset && <PopUp title="Reset sample data?" onClose={() => setReset(false)}>
      <p>Everything you entered in this browser will be removed, and the first sample data comes back. Your ERP files and the masters stay.</p>
      <div className="form-end"><Btn onClick={() => setReset(false)}>Keep my entries</Btn><Btn kind="danger" onClick={() => { resetSample(); setReset(false) }}>Reset</Btn></div>
    </PopUp>}
  </>
}

const Crumbs = ({ at }: { at: Place }) => {
  const first = (match: (p: Place) => boolean) => { const p = PLACES.find(match)!; return { to: p.page.path, onClick: () => choose(p) } }
  return <nav className="crumbs desk-only" aria-label="Breadcrumb"><ol>
    {at.main.name !== at.page.name && <li><Link {...first(p => p.main === at.main)}>{at.main.name}</Link></li>}
    {at.sub.name !== at.page.name && at.main.subs.length > 1 && <li><Link {...first(p => p.sub === at.sub)}>{at.sub.name}</Link></li>}
    <li aria-current="page">{at.page.name}</li>
  </ol></nav>
}

export const Shell = ({ children }: { children: ReactNode }) => {
  const s = useData()
  usePerson() // the menu follows the rights of the person, so it is drawn again when those change
  const { pathname, search: query } = useLocation()
  const go = useNavigate()
  const w = useWorkspace()
  const question = useQuestion()
  const room = useMediaQuery(WIDE, { noSsr: true })
  const [sheet, setSheet] = useState<'menu' | 'open'>()
  const [finding, setFinding] = useState(false)
  const main = useRef<HTMLElement>(null)
  const scroll = useRef(new Map<string, number>())
  const now = placeOf(pathname)
  const alerts = useMemo(() => (shown('/notifications') ? alertsOf(s) : []), [s])
  const waiting = useMemo(() => TASKS.reduce((n, t) => n + t.page.count!(s), 0), [s])

  useLayoutEffect(() => { if (now && now !== START) visit(pathname, query) }, [now, pathname, query])
  // Each open page keeps its own scroll position.
  useLayoutEffect(() => {
    const places = scroll.current
    window.scrollTo(0, places.get(pathname) ?? 0)
    const keep = () => places.set(pathname, window.scrollY)
    window.addEventListener('scroll', keep, { passive: true })
    return () => window.removeEventListener('scroll', keep)
  }, [pathname])
  useEffect(() => { setSheet(undefined); setFinding(false) }, [pathname])
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setFinding(true) } }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])

  const close = async (path: string) => { if (await mayLeave(path)) { const next = closePage(path); if (next) go(next) } }

  return (
    <div className="office">
      <ReadLine />
      <button className="skip" onClick={() => main.current?.focus()}>Go to the page</button>
      <Sidebar now={now} wide={room && w.sideMenu} />
      <div className="work">
        <header className="topbar">
          {room && <Tooltip title={w.sideMenu ? 'Make the menu small' : 'Show the menu'}><IconButton aria-label="Menu at the left" aria-expanded={w.sideMenu} onClick={() => setSideMenu(!w.sideMenu)}>{w.sideMenu ? <PanelLeftClose size={20} /> : <PanelLeftOpen size={20} />}</IconButton></Tooltip>}
          <Link to={START.page.path} className="phone-only bar-logo" aria-label="Kalyani Production, first page"><img src={logo} width="442" height="198" alt="" /></Link>
          {now && <Crumbs at={now} />}
          <div className="top-icons">
            <Tooltip title="Search a page or vendor (Ctrl + K)"><IconButton aria-label="Search" onClick={() => setFinding(true)}><Search size={20} /></IconButton></Tooltip>
            <span className="desk-only"><LinkMenu label="Favourites" icon={<Star size={20} />} paths={w.favourites} empty="Press the star on a page to keep it here" /></span>
            <span className="desk-only"><LinkMenu label="Recent pages" icon={<Clock size={20} />} paths={w.recent} empty="No page opened yet" /></span>
            {shown('/notifications') && <Tooltip title="Notifications"><IconButton component={Link} to="/notifications" aria-label={`Notifications, ${alerts.length}`}><Badge badgeContent={alerts.length} color="error"><Bell size={20} /></Badge></IconButton></Tooltip>}
            {shown('/po') ? <ChatButton /> : <Line />}
            <Profile />
          </div>
        </header>
        {w.open.length > 0 && <div className="open-pages desk-only" role="group" aria-label="Open pages">{w.open.map(o => {
          const p = placeOf(o.path)!, dirty = w.dirty.includes(o.path)
          return <span key={o.path} className={o.path === pathname ? 'open-page on' : 'open-page'}><Link to={o.path + o.search} aria-current={o.path === pathname ? 'page' : undefined}>{p.page.name}{dirty && <em title="Not saved"> not saved</em>}</Link><button aria-label={`Close ${p.page.name}`} onClick={() => close(o.path)}><X size={14} /></button></span>
        })}</div>}
        <main ref={main} tabIndex={-1}>{children}</main>
      </div>
      <nav className="bottom-bar phone-only" aria-label="Bottom bar">
        <Link to={START.page.path} aria-current={now === START ? 'page' : undefined}><House size={20} />Home</Link>
        {shown('/pending') && <Link to="/pending" aria-current={pathname === '/pending' ? 'page' : undefined}><Badge badgeContent={waiting} color="primary" max={99}><ListTodo size={20} /></Badge>Pending</Link>}
        {SCAN_PAGES.every(shown) && <ScanMenu />}
        <button aria-expanded={sheet === 'open'} onClick={() => setSheet('open')}><Layers size={20} />Open</button>
        <button aria-expanded={sheet === 'menu'} onClick={() => setSheet('menu')}><MenuIcon size={20} />Menu</button>
      </nav>
      <Drawer anchor="bottom" open={!!sheet} onClose={() => setSheet(undefined)} slotProps={{ paper: { className: `sheet ${sheet === 'menu' ? 'tall' : ''}` } }}>
        <header className="popup-head"><h2>{sheet === 'open' ? 'Open pages' : 'Menu'}</h2><IconButton aria-label="Close" onClick={() => setSheet(undefined)}><X size={20} /></IconButton></header>
        {sheet === 'menu' && <ModuleTree now={now} onDone={() => setSheet(undefined)} />}
        {sheet === 'open' && <ul className="sheet-open">{w.open.map(o => <li key={o.path}><Link to={o.path + o.search} onClick={() => setSheet(undefined)} aria-current={o.path === pathname ? 'page' : undefined}>{placeOf(o.path)!.page.name}{w.dirty.includes(o.path) && <em> not saved</em>}</Link><IconButton aria-label={`Close ${placeOf(o.path)!.page.name}`} onClick={() => close(o.path)}><X size={18} /></IconButton></li>)}</ul>}
      </Drawer>
      {finding && <PopUp title="Search" onClose={() => setFinding(false)}><GlobalSearch auto onDone={() => setFinding(false)} /></PopUp>}
      {question && <PopUp title={question.title} onClose={() => question.answer(false)}><p>{question.text}</p><div className="form-end"><Btn onClick={() => question.answer(false)}>{question.no}</Btn><Btn kind="danger" onClick={() => question.answer(true)}>{question.yes}</Btn></div></PopUp>}
      {shown('/po') && <ChatPanel />}
      <ToastBox />
    </div>
  )
}

const SCAN_PAGES = ['/scan-cutting', '/cutted-1', '/cutted-2', '/scan-out']
const ScanMenu = () => {
  const [at, setAt] = useState<Element | null>(null)
  const { pathname } = useLocation()
  return <>
    <button aria-haspopup="menu" aria-current={SCAN_PAGES.includes(pathname) ? 'page' : undefined} onClick={e => setAt(e.currentTarget)}><ScanBarcode size={21} />Scan</button>
    <Menu anchorEl={at} open={!!at} onClose={() => setAt(null)} anchorOrigin={{ vertical: 'top', horizontal: 'center' }} transformOrigin={{ vertical: 'bottom', horizontal: 'center' }}>
      {[['/scan-cutting', 'Roll to cutting'], ['/cutted-1', 'LOT into Cutted 1'], ['/cutted-2', 'LOT into Cutted 2'], ['/scan-out', 'Goods out to main godown']].map(([to, name]) => <MenuItem key={to} component={Link} to={to} onClick={() => setAt(null)}>{name}</MenuItem>)}
    </Menu>
  </>
}
