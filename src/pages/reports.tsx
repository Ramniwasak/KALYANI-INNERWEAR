import { useEffect, useMemo, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { today } from '../domain/actions'
import { FORMATS, type FileKind } from '../domain/formats'
import { allGodown, cutInlineRows, GODOWN_KINDS, PROPOSED, type GodownResult, type Rules } from '../domain/godown'
import { report, REPORTS, withDays, type Cell, type Column, type Report, type ReportRow } from '../domain/reports'
import { softwareSources } from '../domain/sources'
import { fileSources, setRules, useFiles, useRules } from '../files'
import { say, useData } from '../store'
import { downloadExcel } from '../ui/excel'
import { Page, plural, Select, Shape, showDate, showNum, Table, Text } from '../ui/kit'

export const ReportList = () => {
  const { files } = useFiles()
  return (
    <Page title="Reports" about="Triangle is a report. Circle is a report joined from other reports." action={<Link to="/files">Open your ERP files</Link>}>
      {[...new Set(REPORTS.map(r => r.group))].map(g => (
        <section key={g}><h2>{g}</h2><ul className="report-list">
          {REPORTS.filter(r => r.group === g).map(r => <li key={r.id}><Link to={`/reports/${r.id}`}><Shape kind={r.shape} /><b>{r.name}</b><span>{r.about}{r.file && files[r.file] && <em> Your file is open.</em>}</span></Link></li>)}
        </ul></section>
      ))}
    </Page>
  )
}

export const ReportPage = () => {
  const { id = '' } = useParams()
  const { ready } = useFiles()
  const r = report(id)
  if (!r) return <Page title="Report not found"><p className="empty"><Link to="/reports">See all reports</Link></p></Page>
  return ready ? <ReportView key={id} r={r} /> : null
}

const CUT_KINDS: FileKind[] = ['fabric-issue', 'cut-plan', 'lot-making']
const kindsOf = (r: Report): FileKind[] => r.file ? [r.file] : r.id === 'all-godown' ? ['shortage', ...GODOWN_KINDS] : r.id === 'cut-inline' ? CUT_KINDS : []

/** Lines of a report, from the ERP files or from the entries made in this software. */
const useReportRows = (r: Report, fromFiles: boolean): { all: ReportRow[]; godown?: GodownResult } => {
  const s = useData()
  const { files } = useFiles()
  const rules = useRules()
  return useMemo(() => {
    if (r.id === 'all-godown' || r.id === 'cut-inline') {
      const src = fromFiles ? fileSources(files) : softwareSources(s)
      if (r.id === 'cut-inline') return { all: withDays(cutInlineRows(src, rules)) }
      const godown = allGodown(src, rules)
      return { all: godown.rows, godown }
    }
    return { all: fromFiles && r.file ? withDays(files[r.file]!.rows) : r.rows(s) }
  }, [r, s, files, rules, fromFiles])
}

const show = (c: Column, v: Cell | undefined) => v === null || v === undefined || v === '' ? '' : c.date || /^\d{4}-\d\d-\d\d$/.test(String(v)) ? showDate(String(v)) : typeof v === 'number' ? showNum(v) : v

const PAGE = 100
/** More lines than this would freeze the browser while printing. */
const PRINT_MAX = 2000

const ReportView = ({ r }: { r: Report }) => {
  const [params, setParams] = useSearchParams()
  const { files } = useFiles()
  const [hidden, setHidden] = useState<string[]>([])
  const [sort, setSort] = useState<{ key: string; down: boolean }>()
  const [limit, setLimit] = useState(PAGE)
  const kinds = kindsOf(r)
  const opened = kinds.filter(k => files[k])
  const fromFiles = opened.length > 0 && params.get('data') !== 'software'
  const { all, godown } = useReportRows(r, fromFiles)
  const set = (key: string, value: string) => setParams(p => { if (value) p.set(key, value); else p.delete(key); return p }, { replace: true })
  const get = (key: string) => params.get(key) ?? ''
  const dateCol = r.columns.find(c => c.date)
  const filters = useMemo(() => r.columns.filter(c => c.filter), [r])
  const options = useMemo(() => new Map(filters.map(c => [c.key, [...new Set(all.map(row => String(row[c.key] ?? '')))].filter(Boolean).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))])), [all, filters])
  const rows = useMemo(() => {
    const text = (params.get('find') ?? '').toLowerCase(), from = params.get('from'), to = params.get('to')
    const words = r.columns.filter(c => !c.num)
    const chosen = filters.filter(c => params.get(c.key))
    const out = all.filter(row =>
      chosen.every(c => String(row[c.key] ?? '') === params.get(c.key))
      && (!text || words.some(c => String(row[c.key] ?? '').toLowerCase().includes(text)))
      && (!dateCol || ((!from || String(row[dateCol.key]) >= from) && (!to || String(row[dateCol.key]) <= to))))
    if (sort) out.sort((a, b) => {
      const x = a[sort.key] ?? '', y = b[sort.key] ?? ''
      return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'en', { numeric: true })) * (sort.down ? -1 : 1)
    })
    return out
  }, [all, params, sort, r, dateCol, filters])
  const cols = r.columns.filter(c => !hidden.includes(c.key))
  // Metres and pieces must not be added together.
  const oneUnit = useMemo(() => new Set(rows.map(x => x.unit)).size <= 1, [rows])
  const totals = useMemo(() => new Map(r.columns.filter(c => c.sum).map(c => [c.key, rows.reduce((a, row) => a + Number(row[c.key] ?? 0), 0)])), [rows, r])
  const sums = rows.length > 0 && oneUnit && cols.some(c => c.sum)
  useEffect(() => {
    // Wide tables need a sideways page.
    const style = document.createElement('style')
    style.textContent = '@page { size: A4 landscape; margin: 10mm }'
    document.head.append(style)
    return () => style.remove()
  }, [])
  const activeKeys = [...params.keys()].filter(k => k !== 'data')
  const active = activeKeys.length > 0
  const clear = () => setParams(p => { activeKeys.forEach(k => p.delete(k)); return p }, { replace: true })
  const print = () => {
    if (rows.length > PRINT_MAX) return say(`${showNum(rows.length)} lines are too many to print. Use filters to get below ${showNum(PRINT_MAX)}, or download Excel.`, true)
    setLimit(Infinity)
    setTimeout(() => window.print(), 100)
  }
  return (
    <div className="report">
      <Page title={r.name} about={r.about} action={<>
        <button onClick={print}>Print or PDF</button>
        <button className="primary" disabled={!rows.length || !cols.length} onClick={() => downloadExcel(`${r.name} ${today()}`, cols, rows).then(() => say('Excel file downloaded'), () => say('Excel file could not be made. Try again.', true))}>Download Excel</button>
      </>}>
        {kinds.length > 0 && <DataFrom opened={opened} missing={kinds.filter(k => !files[k])} fromFiles={fromFiles} onChange={v => { set('data', v ? '' : 'software'); setLimit(PAGE) }} />}
        {(r.id === 'all-godown' || r.id === 'cut-inline') && <RulePanel godown={godown} fromFiles={fromFiles} />}
        <details className="filters" open={window.innerWidth > 800}>
          <summary>Select what you need{active && ` (${plural(activeKeys.length, 'filter')} on)`}</summary>
          <div className="grid">
            <Text label="Search" value={get('find')} onChange={v => set('find', v)} />
            {filters.map(c => <Select key={c.key} label={c.label} blank="All" value={get(c.key)} onChange={v => set(c.key, v)}
              options={[...new Set([...options.get(c.key)!, get(c.key)])].filter(Boolean).map(v => ({ id: v, name: v }))} />)}
            {dateCol && <><Text type="date" label={`${dateCol.label} from`} value={get('from')} onChange={v => set('from', v)} /><Text type="date" label={`${dateCol.label} to`} value={get('to')} onChange={v => set('to', v)} /></>}
          </div>
          <fieldset className="columns"><legend>Columns</legend>{r.columns.map(c => <label key={c.key} className="check"><input type="checkbox" checked={!hidden.includes(c.key)} onChange={e => setHidden(e.target.checked ? hidden.filter(k => k !== c.key) : [...hidden, c.key])} /> {c.label}</label>)}</fieldset>
          {active && <button className="quiet" onClick={clear}>Clear all filters</button>}
        </details>
        <p className="count">{plural(rows.length, 'line')}{rows.length !== all.length && ` of ${showNum(all.length)}`}</p>
        {!rows.length ? <p className="empty">{all.length ? 'No line matches your filters.' : 'Nothing is pending here.'}</p> : (
          <div className="table-wrap plain" tabIndex={0} role="region" aria-label={`${r.name} table`}>
            <table>
              <thead><tr>{cols.map(c => <th key={c.key} className={c.num ? 'num' : ''} aria-sort={sort?.key === c.key ? (sort.down ? 'descending' : 'ascending') : undefined}>
                <button onClick={() => setSort({ key: c.key, down: sort?.key === c.key ? !sort.down : !!c.num })}>{c.label}{sort?.key === c.key && (sort.down ? ' ↓' : ' ↑')}</button></th>)}</tr></thead>
              {sums && <tfoot><tr>{cols.map((c, i) => <td key={c.key} className={c.num ? 'num' : ''}>{c.sum ? showNum(totals.get(c.key)!) : i === 0 ? 'Total' : ''}</td>)}</tr></tfoot>}
              <tbody>{rows.slice(0, limit).map((row, i) => <tr key={i}>{cols.map(c => <td key={c.key} className={`${c.num ? 'num' : ''} ${/Short$/.test(c.key) && Number(row[c.key]) > 0 ? 'bad-text' : ''}`}>{show(c, row[c.key])}</td>)}</tr>)}</tbody>
            </table>
          </div>
        )}
        {rows.length > limit && <button className="more" onClick={() => setLimit(limit + PAGE)}>Show more lines</button>}
      </Page>
    </div>
  )
}

