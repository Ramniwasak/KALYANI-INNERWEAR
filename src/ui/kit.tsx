import JsBarcode from 'jsbarcode'
import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Link, useLocation } from 'react-router-dom'
import { report } from '../domain/reports'
import { skuName } from '../domain/logic'
import { NO_SIZE, type Qty, type Row, type Sku, type State } from '../domain/types'
import { label } from '../domain/masters'
import { stepAt } from '../nav'
import { useData, useToast } from '../store'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export const showDate = (iso: string | undefined | null): string => {
  if (!iso) return ''
  const [y, m, d] = iso.split('-')
  return `${Number(d)} ${MONTHS[Number(m) - 1]} ${y}`
}
export const showNum = (n: number): string => n.toLocaleString('en-IN', { maximumFractionDigits: 2 })
export const plural = (n: number, one: string, many = `${one}s`): string => `${showNum(n)} ${n === 1 ? one : many}`

/** Yellow triangle = report, orange circle = joined report. Same shapes as the workflow diagram. */
export const Shape = ({ kind }: { kind: 'triangle' | 'circle' }) => (
  <svg className="shape" viewBox="0 0 20 18" aria-hidden="true">
    {kind === 'circle' ? <circle cx="10" cy="9" r="7.5" fill="#ff8a5c" /> : <path d="M10 1.5 18.5 16.5h-17z" fill="#ffc928" />}
  </svg>
)

export const ReportLink = ({ id, query = '' }: { id: string; query?: string }) => {
  const r = report(id)!
  return <Link className="report-link" to={`/reports/${id}${query}`}><Shape kind={r.shape} />{r.name}</Link>
}

const STEP_QUERY: Record<string, string> = { '/mr': 'MR pending', '/qc': 'QC pending', '/approval': 'Approval pending', '/stock-in': 'Stock in pending' }

/** Page heading. For a workflow step it also shows the section and the step's reports. */
export const Page = ({ title, about, action, children }: { title?: string; about?: ReactNode; action?: ReactNode; children: ReactNode }) => {
  const { pathname } = useLocation()
  const at = stepAt(pathname)
  const heading = title ?? at?.step.name ?? ''
  useEffect(() => { document.title = `${heading} · Kalyani Production` }, [heading])
  return (
    <div className={`page ${at ? `c-${at.section.colour}` : ''}`}>
      <header className="page-head">
        <div>
          {at && <p className="where">{at.section.name}</p>}
          <h1>{heading}</h1>
          {about && <p className="about">{about}</p>}
        </div>
        {action && <div className="actions">{action}</div>}
      </header>
      {at?.step.reports && (
        <div className="report-links">
          {at.step.reports.map(id => <ReportLink key={id} id={id} query={id === 'step-pending' ? `?step=${encodeURIComponent(STEP_QUERY[pathname])}` : ''} />)}
        </div>
      )}
      {children}
    </div>
  )
}

export interface Col<T> { label: string; num?: boolean; cell: (row: T) => ReactNode }

/** A table on a computer, a list of cards on a phone. */
export function Table<T>({ rows, cols, id, empty, action, foot }: { rows: T[]; cols: Col<T>[]; id: (row: T) => string; empty: string; action?: (row: T) => ReactNode; foot?: ReactNode }) {
  if (!rows.length) return <p className="empty">{empty}</p>
  return (
    <div className="table-wrap">
      <table>
        <thead><tr>{cols.map(c => <th key={c.label} className={c.num ? 'num' : ''}>{c.label}</th>)}{action && <th><span className="sr">Action</span></th>}</tr></thead>
        <tbody>
          {rows.map(r => (
            <tr key={id(r)}>
              {cols.map(c => <td key={c.label} data-label={c.label} className={c.num ? 'num' : ''}><div>{c.cell(r)}</div></td>)}
              {action && <td className="row-action"><div className="actions">{action(r)}</div></td>}
            </tr>
          ))}
        </tbody>
        {foot}
      </table>
    </div>
  )
}

export const Modal = ({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) => {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current!
    d.showModal()
    return () => d.close()
  }, [])
  return createPortal(
    <dialog ref={ref} className={wide ? 'wide' : ''} aria-label={title} onCancel={e => { e.preventDefault(); onClose() }}>
      <header><h2>{title}</h2><button type="button" className="icon" aria-label="Close" onClick={onClose}>✕</button></header>
      <div className="dialog-body">{children}</div>
      <ToastBox />
    </dialog>, document.body)
}

