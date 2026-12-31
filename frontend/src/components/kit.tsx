import Button from '@mui/material/Button'
import Checkbox from '@mui/material/Checkbox'
import Dialog from '@mui/material/Dialog'
import IconButton from '@mui/material/IconButton'
import OutlinedInput from '@mui/material/OutlinedInput'
import NativeSelect from '@mui/material/NativeSelect'
import Tooltip from '@mui/material/Tooltip'
import { ArrowLeft, ScanBarcode, Star, X } from 'lucide-react'
import { createContext, lazy, Suspense, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type MouseEventHandler, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { useData, useToast } from '../api/store'
import { historyOf } from '../domain/history'
import { skuName } from '../domain/logic'
import { label } from '../domain/masters'
import { report } from '../domain/reports'
import { NO_SIZE, type Qty, type Row, type Sku, type State } from '../domain/types'
import { mayLeave, setDirty, toggleFavourite, useWorkspace } from '../layout/workspace'
import { choose, placeOf, PLACES, shown, tabsOf } from '../navigation/modules'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export const showDate = (iso: string | undefined | null): string => {
  if (!iso) return ''
  const [y, m, d] = iso.split('-')
  return `${Number(d)} ${MONTHS[Number(m) - 1]} ${y}`
}
export const showNum = (n: number): string => n.toLocaleString('en-IN', { maximumFractionDigits: 2 })
export const plural = (n: number, one: string, many = `${one}s`): string => `${showNum(n)} ${n === 1 ? one : many}`

/** One word in the page address, such as ?open=NK-00001. */
export const useParam = (key: string): [string, (value: string) => void] => {
  const [params, setParams] = useSearchParams()
  return [params.get(key) ?? '', value => setParams(p => { if (value) p.set(key, value); else p.delete(key); return p }, { replace: true })]
}

/** A file as text, to send it to the server. */
export const base64 = (file: File) => new Promise<string>((ok, no) => {
  const r = new FileReader()
  r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = () => no(r.error)
  r.readAsDataURL(file)
})

type Kind = 'primary' | 'danger' | 'quiet'
export const Btn = ({ kind, children, onClick, disabled, type = 'button', icon, pressed }: { kind?: Kind; children: ReactNode; onClick?: MouseEventHandler; disabled?: boolean; type?: 'button' | 'submit'; icon?: ReactNode; pressed?: boolean }) => (
  <Button type={type} onClick={onClick} disabled={disabled} startIcon={icon} aria-pressed={pressed}
    variant={kind === 'primary' || pressed ? 'contained' : kind === 'quiet' ? 'text' : 'outlined'} color={kind === 'danger' ? 'error' : 'primary'}>{children}</Button>
)

/** Yellow triangle = report, orange circle = joined report. Same shapes as the workflow diagram. */
export const Shape = ({ kind }: { kind: 'triangle' | 'circle' }) => (
  <svg className="shape" viewBox="0 0 20 18" aria-hidden="true">
    {kind === 'circle' ? <circle cx="10" cy="9" r="7.5" fill="#ff8a5c" /> : <path d="M10 1.5 18.5 16.5h-17z" fill="#ffc928" />}
  </svg>
)
export const ReportLink = ({ id, query = '' }: { id: string; query?: string }) => {
  if (!shown(`/reports/${id}`)) return null
  const r = report(id)!
  return <Link className="report-link" to={`/reports/${id}${query}`}><Shape kind={r.shape} />{r.name}</Link>
}

const STEP_QUERY: Record<string, string> = { '/mr': 'MR pending', '/qc': 'QC pending', '/approval': 'Approval pending', '/stock-in': 'Stock in pending' }

/** Forms and record details open here, in place of the page. So the open pages above stay usable, and typed work is kept. */
const Slot = createContext<HTMLElement | null>(null)

/** Breadcrumb, heading, favourite star and actions of a page. */
export const Page = ({ title, about, action, children }: { title?: string; about?: ReactNode; action?: ReactNode; children: ReactNode }) => {
  const { pathname } = useLocation()
  const { favourites } = useWorkspace()
  const at = placeOf(pathname)
  const tabs = tabsOf(at)
  const heading = title ?? at?.page.name ?? ''
  const [slot] = useState(() => document.createElement('div'))
  const host = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => { if (slot.parentNode !== host.current) host.current!.append(slot) }, [slot])
  useEffect(() => { document.title = `${heading} · Kalyani Production` }, [heading])
  const star = favourites.includes(pathname)
  const first = (match: (p: (typeof PLACES)[number]) => boolean) => { const p = PLACES.find(match)!; return { to: p.page.path, onClick: () => choose(p) } }
  return (
    <div className="page">
      {at && <nav className="crumbs" aria-label="Breadcrumb"><ol>
        <li><Link {...first(p => p.main === at.main)}>{at.main.name}</Link></li>
        {at.sub.name !== at.page.name && <li><Link {...first(p => p.sub === at.sub)}>{at.sub.name}</Link></li>}
        <li aria-current="page">{at.page.name}</li>
      </ol></nav>}
      <div ref={host} className="form-slot" />
      <div className="page-content">
        <header className="page-head">
          <div className="page-title">
            <h1>{heading}</h1>
            {at && <Tooltip title={star ? 'Remove from favourites' : 'Add to favourites'}><IconButton aria-label="Favourite" aria-pressed={star} onClick={() => toggleFavourite(pathname)}><Star size={20} fill={star ? '#f5b800' : 'none'} color={star ? '#b98900' : 'currentColor'} /></IconButton></Tooltip>}
          </div>
          {action && <div className="actions">{action}</div>}
        </header>
        {tabs.length > 1 && <nav className="page-tabs" aria-label={at!.page.tabs}>{tabs.map(p => <Link key={p.path} to={p.path} aria-current={p === at!.page ? 'page' : undefined}>{p.name}</Link>)}</nav>}
        {about && <p className="about">{about}</p>}
        {at?.page.reports && <div className="report-links">{at.page.reports.map(id => <ReportLink key={id} id={id} query={id === 'step-pending' ? `?step=${encodeURIComponent(STEP_QUERY[pathname])}` : ''} />)}</div>}
        <Slot.Provider value={slot}>{children}</Slot.Provider>
      </div>
    </div>
  )
}