const nameOf = (k: FileKind) => FORMATS.find(f => f.kind === k)!.name

const DataFrom = ({ opened, missing, fromFiles, onChange }: { opened: FileKind[]; missing: FileKind[]; fromFiles: boolean; onChange: (files: boolean) => void }) => {
  const { files } = useFiles()
  if (!opened.length) return <p className="data-from">This is sample data. <Link to="/files">Open your ERP files</Link> to see your real figures here.</p>
  return (
    <div className="data-from">
      <div className="tabs" role="group" aria-label="Figures from">
        <button aria-pressed={fromFiles} onClick={() => onChange(true)}>Your ERP {opened.length === 1 ? 'file' : 'files'}</button>
        <button aria-pressed={!fromFiles} onClick={() => onChange(false)}>Entries in this software</button>
      </div>
      {fromFiles && <p>{opened.length === 1 ? files[opened[0]]!.fileName : plural(opened.length, 'file')}, opened {showDate(files[opened[0]]!.loadedAt.slice(0, 10))}.
        {missing.length > 0 && <span className="bad-text"> Not opened: {missing.map(nameOf).join(', ')}.</span>} <Link to="/files">Change files</Link></p>}
    </div>
  )
}

const PROPOSED_NAMES = FORMATS.find(f => f.kind === 'shortage')!.columns.filter(c => (PROPOSED as readonly string[]).includes(c.key)).map(c => c.label)

