import Checkbox from '@mui/material/Checkbox'
import IconButton from '@mui/material/IconButton'
import InputAdornment from '@mui/material/InputAdornment'
import Menu from '@mui/material/Menu'
import OutlinedInput from '@mui/material/OutlinedInput'
import TableSortLabel from '@mui/material/TableSortLabel'
import { ChevronLeft, ChevronRight, Columns3, Download, Printer, Search, SlidersHorizontal } from 'lucide-react'
import { useDeferredValue, useEffect, useMemo, useState, type ReactNode } from 'react'
import { say } from '../api/store'
import { today } from '../domain/actions'
import { distinct, noFilters, pickRows, type Filters, type Sort, type Value } from '../domain/table'
import { downloadExcel } from './excel'
import { Btn, plural, Select, showDate, showNum, Text } from './kit'

export interface Col<T> {
  label: string
  /** Plain value, used to search, sort, filter, add up and for Excel. A column without it is only shown. */
  val?: (row: T) => Value
  /** What is shown, when it is more than the plain value. */
  cell?: (row: T) => ReactNode
  num?: boolean
  /** Added up in the last row. */
  sum?: boolean
  /** Gets its own filter box. */
  filter?: boolean
  /** Gets a from and a to date box. */
  date?: boolean
}

interface Props<T> {
  rows: T[]
  cols: Col<T>[]
  id: (row: T, index: number) => string
  empty: string
  /** Shows search, print and Excel on a short list too. */
  tools?: boolean
  /** Name of the list, for Excel. */
  name: string
  action?: (row: T) => ReactNode
  /** Makes the first column a link that opens the record. */
  onOpen?: (row: T) => void
  /** Wide lists stay a table on a phone and scroll sideways. Other lists become cards. */
  wide?: boolean
  /** Filters set by the link that opened the page. */
  start?: Filters
  /** Added up only when all lines have one unit. */
  unit?: (row: T) => string
  bad?: (col: Col<T>, row: T) => boolean
}

/** A list this short is seen in one look and needs no tools. */
const FEW = 3
const PAGE_SIZES = [25, 50, 100, 200]
/** More lines than this would freeze the browser while printing. */
const PRINT_MAX = 2000
const text = (v: Value | undefined, date?: boolean) => v === null || v === undefined || v === '' ? '' : date || (typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v)) ? showDate(String(v)) : typeof v === 'number' ? showNum(v) : v

