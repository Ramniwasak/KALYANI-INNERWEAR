import Autocomplete from '@mui/material/Autocomplete'
import Badge from '@mui/material/Badge'
import Drawer from '@mui/material/Drawer'
import IconButton from '@mui/material/IconButton'
import InputAdornment from '@mui/material/InputAdornment'
import Menu from '@mui/material/Menu'
import MenuItem from '@mui/material/MenuItem'
import OutlinedInput from '@mui/material/OutlinedInput'
import Tab from '@mui/material/Tab'
import Tabs from '@mui/material/Tabs'
import Tooltip from '@mui/material/Tooltip'
import { Bell, ChevronDown, Clock, House, LayoutGrid, Layers, ListTodo, PanelLeftClose, PanelLeftOpen, ScanBarcode, Search, Star, User, X } from 'lucide-react'
import { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useFiles } from '../api/files'
import { resetSample, useData } from '../api/store'
import { Btn, PopUp, ToastBox } from '../components/kit'
import { usePerson } from '../login/Gate'
import { alertsOf } from '../modules/dashboard/alerts'
import { choose, HOME, linesOf, MODULES, placeOf, shown, TASKS, type MainTab, type PageDef, type Place, type SubTab } from '../navigation/modules'
import { search, type Hit } from './search'
import { closePage, mayLeave, setSideMenu, useQuestion, useWorkspace, visit } from './workspace'

/** The browser offers this when the software can be installed as an app. */
interface InstallEvent extends Event { prompt: () => Promise<unknown> }
let install: InstallEvent | null = null
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); install = e as InstallEvent })

const first = (main: MainTab, sub: SubTab = main.subs[0]): Place => ({ main, sub, page: sub.pages[0] })

const GlobalSearch = ({ onDone, auto }: { onDone?: () => void; auto?: boolean }) => {
  const s = useData()
  const { files } = useFiles()
  const go = useNavigate()
  const [text, setText] = useState('')
  const late = useDeferredValue(text)
  const hits = useMemo(() => search(s, files, late), [s, files, late])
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
    <Tooltip title={label}><IconButton color="inherit" aria-label={label} aria-haspopup="menu" onClick={e => setAt(e.currentTarget)}>{icon}</IconButton></Tooltip>
    <Menu anchorEl={at} open={!!at} onClose={() => setAt(null)}>
      {paths.length ? paths.map(p => { const x = placeOf(p); return x && <MenuItem key={p} component={Link} to={p} onClick={() => setAt(null)}>{x.page.name}<small className="menu-where">{x.main.name}</small></MenuItem> }) : <MenuItem disabled>{empty}</MenuItem>}
    </Menu>
  </>
}

const UserMenu = () => {
  const [at, setAt] = useState<Element | null>(null)
  const [reset, setReset] = useState(false)
  const person = usePerson()
  const close = () => setAt(null)
  return <>
    <Tooltip title="User and settings"><IconButton color="inherit" aria-label="User and settings" aria-haspopup="menu" onClick={e => setAt(e.currentTarget)}><User size={21} /></IconButton></Tooltip>
    <Menu anchorEl={at} open={!!at} onClose={close}>
      <MenuItem disabled>{person.user}{person.admin && ' (main admin)'}</MenuItem>
      {shown('/users') && <MenuItem component={Link} to="/users" onClick={close}>Manage users</MenuItem>}
      {install && <MenuItem onClick={() => { install!.prompt(); install = null; close() }}>Install as an app</MenuItem>}
      {shown('/stitching') && <MenuItem component={Link} to="/vendor" onClick={close}>Vendor login</MenuItem>}
      {shown('/') && <MenuItem onClick={() => { close(); setReset(true) }}>Reset sample data</MenuItem>}
      <MenuItem onClick={() => { close(); person.logout() }}>Logout</MenuItem>
    </Menu>
    {reset && <PopUp title="Reset sample data?" onClose={() => setReset(false)}>
      <p>Everything you entered in this browser will be removed, and the first sample data comes back. Your ERP files and the masters stay.</p>
      <div className="form-end"><Btn onClick={() => setReset(false)}>Keep my entries</Btn><Btn kind="danger" onClick={() => { resetSample(); setReset(false) }}>Reset</Btn></div>
    </PopUp>}
  </>
}

