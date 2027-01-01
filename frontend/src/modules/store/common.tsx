import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useLive } from '../../api/live'
import { say, saved } from '../../api/store'
import { Btn, Form, PopUp, Status, Text } from '../../components/kit'
import { TextWait } from '../../components/wait'
import { itemName, showQty, type ItemInfo } from '../../domain/store'
import { usePerson } from '../../login/Gate'
import { api, why } from '../../login/server'
import { can, type Right } from '../../navigation/modules'

export type Tone = 'wait' | 'good' | 'bad' | 'plain'
const TONES: Record<string, Tone> = {
  'At gate': 'wait', Received: 'plain', Completed: 'good', Cancelled: 'bad', Draft: 'wait', 'QC pending': 'wait', 'Partly checked': 'plain', Pending: 'wait', Submitted: 'plain', Approved: 'good', Reversed: 'bad',
  'Needs approval': 'wait', Issued: 'wait', 'Not received': 'wait', 'Part received': 'plain',
}
export const Mark = ({ status }: { status: string }) => <Status tone={TONES[status] ?? 'plain'}>{status}</Status>

/** The list of one page of the store, and its steps. Somebody else may work at the same time: the server tells when it changed, and without that line it is asked again every 20 seconds. */
export const useStorePage = <T,>(page: string) => {
  usePerson() // the buttons follow the rights of the person
  const [all, setAll] = useState(false)
  const live = useLive<T & { older?: boolean }>(`store/${page}${all ? '?all=1' : ''}`, 20_000)
  const [busy, setBusy] = useState('')
  const running = useRef(false)
  /** Gives the number of the document, or nothing when the server refused it. */
  const act = async (step: string, body: object, done: (id: string) => string): Promise<string> => {
    if (running.current) return ''
    running.current = true; setBusy(step)
    try {
      const { id } = await api<{ id: string }>(`store/${page}/${step}`, 'POST', body)
      say(done(id)); saved()
      await live.reload()
      return id
    } catch (e) { say(why(e), true); live.reload(); return '' } finally { running.current = false; setBusy('') }
  }
  /** The server leaves out what was finished more than a year ago, so the list opens fast. */
  const older = live.data?.older ? <p className="hint">Only the last 12 months, and all that is not finished. <Btn kind="quiet" onClick={() => setAll(true)}>Show older</Btn></p> : null
  return { ...live, older, busy, act, may: (right: Right) => can(`/store/${page}`, right) }
}
export type Act = ReturnType<typeof useStorePage>['act']

/** One key for one open form. The server saves a form with the same key only once. */
export const useFormKey = () => useState(() => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`)[0]

export const ItemCell = ({ i }: { i: ItemInfo }) => <>{itemName(i)}<small>{[i.item, i.technicalName, i.itemType].filter(Boolean).join(' · ')}</small></>
/** 900 KG */
export const Qty = ({ n, unit }: { n: string | number; unit: string }) => <span className="nowrap">{showQty(n)} {unit}</span>

const when = (on: string) => new Date(on).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
export const showWhen = when
/** Who did what with a document. `at` changes when the document does, and then it is read again. */
export const Trail = ({ id, at }: { id: string; at: string }) => {
  const [list, setList] = useState<{ what: string; note: string; by: string; on: string }[]>()
  const [error, setError] = useState('')
  useEffect(() => {
    let here = true
    api<{ history: NonNullable<typeof list> }>(`store/history?id=${encodeURIComponent(id)}`).then(a => { if (here) { setList(a.history); setError('') } }, e => { if (here) setError(why(e)) })
    return () => { here = false }
  }, [id, at])
  return <section className="panel trail"><h2>History</h2>
    {error ? <p className="bad-text">{error}</p> : !list ? <TextWait lines={2} /> : !list.length ? <p className="hint">No history was kept yet.</p> : <ol>{list.map((h, n) => <li key={n}><b>{h.what}</b><small>{h.by}, {when(h.on)}</small>{h.note && <small>{h.note}</small>}</li>)}</ol>}
  </section>
}

/** Takes a step back. The reason stays in the history. */
export const WithReason = ({ title, text, yes, onYes, onClose }: { title: string; text: ReactNode; yes: string; onYes: (reason: string) => Promise<string>; onClose: () => void }) => {
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const go = async () => {
    if (!reason.trim()) return setError('Write the reason')
    setBusy(true)
    if (await onYes(reason)) onClose(); else setBusy(false)
  }
  return <PopUp title={title} onClose={onClose}><Form submit={yes} busy={busy} onSubmit={go}><p>{text}</p><Text label="Reason" need auto value={reason} onChange={setReason} error={error} /></Form></PopUp>
}
export const CancelDoc = ({ id, savedOn, act, text, onClose }: { id: string; savedOn: string; act: Act; text: string; onClose: () => void }) => (
  <WithReason title={`Cancel ${id}?`} yes="Cancel document" text={text} onClose={onClose} onYes={reason => act('cancel', { id, savedOn, reason }, x => `${x} is cancelled`)} />
)

/** A record: what it is at the left, where it stands and who did what at the right. */
export const Record = ({ children, side }: { children: ReactNode; side: ReactNode }) => <div className="record"><div className="store-record">{children}</div><aside>{side}</aside></div>
export const Other = ({ children }: { children: ReactNode }) => <section className="panel other-steps"><h2>Other steps</h2>{children}</section>
export const CancelBtn = ({ onClick }: { onClick: () => void }) => <Btn kind="danger" onClick={onClick}>Cancel document</Btn>