/** The table of every data page: search, sort, filter, pages, columns, Excel and print. */
export function DataTable<T>({ rows, cols, id, empty, name, action, onOpen, wide, start, unit, bad, tools }: Props<T>) {
  const [filters, setFilters] = useState<Filters>(start ?? noFilters)
  const [sort, setSort] = useState<Sort>()
  const [hidden, setHidden] = useState<string[]>([])
  const [size, setSize] = useState(50)
  const [page, setPage] = useState(0)
  const [panel, setPanel] = useState(false)
  const [menu, setMenu] = useState<Element | null>(null)
  const [printing, setPrinting] = useState(false)
  const late = useDeferredValue(filters)

  const found = useMemo(() => pickRows(rows, cols, late, sort), [rows, cols, late, sort])
  const options = useMemo(() => new Map(cols.filter(c => c.filter && c.val).map(c => [c.label, distinct(rows, c.val!)])), [rows, cols])
  const shown = cols.filter(c => !hidden.includes(c.label))
  const pages = Math.max(1, Math.ceil(found.length / size)), at = Math.min(page, pages - 1)
  const visible = printing ? found : found.slice(at * size, (at + 1) * size)
  const oneUnit = useMemo(() => !unit || new Set(found.map(unit)).size <= 1, [found, unit])
  const totals = useMemo(() => new Map(cols.filter(c => c.sum && c.val).map(c => [c.label, found.reduce((n, r) => n + Number(c.val!(r) ?? 0), 0)])), [found, cols])
  const withTotal = oneUnit && found.length > 1 && shown.some(c => c.sum)
  const date = cols.find(c => c.date)
  const on = Object.values(filters.is).filter(Boolean).length + Number(!!filters.from) + Number(!!filters.to)
  const change = (patch: Partial<Filters>) => { setFilters({ ...filters, ...patch }); setPage(0) }
  const boxes = cols.filter(c => options.get(c.label)?.length || filters.is[c.label])

  useEffect(() => {
    if (!printing) return
    // Wide tables need a sideways page.
    const style = document.createElement('style')
    style.textContent = '@page { size: A4 landscape; margin: 10mm }'
    document.head.append(style)
    const t = setTimeout(() => { window.print(); setPrinting(false) }, 100)
    return () => { clearTimeout(t); style.remove() }
  }, [printing])

  const excel = () => {
    const out = shown.filter(c => c.val)
    downloadExcel(`${name} ${today()}`, out.map(c => ({ key: c.label, label: c.label })), found.map(r => Object.fromEntries(out.map(c => [c.label, c.val!(r)]))))
      .then(() => say('Excel file downloaded'), () => say('Excel file could not be made. Try again.', true))
  }
  const print = () => found.length > PRINT_MAX ? say(`${showNum(found.length)} lines are too many to print. Use filters to get below ${showNum(PRINT_MAX)}, or download Excel.`, true) : setPrinting(true)

  if (!rows.length) return <p className="empty">{empty}</p>
  return (
    <div className="data">
      {(tools || rows.length > FEW || on > 0 || filters.find) && <div className="toolbar">
        <OutlinedInput size="small" className="find" value={filters.find} onChange={e => change({ find: e.target.value })} placeholder="Search in this list" slotProps={{ input: { 'aria-label': `Search in ${name}` } }}
          startAdornment={<InputAdornment position="start"><Search size={18} /></InputAdornment>} />
        {(boxes.length > 0 || date) && <Btn icon={<SlidersHorizontal size={18} />} pressed={panel} onClick={() => setPanel(!panel)}>Filter{on > 0 && ` (${on})`}</Btn>}
        <span className="count">{plural(found.length, 'line')}{found.length !== rows.length && ` of ${showNum(rows.length)}`}</span>
        <span className="on-computer">
          <Btn icon={<Columns3 size={18} />} onClick={e => setMenu(e.currentTarget)}>Columns</Btn>
          <Btn icon={<Printer size={18} />} disabled={!found.length} onClick={print}>Print</Btn>
        </span>
        <Btn icon={<Download size={18} />} disabled={!found.length} onClick={excel}>Excel</Btn>
      </div>}
      <Menu anchorEl={menu} open={!!menu} onClose={() => setMenu(null)} slotProps={{ list: { className: 'columns-menu', 'aria-label': 'Columns' } }}>
        {cols.map(c => <li key={c.label} role="none"><label className="check"><Checkbox size="small" checked={!hidden.includes(c.label)} disabled={shown.length === 1 && !hidden.includes(c.label)} onChange={e => setHidden(e.target.checked ? hidden.filter(h => h !== c.label) : [...hidden, c.label])} />{c.label}</label></li>)}
      </Menu>
      {panel && <div className="filter-panel">
        <div className="grid">
          {boxes.map(c => <Select key={c.label} label={c.label} blank="All" value={filters.is[c.label] ?? ''} onChange={v => change({ is: { ...filters.is, [c.label]: v } })}
            options={[...new Set([...(options.get(c.label) ?? []), filters.is[c.label] ?? ''])].filter(Boolean).map(v => ({ id: v, name: v }))} />)}
          {date && <><Text type="date" label={`${date.label} from`} value={filters.from} onChange={from => change({ from })} /><Text type="date" label={`${date.label} to`} value={filters.to} onChange={to => change({ to })} /></>}
          <Select label="Sort by" blank="As entered" value={sort?.label ?? ''} onChange={label => setSort(label ? { label, down: !!sort?.down } : undefined)} options={cols.filter(c => c.val).map(c => ({ id: c.label, name: c.label }))} />
          {sort && <Select label="Order" blank="Small to big, A to Z" value={sort.down ? 'down' : ''} onChange={v => setSort({ ...sort, down: v === 'down' })} options={[{ id: 'down', name: 'Big to small, Z to A' }]} />}
        </div>
        {on > 0 && <Btn kind="quiet" onClick={() => change({ is: {}, from: '', to: '' })}>Clear filters</Btn>}
      </div>}
      {!found.length ? <p className="empty">No line matches your search or filter.</p> : (
        <div className={wide ? 'table-wrap wide' : 'table-wrap'} {...(wide && { tabIndex: 0, role: 'region', 'aria-label': name })}>
          <table>
            <thead><tr>{shown.map(c => <th key={c.label} scope="col" className={c.num ? 'num' : ''} aria-sort={sort?.label === c.label ? (sort.down ? 'descending' : 'ascending') : undefined}>
              {c.val ? <TableSortLabel active={sort?.label === c.label} direction={sort?.label === c.label && sort.down ? 'desc' : 'asc'} onClick={() => setSort({ label: c.label, down: sort?.label === c.label ? !sort.down : !!c.num })}>{c.label}</TableSortLabel> : c.label}
            </th>)}{action && <th><span className="sr">Action</span></th>}</tr></thead>
            <tbody>{visible.map((r, i) => <tr key={id(r, i)}>
              {shown.map((c, k) => {
                const inside = c.cell ? c.cell(r) : text(c.val?.(r), c.date)
                return <td key={c.label} data-label={c.label} className={`${c.num ? 'num' : ''}${bad?.(c, r) ? ' bad-text' : ''}`}><div>{k === 0 && onOpen ? <button className="open-record" onClick={() => onOpen(r)}>{inside}</button> : inside}</div></td>
              })}
              {action && <td className="row-action"><div className="actions">{action(r)}</div></td>}
            </tr>)}</tbody>
            {withTotal && <tfoot><tr>{shown.map((c, i) => <td key={c.label} data-label={i ? c.label : ''} className={`${c.num ? 'num' : ''}${!c.sum && i > 0 ? ' blank' : ''}`}>{c.sum ? showNum(totals.get(c.label)!) : i === 0 ? 'Total' : ''}</td>)}{action && <td className="blank" />}</tr></tfoot>}
          </table>
        </div>
      )}
      {found.length > PAGE_SIZES[0] && <div className="pager">
        <label>Lines on a page <select value={size} onChange={e => { setSize(Number(e.target.value)); setPage(0) }}>{PAGE_SIZES.map(n => <option key={n}>{n}</option>)}</select></label>
        <span>{showNum(at * size + 1)} to {showNum(Math.min((at + 1) * size, found.length))} of {showNum(found.length)}</span>
        <IconButton aria-label="Previous page" disabled={at === 0} onClick={() => setPage(at - 1)}><ChevronLeft size={20} /></IconButton>
        <IconButton aria-label="Next page" disabled={at >= pages - 1} onClick={() => setPage(at + 1)}><ChevronRight size={20} /></IconButton>
      </div>}
    </div>
  )
}

/** A small table inside a form or a record, without tools. */
export function Table<T>({ rows, cols, id, empty }: { rows: T[]; cols: Col<T>[]; id: (row: T) => string; empty: string }) {
  if (!rows.length) return <p className="empty">{empty}</p>
  return (
    <div className="table-wrap"><table>
      <thead><tr>{cols.map(c => <th key={c.label} scope="col" className={c.num ? 'num' : ''}>{c.label}</th>)}</tr></thead>
      <tbody>{rows.map(r => <tr key={id(r)}>{cols.map(c => <td key={c.label} data-label={c.label} className={c.num ? 'num' : ''}><div>{c.cell ? c.cell(r) : text(c.val?.(r), c.date)}</div></td>)}</tr>)}</tbody>
    </table></div>
  )
}
