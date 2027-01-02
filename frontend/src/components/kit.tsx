import Button from '@mui/material/Button'
import Checkbox from '@mui/material/Checkbox'
import Dialog from '@mui/material/Dialog'
import IconButton from '@mui/material/IconButton'
import OutlinedInput from '@mui/material/OutlinedInput'
import NativeSelect from '@mui/material/NativeSelect'
import Tooltip from '@mui/material/Tooltip'
import { ArrowLeft, CircleAlert, CircleCheck, Inbox, Info, RefreshCw, ScanBarcode, Star, X } from 'lucide-react'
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
import { useReading } from '../login/server'
import { placeOf, shown, START, tabsOf } from '../navigation/modules'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export const showDate = (iso: string | undefined | null): string => {
  if (!iso) return ''
  const [y, m, d] = iso.split('-')
  return `${Number(d)} ${MONTHS[Number(m) - 1]} ${y}`
}
export const showNum = (n: number): string => n.toLocaleString('en-IN', { maximumFractionDigits: 3 })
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
/** `busy`: its work is running. A wheel turns in the button, which keeps its size and cannot be pressed again. */
export const Btn = ({ kind, children, onClick, disabled, type = 'button', icon, pressed, busy }: { kind?: Kind; children: ReactNode; onClick?: MouseEventHandler; disabled?: boolean; type?: 'button' | 'submit'; icon?: ReactNode; pressed?: boolean; busy?: boolean }) => (
  <Button type={type} onClick={onClick} disabled={disabled} loading={busy} aria-busy={busy || undefined} startIcon={icon} aria-pressed={pressed}
    variant={kind === 'primary' || pressed ? 'contained' : kind === 'quiet' ? 'text' : 'outlined'} color={kind === 'danger' ? 'error' : 'primary'}>{children}</Button>
)

/** An action on one line of a list. On a computer `short` shows only the icon, with its name when the mouse is on it. */
export const RowBtn = ({ label, icon, onClick, danger, short }: { label: string; icon: ReactNode; onClick: () => void; danger?: boolean; short?: boolean }) => (
  <Tooltip title={short ? label : ''}><Button className={short ? 'short' : undefined} variant="text" color={danger ? 'error' : 'primary'} startIcon={icon} aria-label={label} onClick={onClick}><span>{label}</span></Button></Tooltip>
)

/** A thin line at the top while lists are read in the background. CSS lets it come only when that takes longer than a moment. */
export const ReadLine = () => (useReading() ? <div className="read-line" aria-hidden="true"><i /></div> : null)

/** Reads the list again. The wheel turns only while the server is really asked. */
export const Refresh = ({ loading, at, onClick }: { loading: boolean; at: number; onClick: () => void }) => <>
  {at > 0 && <small className="fresh-at">Updated {new Date(at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}</small>}
  <Btn icon={<RefreshCw size={16} className={loading ? 'turning' : undefined} />} onClick={onClick}>Refresh</Btn>
</>

/** A list could not be read. What was read before stays on the screen below it. */
export const LoadError = ({ error, old, loading, retry }: { error: string; old: boolean; loading: boolean; retry: () => void }) => error ? (
  <div className={old ? 'note bad load-error' : 'empty load-error'} role="alert">
    {!old && <CircleAlert size={28} strokeWidth={1.5} aria-hidden="true" />}
    <p>{old ? `This list could not be refreshed, so it may be old. ${error}` : error}</p>
    <Btn busy={loading} onClick={retry}>Try again</Btn>
  </div>
) : null

export const Empty = ({ children, action }: { children: ReactNode; action?: ReactNode }) => <div className="empty"><Inbox size={28} strokeWidth={1.5} aria-hidden="true" /><p>{children}</p>{action}</div>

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

/** Closes the form or box that is around. A Form shows Cancel with it. */
const Closer = createContext<(() => void) | undefined>(undefined)

/** Heading, favourite star and actions of a page. What the page is for stands behind the (i). */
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
  const [info, setInfo] = useState(false)
  return (
    <div className="page">
      <div ref={host} className="form-slot" />
      <div className="page-content">
        <header className="page-head">
          <div className="page-title">
            <h1>{heading}</h1>
            {at && at !== START && <Tooltip title={star ? 'Remove from favourites' : 'Add to favourites'}><IconButton aria-label="Favourite" aria-pressed={star} onClick={() => toggleFavourite(pathname)}><Star size={18} fill={star ? 'currentColor' : 'none'} /></IconButton></Tooltip>}
            {about && <Tooltip title="About this page"><IconButton aria-label="About this page" aria-expanded={info} onClick={() => setInfo(!info)}><Info size={18} /></IconButton></Tooltip>}
          </div>
          {action && <div className="actions">{action}</div>}
        </header>
        {tabs.length > 1 && <nav className="page-tabs" aria-label={at!.page.tabs}>{tabs.map(p => <Link key={p.path} to={p.path} aria-current={p === at!.page ? 'page' : undefined}>{p.name}</Link>)}</nav>}
        {about && info && <p className="about">{about}</p>}
        {at?.page.reports?.some(id => shown(`/reports/${id}`)) && <div className="report-links">{at.page.reports!.map(id => <ReportLink key={id} id={id} query={id === 'step-pending' ? `?step=${encodeURIComponent(STEP_QUERY[pathname])}` : ''} />)}</div>}
        <Slot.Provider value={slot}>{children}</Slot.Provider>
      </div>
    </div>
  )
}

