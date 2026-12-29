import { useMemo } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { fileSources, setRules, useFiles, useRules } from '../../api/files'
import { useData } from '../../api/store'
import { DataTable, Table, type Col } from '../../components/DataTable'
import { Btn, Check, Page, plural, showDate, showNum } from '../../components/kit'
import { FORMATS, type FileKind } from '../../domain/formats'
import { allGodown, cutInlineRows, GODOWN_KINDS, PROPOSED, type GodownResult, type Rules } from '../../domain/godown'
import { report, withDays, type Report, type ReportRow } from '../../domain/reports'
import { softwareSources } from '../../domain/sources'
import { noFilters } from '../../domain/table'

/** `id` is given when a report is shown on a page of its own, such as Stock transfer. */
export const ReportPage = ({ id: fixed }: { id?: string }) => {
  const { id = fixed } = useParams()
  const { ready } = useFiles()
  const r = report(id ?? '')
  if (!r) return <Page title="Report not found"><p className="empty">Choose a report from the Reports tab.</p></Page>
  return ready ? <ReportView key={r.id} r={r} /> : null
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

const SHORT = /Short$/

const ReportView = ({ r }: { r: Report }) => {
  const [params, setParams] = useSearchParams()
  const { files } = useFiles()
  const kinds = kindsOf(r)
  const opened = kinds.filter(k => files[k])
  const fromFiles = opened.length > 0 && params.get('data') !== 'software'
  const { all, godown } = useReportRows(r, fromFiles)
  const cols = useMemo(() => r.columns.map((c): Col<ReportRow> => ({ label: c.label, val: row => row[c.key] ?? null, num: c.num, sum: c.sum, filter: c.filter, date: c.date })), [r])
  // A link can open the report with filters, such as ?step=MR pending or ?find=NK-00001.
  const start = useMemo(() => ({ ...noFilters, find: params.get('find') ?? '', is: Object.fromEntries(r.columns.filter(c => c.filter && params.get(c.key)).map(c => [c.label, params.get(c.key)!])) }), [params, r])
  const short = useMemo(() => new Set(r.columns.filter(c => SHORT.test(c.key)).map(c => c.label)), [r])
  return (
    <Page about={r.about}>
      {kinds.length > 0 && <DataFrom opened={opened} missing={kinds.filter(k => !files[k])} fromFiles={fromFiles} onChange={v => setParams(p => { if (v) p.delete('data'); else p.set('data', 'software'); return p }, { replace: true })} />}
      {(r.id === 'all-godown' || r.id === 'cut-inline') && <RulePanel godown={godown} fromFiles={fromFiles} />}
      <DataTable key={params.toString()} wide name={r.name} rows={all} cols={cols} id={(_, i) => String(i)} empty="Nothing is pending here." start={start} unit={unitOf} bad={(c, row) => short.has(c.label) && Number(c.val!(row)) > 0} />
    </Page>
  )
}
/** Metres and pieces must not be added together. */
const unitOf = (row: ReportRow) => String(row.unit ?? '')

const nameOf = (k: FileKind) => FORMATS.find(f => f.kind === k)!.name

export const DataFrom = ({ opened, missing, fromFiles, onChange }: { opened: FileKind[]; missing: FileKind[]; fromFiles: boolean; onChange: (files: boolean) => void }) => {
  const { files } = useFiles()
  if (!opened.length) return <p className="data-from">This is sample data. <Link to="/files">Open your ERP files</Link> to see your real figures here.</p>
  return (
    <div className="data-from">
      <div className="tabs" role="group" aria-label="Figures from">
        <Btn pressed={fromFiles} onClick={() => onChange(true)}>Your ERP {opened.length === 1 ? 'file' : 'files'}</Btn>
        <Btn pressed={!fromFiles} onClick={() => onChange(false)}>Entries in this software</Btn>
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
    <div className="rule"><Check checked={rules[key]} onChange={on => setRules({ [key]: on })}><span><b>{name}</b><small>{about}</small></span></Check></div>
  )
  return (
    <details className="panel rules">
      <summary>Rules used{godown && fromFiles && godown.match.length > 0 && ", and check with your shortage report"}</summary>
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
    </details>
  )
}