/** A form or a record. Inside a page it takes the place of the page. Outside a page, as in the vendor login, it is a dialog. */
export const FormView = ({ title, onClose, children, action }: { title: string; onClose: () => void; children: ReactNode; action?: ReactNode }) => {
  const slot = useContext(Slot)
  const { pathname } = useLocation()
  const top = useRef<HTMLHeadingElement>(null)
  useEffect(() => { if (slot) { top.current?.focus({ preventScroll: true }); window.scrollTo(0, 0) } }, [slot, title])
  const close = async () => { if (await mayLeave(pathname)) { setDirty(pathname, false); onClose() } }
  if (!slot) return <PopUp title={title} onClose={onClose}>{children}</PopUp>
  return createPortal(
    <section className="form-view" aria-label={title}>
      <header className="page-head">
        <div className="page-title"><IconButton aria-label="Back to the list" onClick={close}><ArrowLeft size={22} /></IconButton><h1 ref={top} tabIndex={-1}>{title}</h1></div>
        {action && <div className="actions">{action}</div>}
      </header>
      <Slot.Provider value={null}><div className="panel form-panel">{children}</div></Slot.Provider>
    </section>, slot)
}

export const PopUp = ({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) => (
  <Dialog open onClose={onClose} fullWidth maxWidth={wide ? 'md' : 'sm'} aria-label={title}>
    <header className="popup-head"><h2>{title}</h2><IconButton aria-label="Close" onClick={onClose}><X size={20} /></IconButton></header>
    <div className="popup-body">{children}</div>
  </Dialog>
)

export const ToastBox = () => {
  const toast = useToast()
  return createPortal(<div className="toast-area" role="status" aria-live="polite">{toast && <p key={toast.id} className={toast.bad ? 'toast bad' : 'toast'}>{toast.text}</p>}</div>, document.body)
}

/** `data-keep` marks what the user types here as unsaved work until it is saved. */
export const Form = ({ onSubmit, submit, children, disabled }: { onSubmit: () => void; submit: string; children: ReactNode; disabled?: boolean }) => (
  <form noValidate data-keep="" onSubmit={(e: FormEvent) => { e.preventDefault(); e.stopPropagation(); onSubmit() }}>
    {children}
    <div className="form-end"><Btn type="submit" kind="primary" disabled={disabled}>{submit}</Btn></div>
  </form>
)

export const Field = ({ label, children, hint }: { label: string; children: (id: string) => ReactNode; hint?: ReactNode }) => {
  const id = useId()
  return <div className="field"><label htmlFor={id}>{label}</label>{children(id)}{hint && <small>{hint}</small>}</div>
}

export const Text = ({ label, value, onChange, type = 'text', hint, auto, suggest, max }: { label: string; value: string; onChange: (v: string) => void; type?: string; hint?: ReactNode; auto?: boolean; suggest?: string[]; max?: string }) => (
  <Field label={label} hint={hint}>{id => <><OutlinedInput size="small" fullWidth id={id} type={type} autoFocus={auto} autoComplete="off" slotProps={{ input: { list: suggest && `${id}-list`, max } }} value={value} onChange={e => onChange(e.target.value)} />{suggest && <datalist id={`${id}-list`}>{suggest.map(x => <option key={x} value={x} />)}</datalist>}</>}</Field>
)
export const Num = ({ label, value, onChange, unit, hint }: { label: string; value: string; onChange: (v: string) => void; unit?: string; hint?: ReactNode }) => (
  <Field label={unit ? `${label} (${unit})` : label} hint={hint}>{id => <OutlinedInput size="small" fullWidth id={id} type="number" slotProps={{ input: { inputMode: 'decimal', min: 0, step: 'any' } }} value={value} onChange={e => onChange(e.target.value)} />}</Field>
)
/** The phone's own list opens on a phone, so choosing is easy with one hand. */
export const Select = ({ label, value, onChange, options, hint, blank = 'Select' }: { label: string; value: string; onChange: (v: string) => void; options: { id: string; name?: string }[]; hint?: ReactNode; blank?: string }) => (
  <Field label={label} hint={hint}>{id => (
    <NativeSelect fullWidth input={<OutlinedInput size="small" />} inputProps={{ id }} value={value} onChange={e => onChange(e.target.value)}>
      <option value="">{blank}</option>
      {options.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
    </NativeSelect>
  )}</Field>
)
export const Check = ({ checked, onChange, children }: { checked: boolean; onChange: (on: boolean) => void; children: ReactNode }) => (
  <label className="check"><Checkbox size="small" checked={checked} onChange={e => onChange(e.target.checked)} />{children}</label>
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
      <OutlinedInput size="small" fullWidth id={id} slotProps={{ input: { list } }} autoComplete="off" placeholder="Type code or article" value={text}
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
          <OutlinedInput size="small" fullWidth id={id + k} type="number" slotProps={{ input: { inputMode: 'decimal', min: 0, step: 'any' } }} placeholder="0" value={value[k] || ''} onChange={e => onChange({ ...value, [k]: Number(e.target.value) })} />
          {max && <small>of {showNum(Math.max(0, max[k] ?? 0))}</small>}
        </div>
      ))}
      {!keys.includes(NO_SIZE) && keys.length > 0 && <p className="qty-total">Total <b>{showNum(sum)}</b></p>}
    </fieldset>
  )
}

