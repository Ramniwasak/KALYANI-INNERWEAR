import { useEffect, useMemo, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { today } from '../domain/actions'
import { report, REPORTS, type Cell, type Column, type Report } from '../domain/reports'
import { say, useData } from '../store'
import { downloadExcel } from '../ui/excel'
import { Page, plural, Select, Shape, showDate, showNum, Text } from '../ui/kit'

export const ReportList = () => (
  <Page title="Reports" about="Triangle is a report. Circle is a report joined from other reports.">
    {[...new Set(REPORTS.map(r => r.group))].map(g => (
      <section key={g}><h2>{g}</h2><ul className="report-list">
        {REPORTS.filter(r => r.group === g).map(r => <li key={r.id}><Link to={`/reports/${r.id}`}><Shape kind={r.shape} /><b>{r.name}</b><span>{r.about}</span></Link></li>)}
      </ul></section>
    ))}
  </Page>
)

export const ReportPage = () => {
  const { id = '' } = useParams()
  const r = report(id)
  return r ? <ReportView key={id} r={r} /> : <Page title="Report not found"><p className="empty"><Link to="/reports">See all reports</Link></p></Page>
}

const show = (c: Column, v: Cell | undefined) => v === null || v === undefined || v === '' ? '' : c.date ? showDate(String(v)) : typeof v === 'number' ? showNum(v) : v

const PAGE = 100

const ReportView = ({ r }: { r: Report }) => {
  const s = useData()
  const [params, setParams] = useSearchParams()
  const [hidden, setHidden] = useState<string[]>([])
  const [sort, setSort] = useState<{ key: string; down: boolean }>()
  const [limit, setLimit] = useState(PAGE)
  const all = useMemo(() => r.rows(s), [r, s])
  const set = (key: string, value: string) => setParams(p => { if (value) p.set(key, value); else p.delete(key); return p }, { replace: true })
  const get = (key: string) => params.get(key) ?? ''
  const dateCol = r.columns.find(c => c.date)
  const filters = r.columns.filter(c => c.filter)
  const rows = useMemo(() => {
    const text = (params.get('find') ?? '').toLowerCase(), from = params.get('from'), to = params.get('to')
    const out = all.filter(row =>
      filters.every(c => !params.get(c.key) || String(row[c.key]) === params.get(c.key))
      && (!text || r.columns.some(c => String(row[c.key] ?? '').toLowerCase().includes(text)))
      && (!dateCol || ((!from || String(row[dateCol.key]) >= from) && (!to || String(row[dateCol.key]) <= to))))
    if (sort) out.sort((a, b) => {
      const x = a[sort.key] ?? '', y = b[sort.key] ?? ''
      return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'en', { numeric: true })) * (sort.down ? -1 : 1)
    })
    return out
  }, [all, params, sort, r, dateCol, filters])
  const cols = r.columns.filter(c => !hidden.includes(c.key))
  // Metres and pieces must not be added together.
  const oneUnit = new Set(rows.map(x => x.unit)).size <= 1
  const sums = rows.length > 0 && oneUnit && cols.some(c => c.sum)
  useEffect(() => {
    // Wide tables need a sideways page.
    const style = document.createElement('style')
    style.textContent = '@page { size: A4 landscape; margin: 10mm }'
    document.head.append(style)
    return () => style.remove()
  }, [])
  const active = [...params.keys()].length > 0
  return (
    <div className="report">
      <Page title={r.name} about={r.about} action={<>
        <button onClick={() => { setLimit(Infinity); setTimeout(() => window.print(), 100) }}>Print or PDF</button>
        <button className="primary" disabled={!rows.length || !cols.length} onClick={() => downloadExcel(`${r.name} ${today()}`, cols, rows).then(() => say('Excel file downloaded'), () => say('Excel file could not be made. Try again.', true))}>Download Excel</button>
      </>}>
        <details className="filters" open={window.innerWidth > 800}>
          <summary>Select what you need{active && ` (${plural([...params.keys()].length, 'filter')} on)`}</summary>
          <div className="grid">
            <Text label="Search" value={get('find')} onChange={v => set('find', v)} />
            {filters.map(c => <Select key={c.key} label={c.label} blank="All" value={get(c.key)} onChange={v => set(c.key, v)}
              options={[...new Set([...all.map(row => String(row[c.key] ?? '')), get(c.key)])].filter(Boolean).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).map(v => ({ id: v, name: v }))} />)}
            {dateCol && <><Text type="date" label={`${dateCol.label} from`} value={get('from')} onChange={v => set('from', v)} /><Text type="date" label={`${dateCol.label} to`} value={get('to')} onChange={v => set('to', v)} /></>}
          </div>
          <fieldset className="columns"><legend>Columns</legend>{r.columns.map(c => <label key={c.key} className="check"><input type="checkbox" checked={!hidden.includes(c.key)} onChange={e => setHidden(e.target.checked ? hidden.filter(k => k !== c.key) : [...hidden, c.key])} /> {c.label}</label>)}</fieldset>
          {active && <button className="quiet" onClick={() => setParams({}, { replace: true })}>Clear all filters</button>}
        </details>
        <p className="count">{plural(rows.length, 'line')}{rows.length !== all.length && ` of ${showNum(all.length)}`}</p>
        {!rows.length ? <p className="empty">{all.length ? 'No line matches your filters.' : 'Nothing is pending here.'}</p> : (
          <div className="table-wrap plain" tabIndex={0} role="region" aria-label={`${r.name} table`}>
            <table>
              <thead><tr>{cols.map(c => <th key={c.key} className={c.num ? 'num' : ''} aria-sort={sort?.key === c.key ? (sort.down ? 'descending' : 'ascending') : undefined}>
                <button onClick={() => setSort({ key: c.key, down: sort?.key === c.key && !sort.down })}>{c.label}{sort?.key === c.key && (sort.down ? ' ↓' : ' ↑')}</button></th>)}</tr></thead>
              <tbody>{rows.slice(0, limit).map((row, i) => <tr key={i}>{cols.map(c => <td key={c.key} className={`${c.num ? 'num' : ''} ${/Short$/.test(c.key) && Number(row[c.key]) > 0 ? 'bad-text' : ''}`}>{show(c, row[c.key])}</td>)}</tr>)}</tbody>
              {sums && <tfoot><tr>{cols.map((c, i) => <td key={c.key} className={c.num ? 'num' : ''}>{c.sum ? showNum(rows.reduce((n, row) => n + Number(row[c.key] ?? 0), 0)) : i === 0 ? 'Total' : ''}</td>)}</tr></tfoot>}
            </table>
          </div>
        )}
        {rows.length > limit && <button onClick={() => setLimit(limit + PAGE)}>Show more lines</button>}
      </Page>
    </div>
  )
}
