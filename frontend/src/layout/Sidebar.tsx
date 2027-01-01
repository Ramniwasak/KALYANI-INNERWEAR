import Menu from '@mui/material/Menu'
import MenuItem from '@mui/material/MenuItem'
import Tooltip from '@mui/material/Tooltip'
import { ChartColumn, ChevronDown, Database, Factory, Folder, Gauge, Layers, ShieldCheck, ShoppingCart, Store, Truck, Users, Warehouse, type LucideIcon } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useData } from '../api/store'
import logo from '../login/logo.png'
import { choose, HOME, linesOf, MODULES, type MainTab, type PageDef, type Place, type SubTab } from '../navigation/modules'
import { toggleClosed, useWorkspace } from './workspace'

/** The icon of each main tab. A new tab gets a folder until it has a line here. */
const ICONS: Record<string, LucideIcon> = {
  Dashboard: Gauge, Masters: Database, Purchase: ShoppingCart, Store, Fabric: Layers, Production: Factory, Quality: ShieldCheck, Inventory: Warehouse, Dispatch: Truck, Reports: ChartColumn, 'Manage users': Users,
}
const isNow = (page: PageDef, now?: Place) => page === now?.page || (!!page.tabs && page.tabs === now?.page.tabs)
const Count = ({ n }: { n: number | undefined }) => (n ? <b className="badge">{n}</b> : null)
/** A tab with one page is that page: a name for its only group would say the same again. */
const only = (main: MainTab) => (main.subs.length === 1 && linesOf(main.subs[0]).length === 1 ? main.subs[0] : undefined)

const PageLink = ({ main, sub, page, now, onDone, name }: { main: MainTab; sub: SubTab; page: PageDef; now?: Place; onDone?: () => void; name?: React.ReactNode }) => {
  const s = useData()
  return <Link to={page.path} aria-current={isNow(page, now) ? 'page' : undefined} onClick={() => { choose({ main, sub, page }); onDone?.() }}>{name ?? <span>{page.tabs ?? page.name}</span>}<Count n={page.count?.(s)} /></Link>
}

/** All tabs with their groups and pages. On a computer at the left, on a phone in a sheet. */
export const ModuleTree = ({ now, onDone }: { now?: Place; onDone?: () => void }) => {
  const { closed } = useWorkspace()
  return <nav className="tree" aria-label="Main menu">{MODULES.map(main => {
    const Icon = ICONS[main.name] ?? Folder, one = only(main), open = !closed.includes(main.name)
    const name = <><Icon size={18} /><span>{main.name}</span></>
    if (one) return <div key={main.name} className="tree-main"><PageLink main={main} sub={one} page={one.pages[0]} now={now} onDone={onDone} name={name} /></div>
    return (
      <div key={main.name} className="tree-main">
        <button aria-expanded={open} className={main === now?.main ? 'here' : ''} onClick={() => toggleClosed(main.name)}>{name}<ChevronDown size={16} className="turn" /></button>
        <div className={open ? 'fold open' : 'fold'} inert={!open}><div>{main.subs.map(sub => <div key={sub.name} role="group" aria-label={sub.name} className="tree-sub">
          {main.subs.length > 1 && <p>{sub.name}</p>}
          {linesOf(sub).map(page => <PageLink key={page.path} main={main} sub={sub} page={page} now={now} onDone={onDone} />)}
        </div>)}</div></div>
      </div>
    )
  })}</nav>
}

/** Only the icons. A press shows the pages of that tab beside it. */
const Rail = ({ now }: { now?: Place }) => {
  const [at, setAt] = useState<{ el: Element; main: MainTab }>()
  return <nav className="rail" aria-label="Main menu">
    {MODULES.map(main => {
      const Icon = ICONS[main.name] ?? Folder, one = only(main), here = main === now?.main
      return <Tooltip key={main.name} title={main.name} placement="right">{one
        ? <Link to={one.pages[0].path} aria-label={main.name} aria-current={here ? 'page' : undefined}><Icon size={20} /></Link>
        : <button aria-label={main.name} aria-haspopup="menu" className={here ? 'here' : ''} onClick={e => setAt({ el: e.currentTarget, main })}><Icon size={20} /></button>}</Tooltip>
    })}
    <Menu anchorEl={at?.el} open={!!at} onClose={() => setAt(undefined)} anchorOrigin={{ vertical: 'top', horizontal: 'right' }} slotProps={{ list: { 'aria-label': at?.main.name, dense: true }, paper: { sx: { ml: 1, minWidth: 220 } } }}>
      {at?.main.subs.flatMap(sub => [
        <li key={`/${sub.name}`} className="menu-group" role="presentation">{at.main.subs.length > 1 ? `${at.main.name}: ${sub.name}` : at.main.name}</li>,
        ...linesOf(sub).map(page => <MenuItem key={page.path} component={Link} to={page.path} selected={isNow(page, now)} onClick={() => { choose({ main: at.main, sub, page }); setAt(undefined) }}>{page.tabs ?? page.name}</MenuItem>),
      ])}
    </Menu>
  </nav>
}

export const Sidebar = ({ now, wide }: { now?: Place; wide: boolean }) => (
  <aside className={wide ? 'sidebar desk-only' : 'sidebar narrow desk-only'}>
    <Link to={HOME} className="side-logo" aria-label="Kalyani Production, first page"><img src={logo} width="442" height="198" alt="" />{wide && <span>Production</span>}</Link>
    {wide ? <ModuleTree now={now} /> : <Rail now={now} />}
  </aside>
)
