import { useMemo } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { fileSources, useFiles, useRules } from '../../api/files'
import { useData } from '../../api/store'
import { Btn, Page, plural, showDate, showNum } from '../../components/kit'
import { today } from '../../domain/actions'
import { GODOWN_KINDS, allGodown } from '../../domain/godown'
import { days, toReceive, total } from '../../domain/logic'
import { REPORTS } from '../../domain/reports'
import { softwareSources } from '../../domain/sources'
import type { State } from '../../domain/types'
import { useWorkspace } from '../../layout/workspace'
import { choose, placeOf, TASKS } from '../../navigation/modules'

export interface Alert { to: string; text: string; more: string }
export const alertsOf = (s: State): Alert[] => {
  const sent = s.orders.filter(o => o.status === 'sent')
  const late = (type: string) => sent.filter(o => o.type === type && o.due < today() && o.lines.some((_, i) => total(toReceive(s, o, i)) > 0)).length
  const old = s.inwards.filter(i => ['mr', 'qc', 'approval', 'stock'].includes(i.stage) && days(i.since, today()) >= 3).length
  const blank = REPORTS.find(r => r.id === 'msl-check')!.rows(s).length
  const page = { raw: '/po', job: '/job-work', stitch: '/stitching', fg: '/fg-purchase' }
  return [
    ...sent.filter(o => o.vendorStatus === 'rejected').map(o => ({ to: `${page[o.type]}?open=${o.id}`, text: `Vendor rejected ${o.id}`, more: 'Give it to another vendor' })),
    late('raw') && { to: '/reports/po-pending', text: `${plural(late('raw'), 'P.O.', 'P.O.s')} late`, more: 'Due date is over' },
    late('job') && { to: '/reports/job-pending', text: `${plural(late('job'), 'job work order')} late`, more: 'Due date is over' },
    late('stitch') && { to: '/stitching', text: `${plural(late('stitch'), 'stitching order')} late`, more: 'Due date is over' },
    old && { to: '/reports/step-pending', text: `${plural(old, 'gate entry', 'gate entries')} waiting 3 days or more`, more: 'At MR, QC, approval or stock in' },
    blank && { to: '/reports/msl-check', text: `${plural(blank, 'size')} without MSL`, more: 'Fill in the MSL master' },
  ].filter(x => !!x)
}

const Tasks = ({ all }: { all?: boolean }) => {
  const s = useData()
  const list = TASKS.map(t => ({ t, n: t.page.count!(s) })).filter(x => all || x.n > 0)
  if (!list.length) return <p className="empty">Nothing is waiting.</p>
  return <ul className="task-list">{list.map(({ t, n }) => <li key={t.page.path}><Link to={t.page.path} onClick={() => choose(t)}><span>{t.page.name}<small>{t.main.name}</small></span><b className={n ? 'badge' : 'badge none'}>{showNum(n)}</b></Link></li>)}</ul>
}

const STAGES = [
  ['cutInline', 'Cutting inline', 'Fabric, cut plan, LOT', '/reports/cut-inline'], ['cutted', 'Cutted 1 + 2', 'In the store', '/reports/cutted-1'], ['inline', 'Vendor inline', 'At stitching vendors', '/reports/stitching-pending'],
  ['unpack', 'Unpack', 'Back from vendors', '/wip-stock'], ['wip', 'WIP packing', 'In packing', '/wip-stock'], ['main', 'Main stock', 'From FG software', '/main-stock'], ['dispatch', 'Dispatch stock', 'From FG software', '/dispatch-stock'],
] as const
const QUICK = [['/po?open=new', 'New PO'], ['/challan?new=1', 'Fabric challan'], ['/cut-plan', 'Cut plan'], ['/lots', 'Make LOT'], ['/cutted-1', 'Receive LOT'], ['/files', 'Open ERP files']] as const

export const Overview = () => {
  const s = useData()
  const { files, ready } = useFiles()
  const rules = useRules()
  const { favourites, recent } = useWorkspace()
  const go = useNavigate()
  const real = GODOWN_KINDS.some(k => files[k]) || !!files.shortage
  const rows = useMemo(() => (ready ? allGodown(real ? fileSources(files) : softwareSources(s), rules).rows : []), [ready, real, files, s, rules])
  const sum = (key: string) => rows.reduce((n, r) => n + Number(r[key] ?? 0), 0)
  // With only some files open, a stage without its file must not look empty.
  const missing = (key: string) => real && !files.shortage && !{ cutInline: files['fabric-issue'] || files['cut-plan'] || files['lot-making'], cutted: files['cutted-1'] || files['cutted-2'], inline: files['vendor-inline'] }[key]
  const short = useMemo(() => rows.filter(r => Number(r.dispatchShort) > 0).sort((a, b) => Number(b.dispatchShort) - Number(a.dispatchShort)), [rows])
  const alerts = alertsOf(s)
  const links = [...favourites, ...recent.filter(p => !favourites.includes(p))].slice(0, 8)
  return (
    <Page title="Overview" about={real ? <>Stock figures are from your ERP files. Pending tasks are from entries in this software.</> : <>{showDate(today())}. Sample data. <Link to="/files">Open your ERP files</Link> to see your real stock here.</>}>
      <ul className="stage-cards">{STAGES.map(([key, name, about, to]) => <li key={key}><Link to={to}><span>{name}</span>{missing(key) ? <><b>-</b><small>File not opened</small></> : <><b>{showNum(sum(key))}</b><small>{about}, pcs</small></>}</Link></li>)}</ul>
      <div className="dash">
        <section className="panel"><h2>Pending tasks</h2><Tasks /></section>
        <section className="panel"><h2>Shortage against MSL</h2>
          {short.length ? <ul className="short-list">{short.slice(0, 8).map((r, i) => <li key={i}><Link to={`/reports/all-godown?find=${encodeURIComponent(String(r.code))}`}><span><b>{String(r.name)}</b><small>{[r.code, r.colour, r.cup && `cup ${r.cup}`, `size ${r.size}`].filter(Boolean).join(', ')}</small></span><em>{showNum(Number(r.dispatchShort))}</em></Link></li>)}</ul> : <p className="empty">Nothing is short.</p>}
          {short.length > 8 && <p><Link to="/reports/all-godown">See all {showNum(short.length)} lines</Link></p>}
        </section>
        <section className="panel"><h2>Quick actions</h2><div className="quick">{QUICK.map(([to, name]) => <Btn key={to} onClick={() => go(to)}>{name}</Btn>)}</div>
          <h2>Favourites and recent</h2>
          {links.length ? <ul className="link-list">{links.map(p => <li key={p}><Link to={p}>{favourites.includes(p) && '★ '}{placeOf(p)?.page.name}</Link></li>)}</ul> : <p className="hint">Press the star on a page to keep it here.</p>}
        </section>
        <section className="panel"><h2>Notifications</h2><AlertList alerts={alerts} /></section>
      </div>
    </Page>
  )
}

const AlertList = ({ alerts }: { alerts: Alert[] }) => alerts.length
  ? <ul className="alerts">{alerts.map(a => <li key={a.text}><Link to={a.to}><b>{a.text}</b><span>{a.more}</span></Link></li>)}</ul>
  : <p className="empty">Nothing is late.</p>

export const Pending = () => <Page about="The number is the work waiting at each step, in the order of the work."><section className="panel"><Tasks all /></section></Page>
export const Notifications = () => <Page about="Late orders, vendor rejections, old gate entries and blank MSL."><section className="panel"><AlertList alerts={alertsOf(useData())} /></section></Page>