export const zero = (q: Qty): Qty => Object.fromEntries(Object.keys(q).map(k => [k, 0]))
export const atLeastZero = (q: Qty): Qty => Object.fromEntries(Object.entries(q).map(([k, n]) => [k, Math.max(0, n)]))

/** Quantity as text: total, with sizes below it when there are sizes. */
export const QtyView = ({ q, unit = 'pcs' }: { q: Qty; unit?: string }) => {
  const s = useData()
  const keys = sizeOrder(s, Object.keys(q)).filter(k => k !== NO_SIZE && q[k])
  const sum = Object.values(q).reduce((a, b) => a + b, 0)
  return <><span className="nowrap">{showNum(sum)} {unit}</span>{keys.length > 0 && <small className="sizes">{keys.map(k => <span key={k}>{label(s, 'size', k)}: {showNum(q[k])}</span>)}</small>}</>
}

const Camera = lazy(() => import('./camera'))

/** A scanner types the code and presses Enter, so one box works for scanner, typing and the phone camera. */
export const ScanBox = ({ label, hint, onScan }: { label: string; hint?: string; onScan: (code: string) => void }) => {
  const [code, setCode] = useState('')
  const [camera, setCamera] = useState(false)
  const id = useId()
  const ref = useRef<HTMLInputElement>(null)
  return (
    <>
      <form className="scan" noValidate onSubmit={e => { e.preventDefault(); if (code.trim()) onScan(code); setCode(''); ref.current?.focus() }}>
        <label htmlFor={id}>{label}</label>
        <div>
          <OutlinedInput fullWidth id={id} inputRef={ref} autoComplete="off" slotProps={{ input: { autoCapitalize: 'characters', spellCheck: false } }} value={code} onChange={e => setCode(e.target.value)} placeholder={hint} />
          <Btn type="submit" kind="primary">Enter</Btn>
          <Btn icon={<ScanBarcode size={20} />} onClick={() => setCamera(true)}>Camera</Btn>
        </div>
      </form>
      {camera && <PopUp title={label} onClose={() => setCamera(false)}><Suspense fallback={<p>Opening the camera</p>}><Camera onCode={onScan} /></Suspense></PopUp>}
    </>
  )
}

