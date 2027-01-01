import type { Files } from '../domain/files'
import { skuName } from '../domain/logic'
import { codeOf, label } from '../domain/masters'
import { FORMATS } from '../domain/formats'
import type { State } from '../domain/types'
import { GUIDE, PLACES, shown } from '../navigation/modules'

export interface Hit { group: string; text: string; more: string; to: string }
const EACH = 6

/** One search over pages, records, masters and the opened ERP files. */
export const search = (s: State, files: Files, text: string): Hit[] => {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length || text.trim().length < 2) return []
  const hits: Hit[] = []
  const add = <T,>(group: string, rows: T[], line: (r: T) => string, more: (r: T) => string, to: (r: T) => string) => {
    let n = 0
    for (const r of rows) {
      const all = `${line(r)} ${more(r)}`.toLowerCase()
      if (!words.every(w => all.includes(w)) || !shown(to(r))) continue
      hits.push({ group, text: line(r), more: more(r), to: to(r) })
      if (++n === EACH) break
    }
  }
  const seen = new Set<string>()
  add('Pages', [...PLACES, GUIDE].filter(p => !seen.has(p.page.path) && seen.add(p.page.path)), p => p.page.name, p => `${p.main.name} / ${p.sub.name}`, p => p.page.path)
  add('LOTs', s.lots, l => l.id, l => `${codeOf(s, l)} ${skuName(s, l)}`, l => `/lots?open=${l.id}`)
  add('Fabric challans', s.challans, c => c.id, c => c.lines.map(l => skuName(s, l)).join(', '), c => `/challan?open=${c.id}`)
  add('Cut plans', s.plans, p => p.id, p => p.lines.map(l => skuName(s, l)).join(', '), p => `/cut-plan?open=${p.id}`)
  add('Orders', s.orders.filter(o => o.type !== 'raw'), o => o.id, o => label(s, 'vendor', o.vendor), o => `${{ job: '/job-work', stitch: '/stitching', fg: '/fg-purchase' }[o.type as 'job']}?open=${o.id}`)
  add('Gate entries', s.inwards, i => i.id, i => `${label(s, 'vendor', i.vendor)}, ${i.order}`, i => `/gate?open=${i.id}`)
  add('Rolls', s.rolls, r => r.id, r => label(s, 'item', r.item), r => (s.masters.item.find(i => i.id === r.item)?.kind === 'Fabric' ? `/fabric-received?open=${r.id}` : `/reports/stock?find=${r.id}`))
  add('Vendors', s.masters.vendor, v => v.name, v => `${v.id}, ${v.type}`, v => `/masters/vendor?open=${v.id}`)
  add('Articles', s.masters.itemCode, c => c.id, c => skuName(s, { article: c.article, colour: c.colour, cup: c.cup }), c => `/reports/all-godown?find=${c.id}`)
  for (const f of FORMATS) {
    const rows = files[f.kind]?.rows
    if (!rows || !shown(`/reports/${f.report}`)) continue
    const n = rows.reduce((k, r) => { const all = `${r.no ?? ''} ${r.code ?? ''} ${r.name ?? ''} ${r.colour ?? ''} ${r.vendor ?? ''}`.toLowerCase(); return k + Number(words.every(w => all.includes(w))) }, 0)
    if (n) hits.push({ group: 'Your ERP files', text: f.name, more: `${n.toLocaleString('en-IN')} ${n === 1 ? 'line' : 'lines'}`, to: `/reports/${f.report}?find=${encodeURIComponent(text.trim())}` })
  }
  return hits
}