/** Where the list stood when a form was opened over it. */
const before = new WeakMap<HTMLElement, number>()

/** A form or a record. Inside a page it takes the place of the page. Outside a page, as in the vendor login, it is a dialog.
 * `small` is for a form with a few fields: a box over the page, so the list behind it stays in sight. */
export const FormView = ({ title, onClose, children, action, small, plain, mark }: { title: string; onClose: () => void; children: ReactNode; action?: ReactNode; small?: boolean; plain?: boolean; mark?: ReactNode }) => {
  const slot = useContext(Slot)
  const { pathname } = useLocation()
  const top = useRef<HTMLHeadingElement>(null)
  const inPage = !!slot && !small
  useEffect(() => { if (inPage) { top.current?.focus({ preventScroll: true }); window.scrollTo(0, 0) } }, [inPage, title])
  // Back in the list, the page stands where it was. A form that follows another one keeps the place of the first.
  useLayoutEffect(() => {
    if (!inPage) return
    if (!before.has(slot)) before.set(slot, window.scrollY)
    return () => queueMicrotask(() => { if (!slot.childElementCount) { window.scrollTo(0, before.get(slot) ?? 0); before.delete(slot) } })
  }, [inPage, slot])
  const close = async () => { if (await mayLeave(pathname)) { setDirty(pathname, false); onClose() } }
  if (!inPage) return <PopUp title={title} onClose={slot ? close : onClose}>{children}</PopUp>
  return createPortal(
    <section className="form-view" aria-label={title}>
      <header className="page-head">
        <div className="page-title"><IconButton aria-label="Back to the list" onClick={close}><ArrowLeft size={20} /></IconButton><h1 ref={top} tabIndex={-1}>{title}</h1>{mark}</div>
        {action && <div className="actions">{action}</div>}
      </header>
      <Slot.Provider value={null}><Closer.Provider value={close}>{plain ? children : <div className="panel form-panel">{children}</div>}</Closer.Provider></Slot.Provider>
    </section>, slot)
}

