import Checkbox from '@mui/material/Checkbox'
import IconButton from '@mui/material/IconButton'
import InputAdornment from '@mui/material/InputAdornment'
import Menu from '@mui/material/Menu'
import NativeSelect from '@mui/material/NativeSelect'
import OutlinedInput from '@mui/material/OutlinedInput'
import TableSortLabel from '@mui/material/TableSortLabel'
import { ChevronLeft, ChevronRight, Columns3, Download, Printer, Search, SlidersHorizontal, X } from 'lucide-react'
import { useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { say } from '../api/store'
import { PHONE } from '../app/tokens'
import { today } from '../domain/actions'
import { distinct, noFilters, pickRows, type Filters, type Sort, type Value } from '../domain/table'
import { downloadExcel } from './excel'
import { Btn, Empty, plural, Select, showDate, showNum, Text } from './kit'
import { Bar, barWidth } from './wait'

export interface Col<T> {
  label: string
  /** Plain value, used to search, sort, filter, add up and for Excel. A column without it is only shown. */
  val?: (row: T) => Value
  /** What is shown, when it is more than the plain value. */
  cell?: (row: T) => ReactNode
  num?: boolean
  /** A choice in the head of the column, such as KG, MTR or YD. The name is then shown and saved with what is chosen. */
  pick?: { value: string; options: string[]; onChange: (value: string) => void }
  /** Added up in the last row. */
  sum?: boolean
  /** Its unit is in its name, such as Available MTR, so it is added up also when the lines have different units. */
  own?: boolean
  /** Gets its own filter box. */
  filter?: boolean
  /** The order of its values there. Without it, A to Z. */
  order?: readonly string[]
  /** Gets a from and a to date box. */
  date?: boolean
}

interface Props<T> {
  /** Undefined while the list is being read: then gray lines stand under the same heads and tools. */
  rows: T[] | undefined
  cols: Col<T>[]
  id: (row: T, index: number) => string
  empty: string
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
  /** The column whose values are buttons above the list, such as the status. It needs `filter`. */
  quick?: string
  /** Lines can be ticked, to print or download only those. */
  tick?: boolean
  /** A button in the empty list, such as Add new. */
  first?: ReactNode
}

const inOrder = (values: string[], order?: readonly string[]) => (order ? [...order.filter(v => values.includes(v)), ...values.filter(v => !order.includes(v))] : values)
const PAGE_SIZES = [25, 50, 100, 200]
/** Gray lines while the list is being read. */
const WAIT_LINES = 10
const NONE: never[] = []
/** More lines than this would freeze the browser while printing. */
const PRINT_MAX = 2000
const nameOf = <T,>(c: Col<T>) => (c.pick ? `${c.label} ${c.pick.value}` : c.label)
const Pick = ({ label, pick }: { label: string; pick: NonNullable<Col<never>['pick']> }) => <NativeSelect className="head-pick" input={<OutlinedInput size="small" />} value={pick.value} inputProps={{ 'aria-label': label }} onChange={e => pick.onChange(e.target.value)}>{pick.options.map(o => <option key={o}>{o}</option>)}</NativeSelect>
const text = (v: Value | undefined, date?: boolean) => v === null || v === undefined || v === '' ? '' : date || (typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v)) ? showDate(String(v)) : typeof v === 'number' ? showNum(v) : v

