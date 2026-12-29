import { Activity, useState } from 'react'
import { Link, Route, Routes, useLocation, type Location } from 'react-router-dom'
import { Page } from '../components/kit'
import { Shell } from '../layout/Shell'
import { setDirty, useWorkspace } from '../layout/workspace'
import { MasterPage } from '../modules/masters/masters'
import { ReportPage } from '../modules/reports/reports'
import { VendorApp } from '../modules/vendor/vendor'
import { PLACES } from '../navigation/modules'
import { screenOf } from './pages'

const paths = [...new Set(PLACES.map(p => p.page.path))].filter(p => !p.startsWith('/masters/') && !p.startsWith('/reports/'))
const NotFound = () => <Page title="Page not found"><p className="empty"><Link to="/">Go to the dashboard</Link></p></Page>

const Screen = ({ location }: { location: Partial<Location> & { pathname: string } }) => (
  <Routes location={location}>
    {paths.map(p => { const S = screenOf(p) ?? NotFound; return <Route key={p} path={p} element={<S />} /> })}
    <Route path="/masters/:key" element={<MasterPage />} />
    <Route path="/reports/:id" element={<ReportPage />} />
    <Route path="*" element={<NotFound />} />
  </Routes>
)

/** Every open page stays in memory, so typed work is still there after looking at another page. */
const OpenPages = () => {
  const location = useLocation()
  const { open } = useWorkspace()
  const known = open.some(o => o.path === location.pathname)
  // Pages from the last visit are only made when they are looked at.
  const [made, setMade] = useState<string[]>([])
  if (known && !made.includes(location.pathname)) setMade([...made, location.pathname])
  const gone = made.filter(p => !open.some(o => o.path === p))
  if (gone.length) setMade(made.filter(p => !gone.includes(p)))
  const mark = (path: string) => (e: React.FormEvent) => { if ((e.target as Element).closest('form[data-keep]')) setDirty(path, true) }
  return <>
    {open.filter(o => made.includes(o.path)).map(o => {
      const active = o.path === location.pathname
      return (
        <Activity key={o.path} mode={active ? 'visible' : 'hidden'}>
          <div onInput={mark(o.path)}><Screen location={active ? location : { pathname: o.path, search: o.search, hash: '', state: null, key: o.path }} /></div>
        </Activity>
      )
    })}
    {!known && <Screen location={location} />}
  </>
}

export const App = () => {
  const { pathname } = useLocation()
  return pathname === '/vendor' ? <VendorApp /> : <Shell><OpenPages /></Shell>
}