const RulePanel = ({ godown, fromFiles }: { godown?: GodownResult; fromFiles: boolean }) => {
  const rules = useRules()
  const box = (key: keyof Rules, name: string, about: string) => (
    <label className="rule"><input type="checkbox" checked={rules[key]} onChange={e => setRules({ [key]: e.target.checked })} /><span><b>{name}</b><small>{about}</small></span></label>
  )
  return (
    <section className="panel rules" aria-label="Rules">
      <h2>Rules used</h2>
      {box('countLining', 'Count ASTER fabric as pieces', 'Off: only MAIN fabric in the cut plan gives pieces, because ASTER is taken as lining for the same pieces.')}
      {godown && <>
        {box('countEntered', 'Count bags with EntryNo in Inline', 'On: a bag stays in Inline until it leaves the vendor inline report, even if the gate entry is made.')}
        {box('onlyReportBrands', 'Leave out brands that are not in the shortage report', godown.leftOut.length ? `Left out now: ${godown.leftOut.map(b => `${b.brand} ${showNum(b.pcs)} pcs`).join(', ')}.` : 'Nothing is left out now.')}
        {box('proposed', 'Show the proposed calculation', `Fills ${PROPOSED_NAMES.join(', ')}. Each stage takes from the stage before it, and what is still short becomes Cut_Now. This is a proposal, not a final rule.`)}
      </>}
      {godown && fromFiles && godown.match.length > 0 && <>
        <h3>Check with your shortage report</h3>
        <Table rows={godown.match} id={m => m.column} empty="" cols={[
          { label: 'Column', cell: m => m.column }, { label: 'In your report', num: true, cell: m => showNum(m.file) }, { label: 'From your files', num: true, cell: m => showNum(m.worked) },
          { label: 'Difference', num: true, cell: m => showNum(m.worked - m.file) }, { label: 'Same lines', num: true, cell: m => `${showNum(m.same)} of ${showNum(m.lines)} (${m.lines ? Math.floor((m.same / m.lines) * 100) : 100}%)` },
        ]} />
        <p className="hint">Files downloaded at different times will not match fully.{godown.extraCodes > 0 && ` ${plural(godown.extraCodes, 'item code')} in your files ${godown.extraCodes === 1 ? 'is' : 'are'} not in the shortage report.`}</p>
      </>}
    </section>
  )
}
