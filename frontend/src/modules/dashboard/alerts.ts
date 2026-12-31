import { plural } from '../../components/kit'
import { today } from '../../domain/actions'
import { days, toReceive, total } from '../../domain/logic'
import { REPORTS } from '../../domain/reports'
import type { State } from '../../domain/types'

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