export const ToastBox = () => {
  const toast = useToast()
  return <div className="toast-area" role="status" aria-live="polite">{toast && <p key={toast.id} className={toast.bad ? 'toast bad' : 'toast'}>{toast.text}</p>}</div>
}

export const Form = ({ onSubmit, submit, children, disabled }: { onSubmit: () => void; submit: string; children: ReactNode; disabled?: boolean }) => (
  <form noValidate onSubmit={(e: FormEvent) => { e.preventDefault(); onSubmit() }}>
    {children}
    <div className="form-end"><button className="primary" disabled={disabled}>{submit}</button></div>
  </form>
)

export const Field = ({ label, children, hint }: { label: string; children: (id: string) => ReactNode; hint?: ReactNode }) => {
  const id = useId()
  return <div className="field"><label htmlFor={id}>{label}</label>{children(id)}{hint && <small>{hint}</small>}</div>
}

export const Text = ({ label, value, onChange, type = 'text', hint, auto }: { label: string; value: string; onChange: (v: string) => void; type?: string; hint?: ReactNode; auto?: boolean }) => (
  <Field label={label} hint={hint}>{id => <input id={id} type={type} autoFocus={auto} autoComplete="off" value={value} onChange={e => onChange(e.target.value)} />}</Field>
)
export const Num = ({ label, value, onChange, unit, hint }: { label: string; value: string; onChange: (v: string) => void; unit?: string; hint?: ReactNode }) => (
  <Field label={unit ? `${label} (${unit})` : label} hint={hint}>{id => <input id={id} type="number" inputMode="decimal" min="0" step="any" value={value} onChange={e => onChange(e.target.value)} />}</Field>
)
export const Select = ({ label, value, onChange, options, hint, blank = 'Select' }: { label: string; value: string; onChange: (v: string) => void; options: { id: string; name?: string }[]; hint?: ReactNode; blank?: string }) => (
  <Field label={label} hint={hint}>{id => (
    <select id={id} value={value} onChange={e => onChange(e.target.value)}>
      <option value="">{blank}</option>
      {options.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
    </select>
  )}</Field>
)

export const vendorsOf = (s: State, type: string): Row[] => s.masters.vendor.filter(v => v.type === type)

/** Finds an item code by its code, article, colour or cup. */
export const CodePicker = ({ label: name, onPick, hint }: { label: string; onPick: (sku: Sku, code: string) => void; hint?: ReactNode }) => {
  const s = useData()
  const [text, setText] = useState('')
  const list = useId()
  const options = useMemo(() => s.masters.itemCode.map(c => ({ c, text: `${c.id} · ${skuName(s, { article: c.article, colour: c.colour, cup: c.cup })}` })), [s])
  const pick = (v: string) => {
    const code = v.split(' · ')[0].trim().toUpperCase()
    const hit = options.find(o => o.text === v || o.c.id.toUpperCase() === code)
    if (hit) onPick({ article: hit.c.article, colour: hit.c.colour, cup: hit.c.cup }, hit.c.id)
    return hit
  }
  return (
    <Field label={name} hint={hint}>{id => <>
      <input id={id} list={list} autoComplete="off" placeholder="Type code or article" value={text}
        onChange={e => { const v = e.target.value; setText(options.some(o => o.text === v) && pick(v) ? '' : v) }}
        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); if (pick(text)) setText('') } }} />
      <datalist id={list}>{options.map(o => <option key={o.c.id} value={o.text} />)}</datalist>
    </>}</Field>
  )
}

const sizeOrder = (s: State, keys: string[]) => {
  const order = s.masters.size.map(x => x.id)
  return [...keys].sort((a, b) => order.indexOf(a) - order.indexOf(b))
}