/** A box that closes is gone at once for the program. A dead picture of it fades out, so the eye can follow. */
const fadeOut = (box: HTMLElement | null) => () => {
  if (!box?.isConnected || matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const ghost = box.cloneNode(true) as HTMLElement
  ghost.inert = true; ghost.ariaHidden = 'true'; ghost.classList.add('ghost')
  // The box only changed hands and is still there, as it does when it opens: no picture then
  queueMicrotask(() => { if (box.isConnected) return; document.body.append(ghost); setTimeout(() => ghost.remove(), 150) })
}

export const PopUp = ({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean | 'most' }) => (
  <Dialog ref={fadeOut} open onClose={onClose} fullWidth maxWidth={wide === 'most' ? 'lg' : wide ? 'md' : 'sm'} aria-label={title}>
    <header className="popup-head"><h2>{title}</h2><IconButton aria-label="Close" onClick={onClose}><X size={20} /></IconButton></header>
    <Closer.Provider value={onClose}><div className="popup-body">{children}</div></Closer.Provider>
  </Dialog>
)

/** Fields that belong together, with a heading. */
export const Section = ({ title, children }: { title: string; children: ReactNode }) => <section className="form-section"><h2>{title}</h2><div>{children}</div></section>

export const ToastBox = () => {
  const now = useToast()
  const [last, setLast] = useState(now) // stays a moment longer, to fade out
  if (now && now !== last) setLast(now)
  useEffect(() => {
    if (now || !last) return
    const t = setTimeout(() => setLast(null), 180)
    return () => clearTimeout(t)
  }, [now, last])
  const toast = now ?? last
  return createPortal(<div className="toast-area" role="status" aria-live="polite">{toast && <p key={toast.id} className={`toast${toast.bad ? ' bad' : ''}${now ? '' : ' out'}`}>{toast.bad ? <CircleAlert size={18} /> : <CircleCheck size={18} />}<span>{toast.text}</span></p>}</div>, document.body)
}

/** `data-keep` marks what the user types here as unsaved work until it is saved. */
export const Form = ({ onSubmit, submit, children, disabled, busy, more }: { onSubmit: () => void; submit: string; children: ReactNode; disabled?: boolean; busy?: boolean; /** A second button, such as Save draft. */ more?: ReactNode }) => {
  const cancel = useContext(Closer)
  return (
    <form noValidate data-keep="" onSubmit={(e: FormEvent) => { e.preventDefault(); e.stopPropagation(); if (!busy) onSubmit() }}>
      {children}
      <div className="form-end">{cancel && <Btn onClick={cancel}>Cancel</Btn>}{more}<Btn type="submit" kind="primary" disabled={disabled} busy={busy}>{submit}</Btn></div>
    </form>
  )
}

/** `need`: it must be filled. `error`: what is wrong with it, shown in place of the hint. */
interface Told { label: string; hint?: ReactNode; need?: boolean; error?: string }
export const Field = ({ label, children, hint, need, error }: Told & { children: (id: string) => ReactNode }) => {
  const id = useId()
  return <div className={error ? 'field wrong' : 'field'}><label htmlFor={id}>{label}{need && <span className="need" title="Must be filled" aria-label="must be filled"> *</span>}</label>{children(id)}{error ? <small className="bad-text" id={`${id}-wrong`}>{error}</small> : hint && <small>{hint}</small>}</div>
}
/** Goes to the first field that has an error, after it was drawn. */
export const toWrong = () => setTimeout(() => [...document.querySelectorAll<HTMLElement>('.field.wrong :is(input, select, textarea)')].find(x => x.offsetParent)?.focus(), 50)
/** Errors by field, from the problems of a row. The first problem of a field counts. */
export const byField = (problems: { key?: string; text: string }[]): Record<string, string> => Object.fromEntries([...problems].reverse().flatMap(p => (p.key ? [[p.key, p.text]] : [])))

export const Text = ({ value, onChange, type = 'text', auto, suggest, max, ...told }: Told & { value: string; onChange: (v: string) => void; type?: string; auto?: boolean; suggest?: string[]; max?: string }) => (
  <Field {...told}>{id => <><OutlinedInput size="small" fullWidth id={id} type={type} error={!!told.error} autoFocus={auto} autoComplete="off" slotProps={{ input: { list: suggest && `${id}-list`, max, 'aria-describedby': told.error && `${id}-wrong` } }} value={value} onChange={e => onChange(e.target.value)} />{suggest && <datalist id={`${id}-list`}>{suggest.map(x => <option key={x} value={x} />)}</datalist>}</>}</Field>
)
export const Num = ({ value, onChange, unit, ...told }: Told & { value: string; onChange: (v: string) => void; unit?: string }) => (
  <Field {...told} label={unit ? `${told.label} (${unit})` : told.label}>{id => <OutlinedInput size="small" fullWidth id={id} type="number" error={!!told.error} slotProps={{ input: { inputMode: 'decimal', min: 0, step: 'any', 'aria-describedby': told.error && `${id}-wrong` } }} value={value} onChange={e => onChange(e.target.value)} />}</Field>
)
/** The phone's own list opens on a phone, so choosing is easy with one hand. */
export const Select = ({ value, onChange, options, blank = 'Select', ...told }: Told & { value: string; onChange: (v: string) => void; options: { id: string; name?: string }[]; blank?: string }) => (
  <Field {...told}>{id => (
    <NativeSelect fullWidth error={!!told.error} className={value ? '' : 'unset'} input={<OutlinedInput size="small" />} inputProps={{ id, 'aria-describedby': told.error && `${id}-wrong` }} value={value} onChange={e => onChange(e.target.value)}>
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

/** Where something stands on its way, from top to bottom. */
export interface StepDef { name: string; state: 'done' | 'next' | 'later' | 'bad'; more?: ReactNode }
export const Steps = ({ steps }: { steps: StepDef[] }) => <ol className="steps-way">{steps.map(x => <li key={x.name} className={x.state} aria-current={x.state === 'next' ? 'step' : undefined}><b>{x.name}</b>{x.more && <small>{x.more}</small>}</li>)}</ol>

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
