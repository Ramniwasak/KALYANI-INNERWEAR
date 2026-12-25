import { Link } from 'react-router-dom'
import { today } from '../domain/actions'
import { days, toReceive, total } from '../domain/logic'
import { REPORTS } from '../domain/reports'
import { SECTIONS } from '../nav'
import { useData } from '../store'
import { Page, plural, ReportLink, showDate } from '../ui/kit'

export const Home = () => {
  const s = useData()
  const sent = s.orders.filter(o => o.status === 'sent')
  const late = (type: string) => sent.filter(o => o.type === type && o.due < today() && o.lines.some((_, i) => total(toReceive(s, o, i)) > 0)).length
  const rejected = sent.filter(o => o.vendorStatus === 'rejected')
  const old = s.inwards.filter(i => ['mr', 'qc', 'approval', 'stock'].includes(i.stage) && days(i.since, today()) >= 3).length
  const blank = REPORTS.find(r => r.id === 'msl-check')!.rows(s).length
  const page = { raw: '/po', job: '/job-work', stitch: '/stitching', fg: '/fg-purchase' }
  const alerts = [
    ...rejected.map(o => ({ to: page[o.type], text: `Vendor rejected ${o.id}`, more: 'Give it to another vendor' })),
    late('raw') && { to: '/reports/po-pending', text: `${plural(late('raw'), 'P.O.', 'P.O.s')} late`, more: 'Due date is over' },
    late('job') && { to: '/reports/job-pending', text: `${plural(late('job'), 'job work order')} late`, more: 'Due date is over' },
    late('stitch') && { to: '/reports/stitching-pending', text: `${plural(late('stitch'), 'stitching order')} late`, more: 'Due date is over' },
    old && { to: '/reports/step-pending', text: `${plural(old, 'gate entry', 'gate entries')} waiting 3 days or more`, more: 'At MR, QC, approval or stock in' },
    blank && { to: '/reports/msl-check', text: `${plural(blank, 'size')} without MSL`, more: 'Fill in the MSL master' },
  ].filter(x => !!x)
  return (
    <Page title="Today's work" about={`${showDate(today())}. The number is the work waiting at each step.`}>
      <div className="home">
        <ol className="flow">
          {SECTIONS.map(sec => (
            <li key={sec.name} className={`c-${sec.colour}`}>
              <h2>{sec.name}</h2>
              <div className="flow-steps">
                {sec.steps.map(st => {
                  const n = st.count?.(s)
                  return <Link key={st.path} to={st.path} className={n ? 'has' : ''}><span>{st.name}</span>{n !== undefined && <b aria-label={`${n} waiting`}>{n}</b>}</Link>
                })}
              </div>
            </li>
          ))}
        </ol>
        <aside>
          <h2>Look at these first</h2>
          {alerts.length ? <ul className="alerts">{alerts.map(a => <li key={a.text}><Link to={a.to}><b>{a.text}</b><span>{a.more}</span></Link></li>)}</ul> : <p className="empty">Nothing is late.</p>}
          <h2>Joined reports</h2>
          <div className="report-links"><ReportLink id="all-godown" /><ReportLink id="cut-inline" /></div>
        </aside>
      </div>
    </Page>
  )
}
