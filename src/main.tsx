import { StrictMode, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { HashRouter, Link, NavLink, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import '@fontsource-variable/libre-franklin'
import './styles.css'
import { SECTIONS } from './nav'
import { CutPlans, Cutted1, Cutted2, FabricChallan, MakeLots, ManualIssue, MaterialOrder, ScanCutting } from './pages/cutting'
import { FilesPage } from './pages/files'
import { Home } from './pages/home'
import { MasterList, MasterPage } from './pages/masters'
import { FgPurchase, JobWork, PurchaseOrders, Stitching } from './pages/orders'
import { Branding, ScanOut, Unpack, Wip } from './pages/packing'
import { Approval, GateEntry, MR, QC, Rejected, StockIn } from './pages/receiving'
import { ReportList, ReportPage } from './pages/reports'
import { VendorApp } from './pages/vendor'
import { resetSample, useData } from './store'
import { Modal, Page, ToastBox } from './ui/kit'

const Office = () => {
  const s = useData()
  const { pathname } = useLocation()
  const [menu, setMenu] = useState(false)
  const [reset, setReset] = useState(false)
  const main = useRef<HTMLElement>(null)
  useEffect(() => { setMenu(false); window.scrollTo(0, 0) }, [pathname])
  useEffect(() => {
    if (!menu) return
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenu(false) }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [menu])
  return (
    <div className={menu ? 'office menu-open' : 'office'}>
      <button className="skip" onClick={() => main.current?.focus()}>Go to the page</button>
      <header className="topbar"><button aria-expanded={menu} aria-controls="menu" onClick={() => setMenu(!menu)}>{menu ? 'Close' : 'Menu'}</button><Link to="/">Kalyani Production</Link></header>
      {menu && <div className="shade" onClick={() => setMenu(false)} />}
      <nav id="menu" aria-label="Main">
        <Link to="/" className="brand">Kalyani<span>Production</span></Link>
        <NavLink to="/" end>Today's work</NavLink>
        <NavLink to="/masters">Masters</NavLink>
        <NavLink to="/reports">Reports</NavLink>
        <NavLink to="/files">Your ERP files</NavLink>
        {SECTIONS.map(sec => (
          <div key={sec.name} className={`nav-group c-${sec.colour}`}>
            <p>{sec.name}</p>
            {sec.steps.map(st => { const n = st.count?.(s); return <NavLink key={st.path} to={st.path}>{st.name}{!!n && <b>{n}</b>}</NavLink> })}
          </div>
        ))}
        <div className="nav-end">
          <Link to="/vendor">Vendor login</Link>
          <button onClick={() => setReset(true)}>Reset sample data</button>
          <p>Sample data, saved only in this browser.</p>
        </div>
      </nav>
      <main ref={main} tabIndex={-1}><Outlet /></main>
      {reset && <Modal title="Reset sample data?" onClose={() => setReset(false)}>
        <p>Everything you entered in this browser will be removed, and the first sample data comes back.</p>
        <div className="form-end"><button onClick={() => setReset(false)}>Keep my entries</button><button className="danger" onClick={() => { resetSample(); setReset(false) }}>Reset</button></div>
      </Modal>}
      <ToastBox />
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <HashRouter>
      <Routes>
        <Route path="/vendor" element={<VendorApp />} />
        <Route element={<Office />}>
          <Route index element={<Home />} />
          <Route path="masters" element={<MasterList />} />
          <Route path="masters/:key" element={<MasterPage />} />
          <Route path="files" element={<FilesPage />} />
          <Route path="reports" element={<ReportList />} />
          <Route path="reports/:id" element={<ReportPage />} />
          <Route path="po" element={<PurchaseOrders />} />
          <Route path="fg-purchase" element={<FgPurchase />} />
          <Route path="gate" element={<GateEntry />} />
          <Route path="mr" element={<MR />} />
          <Route path="qc" element={<QC />} />
          <Route path="approval" element={<Approval />} />
          <Route path="rejected" element={<Rejected />} />
          <Route path="stock-in" element={<StockIn />} />
          <Route path="job-work" element={<JobWork />} />
          <Route path="challan" element={<FabricChallan />} />
          <Route path="scan-cutting" element={<ScanCutting />} />
          <Route path="cut-plan" element={<CutPlans />} />
          <Route path="lots" element={<MakeLots />} />
          <Route path="cutted-1" element={<Cutted1 />} />
          <Route path="cutted-2" element={<Cutted2 />} />
          <Route path="material-order" element={<MaterialOrder />} />
          <Route path="manual-issue" element={<ManualIssue />} />
          <Route path="stitching" element={<Stitching />} />
          <Route path="unpack" element={<Unpack />} />
          <Route path="branding" element={<Branding />} />
          <Route path="wip" element={<Wip />} />
          <Route path="scan-out" element={<ScanOut />} />
          <Route path="*" element={<Page title="Page not found"><p className="empty"><Link to="/">Go to today's work</Link></p></Page>} />
        </Route>
      </Routes>
    </HashRouter>
  </StrictMode>,
)