/** Size boxes for pieces, or one box for metres and loose material. */
export const QtyInput = ({ value, onChange, name, max, unit }: { value: Qty; onChange: (q: Qty) => void; name: string; max?: Qty; unit?: string }) => {
  const s = useData()
  const id = useId()
  const keys = Object.keys(value)
  const sum = Object.values(value).reduce((a, b) => a + (b || 0), 0)
  return (
    <fieldset className="qty">
      <legend>{name}{unit && ` (${unit})`}</legend>
      {sizeOrder(s, keys).map(k => (
        <div key={k} className="qty-box">
          <label htmlFor={id + k} className={k === NO_SIZE ? 'sr' : ''}>{k === NO_SIZE ? name : label(s, 'size', k)}</label>
          <input id={id + k} type="number" inputMode="decimal" min="0" step="any" placeholder="0" value={value[k] || ''} onChange={e => onChange({ ...value, [k]: Number(e.target.value) })} />
          {max && <small>of {showNum(Math.max(0, max[k] ?? 0))}</small>}
        </div>
      ))}
      {!keys.includes(NO_SIZE) && keys.length > 0 && <p className="qty-total">Total <b>{showNum(sum)}</b></p>}
    </fieldset>
  )
}

export const zero = (q: Qty): Qty => Object.fromEntries(Object.keys(q).map(k => [k, 0]))
export const atLeastZero = (q: Qty): Qty => Object.fromEntries(Object.entries(q).map(([k, n]) => [k, Math.max(0, n)]))
export const noQty: Qty = { [NO_SIZE]: 0 }

/** Quantity as text: total, with sizes below it when there are sizes. */
export const QtyView = ({ q, unit = 'pcs' }: { q: Qty; unit?: string }) => {
  const s = useData()
  const keys = sizeOrder(s, Object.keys(q)).filter(k => k !== NO_SIZE && q[k])
  const sum = Object.values(q).reduce((a, b) => a + b, 0)
  return <><span className="nowrap">{showNum(sum)} {unit}</span>{keys.length > 0 && <small className="sizes">{keys.map(k => <span key={k}>{label(s, 'size', k)}: {showNum(q[k])}</span>)}</small>}</>
}

/** Barcode scanners type the code and press Enter, so one text box works for scanner and hand entry. */
export const ScanBox = ({ label, hint, onScan }: { label: string; hint?: string; onScan: (code: string) => void }) => {
  const [code, setCode] = useState('')
  const id = useId()
  const ref = useRef<HTMLInputElement>(null)
  return (
    <form className="scan" noValidate onSubmit={e => { e.preventDefault(); if (code.trim()) onScan(code); setCode(''); ref.current?.focus() }}>
      <label htmlFor={id}>{label}</label>
      <div><input id={id} ref={ref} autoComplete="off" autoCapitalize="characters" spellCheck={false} value={code} onChange={e => setCode(e.target.value)} placeholder={hint} /><button className="primary">Enter</button></div>
    </form>
  )
}

export interface LabelData { code: string; lines: string[] }
const Barcode = ({ code }: { code: string }) => {
  const ref = useRef<SVGSVGElement>(null)
  useEffect(() => { JsBarcode(ref.current, code, { format: 'CODE128', height: 40, width: 2, margin: 0, fontSize: 16, font: 'Libre Franklin Variable' }) }, [code])
  return <svg ref={ref} role="img" aria-label={`Barcode ${code}`} />
}
/** Shows barcode labels and prints them at the size set in the Barcode printing master (M18). */
export const Labels = ({ labels, onClose }: { labels: LabelData[]; onClose: () => void }) => {
  const s = useData()
  const size = s.masters.barcode[0]
  const w = Number(size?.width) || 50, h = Number(size?.height) || 25
  const sheet = <div className="labels">{labels.map(l => <div key={l.code} className="label" style={{ width: `${w}mm`, height: `${h}mm` }}><Barcode code={l.code} />{l.lines.map((x, i) => <span key={i}>{x}</span>)}</div>)}</div>
  useEffect(() => {
    const style = document.createElement('style')
    style.textContent = `@page { size: ${w}mm ${h}mm; margin: 0 }`
    document.head.append(style)
    document.body.classList.add('print-labels')
    return () => { style.remove(); document.body.classList.remove('print-labels') }
  }, [w, h])
  return (
    <>
      <Modal title={labels.length === 1 ? 'Barcode label' : `${labels.length} barcode labels`} onClose={onClose}>
        {sheet}
        <div className="form-end"><button type="button" className="primary" onClick={() => window.print()}>Print</button></div>
      </Modal>
      {createPortal(<div className="print-sheet" aria-hidden="true">{sheet}</div>, document.body)}
    </>
  )
}

export const Status = ({ tone, children }: { tone: 'wait' | 'good' | 'bad' | 'plain'; children: ReactNode }) => <span className={`status ${tone}`}>{children}</span>