export interface LabelData { code: string; lines: string[] }
const Barcode = ({ code }: { code: string }) => {
  const ref = useRef<SVGSVGElement>(null)
  useEffect(() => {
    let here = true
    import('jsbarcode').then(({ default: JsBarcode }) => { if (here) JsBarcode(ref.current, code, { format: 'CODE128', height: 40, width: 2, margin: 0, fontSize: 16, font: 'IBM Plex Sans Variable' }) }, () => { /* the code stands in the label as text too */ })
    return () => { here = false }
  }, [code])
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
      <PopUp title={labels.length === 1 ? 'Barcode label' : `${labels.length} barcode labels`} onClose={onClose}>
        {sheet}
        <div className="form-end"><Btn kind="primary" onClick={() => window.print()}>Print</Btn></div>
      </PopUp>
      {createPortal(<div className="print-sheet" aria-hidden="true">{sheet}</div>, document.body)}
    </>
  )
}

export const Status = ({ tone, children }: { tone: 'wait' | 'good' | 'bad' | 'plain'; children: ReactNode }) => <span className={`status ${tone}`}>{children}</span>

export const Facts = ({ facts }: { facts: [string, ReactNode][] }) => (
  <dl className="facts">{facts.filter(([, v]) => v !== '' && v !== null && v !== undefined).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
)

/** What was changed, and when. Who did it comes when the data is on the server too. */
export const History = ({ id }: { id: string }) => {
  const s = useData()
  const list = historyOf(s, id)
  return (
    <section className="history"><h2>History</h2>
      {list.length ? <ol>{list.map((c, i) => <li key={i}><time dateTime={c.at}>{new Date(c.at).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })}</time><span>{c.text}</span></li>)}</ol>
        : <p className="hint">No change since this record was made in the sample data.</p>}
    </section>
  )
}