/** The table of every data page: search, sort, filter, pages, columns, Excel and print. */
export function DataTable<T>({ rows: given, cols, id, empty, name, action, onOpen, wide, start, unit, bad, quick, tick, first }: Props<T>) {
  const waiting = !given, rows = given ?? (NONE as T[])
  const [filters, setFilters] = useState<Filters>(start ?? noFilters)
  const [making, setMaking] = useState(false)
  const lines = useRef<HTMLDivElement>(null)
  const turnTo = (n: number) => { setPage(n); lines.current?.scrollTo({ top: 0 }) }
  const [sort, setSort] = useState<Sort>()
  const [hidden, setHidden] = useState<string[]>([])
  const [size, setSize] = useState(50)
  const [page, setPage] = useState(0)
  const [panel, setPanel] = useState(false)
  const [menu, setMenu] = useState<Element | null>(null)
  const [printing, setPrinting] = useState(false)
  const [ticked, setTicked] = useState<Set<string>>(new Set())
  const late = useDeferredValue(filters)

  const found = useMemo(() => pickRows(rows, cols, late, sort), [rows, cols, late, sort])
  const options = useMemo(() => new Map(cols.filter(c => c.filter && c.val).map(c => [c.label, inOrder(distinct(rows, c.val!), c.order)])), [rows, cols])
  const shown = cols.filter(c => !hidden.includes(c.label))
  const pages = Math.max(1, Math.ceil(found.length / size)), at = Math.min(page, pages - 1)
  const chosen = useMemo(() => (ticked.size ? found.filter((r, i) => ticked.has(id(r, i))) : []), [found, ticked, id])
  const out = chosen.length ? chosen : found // what is printed or downloaded
  const visible = printing ? out : found.slice(at * size, (at + 1) * size)
  const all = visible.length > 0 && visible.every((r, i) => ticked.has(id(r, i)))
  const mark = (rows: T[], on: boolean) => setTicked(old => { const next = new Set(old); rows.forEach((r, i) => (on ? next.add(id(r, i)) : next.delete(id(r, i)))); return next })
  const oneUnit = useMemo(() => !unit || new Set(found.map(unit)).size <= 1, [found, unit])
  const totals = useMemo(() => new Map(cols.filter(c => c.sum && c.val).map(c => [c.label, found.reduce((n, r) => n + Number(c.val!(r) ?? 0), 0)])), [found, cols])
  const adds = (c: Col<T>) => !!c.sum && (oneUnit || !!c.own), withTotal = found.length > 1 && shown.some(adds)
  const date = cols.find(c => c.date)
  const on = Object.values(filters.is).filter(Boolean).length + Number(!!filters.from) + Number(!!filters.to)
  const change = (patch: Partial<Filters>) => { setFilters({ ...filters, ...patch }); setPage(0) }
  const quicks = quick ? options.get(quick) ?? [] : []
  const counts = useMemo(() => { const n = new Map<string, number>(), val = cols.find(c => c.label === quick)?.val; if (val) for (const r of rows) { const v = String(val(r) ?? ''); n.set(v, (n.get(v) ?? 0) + 1) } return n }, [rows, cols, quick])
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
    const names = shown.filter(c => c.val)
    setMaking(true)
    downloadExcel(`${name} ${today()}`, names.map(c => ({ key: c.label, label: nameOf(c) })), out.map(r => Object.fromEntries(names.map(c => [c.label, c.val!(r)]))))
      .then(() => say('Excel file downloaded'), () => say('Excel file could not be made. Try again.', true))
      .finally(() => setMaking(false))
  }
  const print = () => out.length > PRINT_MAX ? say(`${showNum(out.length)} lines are too many to print. Use filters to get below ${showNum(PRINT_MAX)}, or download Excel.`, true) : setPrinting(true)

  if (!waiting && !rows.length) return <Empty action={first}>{empty}</Empty>
  const withTicks = tick && !printing
  return (
    <div className="data">
      {(waiting ? !!quick : quicks.length > 0) && <div className="quick-tabs" role="group" aria-label={quick}>{['', ...quicks].map(v => <button key={v} aria-pressed={(filters.is[quick!] ?? '') === v} onClick={() => change({ is: { ...filters.is, [quick!]: v } })}>{v || 'All'}{!waiting && <span>{showNum(v ? counts.get(v) ?? 0 : rows.length)}</span>}</button>)}</div>}
      <div className="toolbar">
        <OutlinedInput size="small" className="find" value={filters.find} onChange={e => change({ find: e.target.value })} placeholder="Search in this list" slotProps={{ input: { 'aria-label': `Search in ${name}` } }}
          startAdornment={<InputAdornment position="start"><Search size={16} /></InputAdornment>} />
        {(boxes.length > 0 || date || waiting && cols.some(c => c.filter)) && <Btn icon={<SlidersHorizontal size={16} />} disabled={waiting} pressed={panel} onClick={() => setPanel(!panel)}>Filter{on > 0 && ` (${on})`}</Btn>}
        {Object.entries(filters.is).filter(([k, v]) => v && k !== quick).map(([k, v]) => <button key={k} className="chip" aria-label={`Remove the filter ${k}: ${v}`} onClick={() => change({ is: { ...filters.is, [k]: '' } })}>{k}: <b>{v}</b><X size={14} /></button>)}
        {cols.filter(c => c.pick).map(c => <label key={c.label} className="on-phone">{c.label} <Pick label={`${c.label}, unit`} pick={c.pick!} /></label>)}
        <span className="count" aria-live="polite">{waiting ? 'Loading' : chosen.length ? <>{plural(chosen.length, 'line')} ticked <button className="link" onClick={() => setTicked(new Set())}>Clear</button></> : <>{plural(found.length, 'line')}{found.length !== rows.length && ` of ${showNum(rows.length)}`}</>}</span>
        <span className="on-computer">
          <Btn icon={<Columns3 size={16} />} onClick={e => setMenu(e.currentTarget)}>Columns</Btn>
          <Btn icon={<Printer size={16} />} disabled={!found.length} busy={printing} onClick={print}>Print</Btn>
        </span>
        <Btn icon={<Download size={16} />} disabled={!found.length} busy={making} onClick={excel}>Excel</Btn>
      </div>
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
      {!waiting && !found.length ? <Empty action={<Btn onClick={() => change(noFilters)}>Clear search and filters</Btn>}>No line matches your search or filter.</Empty> : (
        <div ref={lines} aria-busy={waiting} className={`table-wrap list${waiting ? ' shimmer' : ''}${wide ? ' wide' : ''}${withTicks ? ' ticks' : ''}`} tabIndex={0} role="region" aria-label={name}>
          <table>
            <thead><tr>{withTicks && <th className="tick"><Checkbox size="small" disabled={waiting} checked={all} indeterminate={!all && visible.some((r, i) => ticked.has(id(r, i)))} onChange={() => mark(visible, !all)} slotProps={{ input: { 'aria-label': 'Tick all lines of this page' } }} /></th>}{shown.map(c => <th key={c.label} scope="col" className={c.num ? 'num' : ''} aria-sort={sort?.label === c.label ? (sort.down ? 'descending' : 'ascending') : undefined}>
              {c.val ? <TableSortLabel active={sort?.label === c.label} direction={sort?.label === c.label && sort.down ? 'desc' : 'asc'} onClick={() => setSort({ label: c.label, down: sort?.label === c.label ? !sort.down : !!c.num })}>{printing ? nameOf(c) : c.label}</TableSortLabel> : c.label}{c.pick && !printing && <Pick label={c.label} pick={c.pick} />}
            </th>)}{action && <th><span className="sr">Action</span></th>}</tr></thead>
            {waiting ? <tbody key="wait" aria-hidden="true">{Array.from({ length: WAIT_LINES }, (_, r) => <tr key={r}>
              {withTicks && <td className="tick"><Bar w={16} h={16} /></td>}
              {shown.map((c, k) => <td key={c.label} data-label={c.label} className={c.num ? 'num' : ''}><Bar w={barWidth(r, k)} /></td>)}
              {action && <td className="row-action"><Bar w={88} /></td>}
            </tr>)}</tbody> : <tbody key="rows">{visible.map((r, i) => <tr key={id(r, i)} className={ticked.has(id(r, i)) ? 'on' : undefined} onClick={onOpen && (e => { if (matchMedia(PHONE).matches && !wide && !(e.target as Element).closest('button, a, input, label, .row-action')) onOpen(r) })}>
              {withTicks && <td className="tick"><Checkbox size="small" checked={ticked.has(id(r, i))} onChange={e => mark([r], e.target.checked)} slotProps={{ input: { 'aria-label': `Tick line ${at * size + i + 1}` } }} /></td>}
              {shown.map((c, k) => {
                const inside = c.cell ? c.cell(r) : text(c.val?.(r), c.date)
                return <td key={c.label} data-label={nameOf(c)} className={`${c.num ? 'num' : ''}${bad?.(c, r) ? ' bad-text' : ''}`}><div>{k === 0 && onOpen ? <button className="open-record" onClick={() => onOpen(r)}>{inside}</button> : inside}</div></td>
              })}
              {action && <td className="row-action"><div className="actions">{action(r)}</div></td>}
            </tr>)}</tbody>}
            {withTotal && <tfoot><tr>{withTicks && <td className="tick blank" />}{shown.map((c, i) => <td key={c.label} data-label={i ? nameOf(c) : ''} className={`${c.num ? 'num' : ''}${!adds(c) && i > 0 ? ' blank' : ''}`}>{adds(c) ? showNum(totals.get(c.label)!) : i === 0 ? 'Total' : ''}</td>)}{action && <td className="blank" />}</tr></tfoot>}
          </table>
        </div>
      )}
      {found.length > PAGE_SIZES[0] && <div className="pager">
        <label>Lines on a page <select value={size} onChange={e => { setSize(Number(e.target.value)); setPage(0) }}>{PAGE_SIZES.map(n => <option key={n}>{n}</option>)}</select></label>
        <span>{showNum(at * size + 1)} to {showNum(Math.min((at + 1) * size, found.length))} of {showNum(found.length)}</span>
        <IconButton aria-label="Previous page" disabled={at === 0} onClick={() => turnTo(at - 1)}><ChevronLeft size={20} /></IconButton>
        <IconButton aria-label="Next page" disabled={at >= pages - 1} onClick={() => turnTo(at + 1)}><ChevronRight size={20} /></IconButton>
      </div>}
    </div>
  )
}

/** A small table inside a form or a record, without tools. */
export function Table<T>({ rows, cols, id, empty }: { rows: T[]; cols: Col<T>[]; id: (row: T) => string; empty: string }) {
  if (!rows.length) return <Empty>{empty}</Empty>
  return (
    <div className="table-wrap"><table>
      <thead><tr>{cols.map(c => <th key={c.label} scope="col" className={c.num ? 'num' : ''}>{c.label}</th>)}</tr></thead>
      <tbody>{rows.map(r => <tr key={id(r)}>{cols.map(c => <td key={c.label} data-label={c.label} className={c.num ? 'num' : ''}><div>{c.cell ? c.cell(r) : text(c.val?.(r), c.date)}</div></td>)}</tr>)}</tbody>
    </table></div>
  )
}