const isNow = (page: PageDef, now?: Place) => page === now?.page || (!!page.tabs && page.tabs === now?.page.tabs)

const Count = ({ n }: { n: number | undefined }) => (n ? <b className="badge">{n}</b> : null)

/** All modules, for the phone. */
const AllModules = ({ onDone, now }: { onDone: () => void; now?: Place }) => {
  const s = useData()
  return <nav className="all-modules" aria-label="All modules">{MODULES.map(main => (
    <details key={main.name} open={main === now?.main}><summary>{main.name}<ChevronDown size={18} /></summary>
      {main.subs.map(sub => <div key={sub.name}>{(sub.pages.length > 1 || sub.name !== sub.pages[0].name) && <p>{sub.name}</p>}
        {linesOf(sub).map(page => <Link key={page.path} to={page.path} aria-current={isNow(page, now) ? 'page' : undefined} onClick={() => { choose({ main, sub, page }); onDone() }}>{page.tabs ?? page.name}<Count n={page.count?.(s)} /></Link>)}</div>)}
    </details>
  ))}</nav>
}

export const Shell = ({ children }: { children: ReactNode }) => {
  const s = useData()
  usePerson() // the tabs follow the rights of the person, so they are drawn again when those change
  const { pathname, search: query } = useLocation()
  const go = useNavigate()
  const w = useWorkspace()
  const question = useQuestion()
  const [sheet, setSheet] = useState<'menu' | 'open' | 'search'>()
  const main = useRef<HTMLElement>(null)
  const scroll = useRef(new Map<string, number>())
  const now = placeOf(pathname)
  const alerts = useMemo(() => (shown('/notifications') ? alertsOf(s) : []), [s])
  const waiting = useMemo(() => TASKS.reduce((n, t) => n + t.page.count!(s), 0), [s])

  useLayoutEffect(() => { if (now) visit(pathname, query) }, [now, pathname, query])
  // Each open page keeps its own scroll position.
  useLayoutEffect(() => {
    const places = scroll.current
    window.scrollTo(0, places.get(pathname) ?? 0)
    const keep = () => places.set(pathname, window.scrollY)
    window.addEventListener('scroll', keep, { passive: true })
    return () => window.removeEventListener('scroll', keep)
  }, [pathname])
  useEffect(() => { setSheet(undefined) }, [pathname])

  const open = (p: Place) => { choose(p); go(p.page.path) }
  const close = async (path: string) => { if (await mayLeave(path)) { const next = closePage(path); if (next) go(next) } }
  const task = (p: Place) => p.page.count?.(s)
  const side = !!now && now.sub.pages.length > 1

  return (
    <div className="office">
      <button className="skip" onClick={() => main.current?.focus()}>Go to the page</button>
      <header className="topbar">
        <Link to={HOME} className="brand">Kalyani Production</Link>
        <div className="desk-only wide-search"><GlobalSearch /></div>
        <div className="top-icons">
          <span className="phone-only"><IconButton color="inherit" aria-label="Search" onClick={() => setSheet('search')}><Search size={21} /></IconButton></span>
          <span className="desk-only"><LinkMenu label="Favourites" icon={<Star size={21} />} paths={w.favourites} empty="Press the star on a page to keep it here" /></span>
          <span className="desk-only"><LinkMenu label="Recent pages" icon={<Clock size={21} />} paths={w.recent} empty="No page opened yet" /></span>
          {shown('/notifications') && <Tooltip title="Notifications"><IconButton color="inherit" component={Link} to="/notifications" aria-label={`Notifications, ${alerts.length}`}><Badge badgeContent={alerts.length} color="error"><Bell size={21} /></Badge></IconButton></Tooltip>}
          <UserMenu />
        </div>
      </header>
      <nav className="level-1 desk-only" aria-label="Main tabs">
        <Tabs value={now ? MODULES.indexOf(now.main) : false} variant="scrollable" scrollButtons="auto" onChange={(_, i: number) => {
          const m = MODULES[i], last = w.recent.map(placeOf).find(p => p?.main === m)
          open(last ?? first(m))
        }}>{MODULES.map(m => <Tab key={m.name} label={m.name} />)}</Tabs>
      </nav>
      {now && <nav className="level-2 desk-only" aria-label={`${now.main.name} sub-tabs`}>
        {now.main.subs.map(sub => { const n = sub.pages.reduce((k, p) => k + (p.count?.(s) ?? 0), 0); return <Link key={sub.name} to={sub.pages[0].path} aria-current={sub === now.sub ? 'true' : undefined} onClick={() => choose({ main: now.main, sub, page: sub.pages[0] })}>{sub.name}<Count n={n} /></Link> })}
      </nav>}
      {w.open.length > 0 && <div className="open-pages desk-only" role="group" aria-label="Open pages">{w.open.map(o => {
        const p = placeOf(o.path)!, dirty = w.dirty.includes(o.path)
        return <span key={o.path} className={o.path === pathname ? 'open-page on' : 'open-page'}><Link to={o.path + o.search} aria-current={o.path === pathname ? 'page' : undefined}>{p.page.name}{dirty && <em title="Not saved"> not saved</em>}</Link><button aria-label={`Close ${p.page.name}`} onClick={() => close(o.path)}><X size={15} /></button></span>
      })}</div>}
      <div className={side && w.sideMenu ? 'body with-side' : 'body'}>
        {side && (w.sideMenu ? <nav className="level-3 desk-only" aria-label={`Pages of ${now.sub.name}`}>
          {linesOf(now.sub).map(page => <Link key={page.path} to={page.path} aria-current={isNow(page, now) ? 'page' : undefined} onClick={() => choose({ ...now, page })}>{page.tabs ?? page.name}<Count n={task({ ...now, page })} /></Link>)}
          <button onClick={() => setSideMenu(false)}><PanelLeftClose size={17} />Hide this menu</button>
        </nav> : <button className="show-side desk-only" aria-label={`Show pages of ${now.sub.name}`} onClick={() => setSideMenu(true)}><PanelLeftOpen size={18} /></button>)}
        <main ref={main} tabIndex={-1}>{children}</main>
      </div>
      <nav className="bottom-bar phone-only" aria-label="Bottom bar">
        <Link to={HOME} aria-current={pathname === HOME ? 'page' : undefined}><House size={21} />Home</Link>
        {shown('/pending') && <Link to="/pending" aria-current={pathname === '/pending' ? 'page' : undefined}><Badge badgeContent={waiting} color="primary" max={99}><ListTodo size={21} /></Badge>Pending</Link>}
        {SCAN_PAGES.every(shown) && <ScanMenu />}
        <button aria-expanded={sheet === 'open'} onClick={() => setSheet('open')}><Layers size={21} />Open</button>
        <button aria-expanded={sheet === 'menu'} onClick={() => setSheet('menu')}><LayoutGrid size={21} />Menu</button>
      </nav>
      <Drawer anchor="bottom" open={!!sheet} onClose={() => setSheet(undefined)} slotProps={{ paper: { className: `sheet ${sheet === 'open' ? '' : 'tall'}` } }}>
        <header className="popup-head"><h2>{sheet === 'open' ? 'Open pages' : sheet === 'search' ? 'Search' : 'All modules'}</h2><IconButton aria-label="Close" onClick={() => setSheet(undefined)}><X size={20} /></IconButton></header>
        {sheet === 'menu' && <AllModules now={now} onDone={() => setSheet(undefined)} />}
        {sheet === 'search' && <div className="popup-body"><GlobalSearch auto onDone={() => setSheet(undefined)} /></div>}
        {sheet === 'open' && <ul className="sheet-open">{w.open.map(o => <li key={o.path}><Link to={o.path + o.search} onClick={() => setSheet(undefined)} aria-current={o.path === pathname ? 'page' : undefined}>{placeOf(o.path)!.page.name}{w.dirty.includes(o.path) && <em> not saved</em>}</Link><IconButton aria-label={`Close ${placeOf(o.path)!.page.name}`} onClick={() => close(o.path)}><X size={18} /></IconButton></li>)}</ul>}
      </Drawer>
      {question && <PopUp title={question.title} onClose={() => question.answer(false)}><p>{question.text}</p><div className="form-end"><Btn onClick={() => question.answer(false)}>{question.no}</Btn><Btn kind="danger" onClick={() => question.answer(true)}>{question.yes}</Btn></div></PopUp>}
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
