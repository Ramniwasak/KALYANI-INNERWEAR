import { useEffect, useState } from 'react'
import { say } from '../api/store'
import { Btn, Facts, Form, Num, plural, PopUp } from '../components/kit'
import { TextWait } from '../components/wait'
import { ApiError, api, why } from './server'

interface Report {
  since: number; cpu: number; calls: { call: string; count: number; ms: number; most: number; questions: number; sqlMs: number; errors: number; same: number }[]; slow: { sql: string; ms: number; on: number }[]; mysql: { name: string; value: string }[]
  chat: { people: number; lines: number; sent: number; ms: number | null; messages: number }; documents: { count: number; bytes: number; checking: number }; cleanup: { on: string; orders: number; messages: number; files: number; failed: number } | null
}
const when = (t: string | number) => new Date(t).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })

/** After how many days the chat of a completed PO is deleted, and how fast the software is. Only for the main admin. */
export const ChatSettings = ({ onClose }: { onClose: () => void }) => {
  const [now, setNow] = useState<{ days: number; normal: number; waiting: number }>()
  const [days, setDays] = useState('')
  const [asked, setAsked] = useState<{ waiting: number; soon: number }>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { api<NonNullable<typeof now>>('chat/settings').then(x => { setNow(x); setDays(String(x.days)) }, e => setError(e instanceof ApiError && e.status === 404 ? 'This needs the newest version. Close the black window, start Kalyani again and type y.' : why(e))) }, [])
  const put = async (look: boolean) => {
    setBusy(true); setError('')
    try {
      const got = await api<{ waiting: number; soon: number }>('chat/settings', 'PUT', { days: Number(days), look })
      if (look && got.soon && Number(days) < now!.days) setAsked(got)
      else if (look) return await put(false)
      else { say(`Chats are deleted ${days} days after the PO is completed`); onClose() }
    } catch (e) { setError(why(e)) }
    setBusy(false)
  }
  return <PopUp wide title="Chat settings" onClose={onClose}>
    {error && <p className="note bad" role="alert">{error}</p>}
    {!now && !error && <TextWait lines={4} />}
    {now && <Form submit={asked ? 'Yes, change it' : 'Save'} busy={busy} disabled={Number(days) === now.days} onSubmit={() => put(!asked)}>
      <p>When a PO is completed, its chat can only be read. After these days the chat and its chat files are deleted by itself. Invoices, quotations, other documents and decisions that were kept stay.</p>
      <Num label="Delete the chat after" unit="days" value={days} onChange={v => { setDays(v); setAsked(undefined) }} hint={`Normal is ${now.normal}. From 7 to 3650. ${plural(now.waiting, 'chat waits', 'chats wait')} for the deletion now.`} />
      {asked && <p className="note" role="alert"><b>{plural(asked.soon, 'chat', 'chats')}</b> of {asked.waiting} would be deleted within 7 days. None is deleted today. Change it?</p>}
    </Form>}
    <Speed />
  </PopUp>
}

const Speed = () => {
  const [r, setR] = useState<Report>()
  const [busy, setBusy] = useState(false)
  const read = async () => { setBusy(true); try { setR(await api<Report>('chat/report')) } catch (e) { say(why(e), true) } setBusy(false) }
  return <section className="speed"><h2>Speed of the software</h2>
    {!r ? <><p className="hint">Shows how long each call takes and how much it asks the database.</p><Btn busy={busy} onClick={read}>Show report</Btn></> : <>
      <Facts facts={[['Counted since', when(r.since * 1000)], ['Processor of this program', `${r.cpu}%`], ['People online', r.chat.people], ['Open screens', r.chat.lines], ['Messages in the database', r.chat.messages.toLocaleString('en-IN')], ['A message arrives after', r.chat.ms === null ? 'None sent yet' : `${r.chat.ms} ms`],
        ['Documents', `${r.documents.count}, ${(r.documents.bytes / 1024 / 1024).toFixed(1)} MB`], ['Last deletion of chats', r.cleanup ? `${when(r.cleanup.on)}: ${r.cleanup.orders} POs, ${r.cleanup.messages} messages, ${r.cleanup.failed} failed` : 'Not since the start'], ...r.mysql.map(m => [`MySQL: ${m.name}`, Number(m.value).toLocaleString('en-IN')] as [string, string])]} />
      <div className="table-wrap"><table><thead><tr><th>Call</th><th className="num">Times</th><th className="num">Average ms</th><th className="num">Longest ms</th><th className="num">SQL questions</th><th className="num">SQL ms</th><th className="num">Nothing new</th><th className="num">Errors</th></tr></thead>
        <tbody>{r.calls.map(c => <tr key={c.call}><td data-label="Call">{c.call}</td>{[c.count, c.ms, c.most, c.questions, c.sqlMs, c.same, c.errors].map((n, i) => <td key={i} className="num" data-label={['Times', 'Average ms', 'Longest ms', 'SQL questions', 'SQL ms', 'Nothing new', 'Errors'][i]}>{n.toLocaleString('en-IN')}</td>)}</tr>)}</tbody></table></div>
      <h3>Slow questions to the database (over 300 ms)</h3>
      {r.slow.length ? <ul>{r.slow.map((x, i) => <li key={i}><b>{x.ms} ms</b> <small>{x.sql}</small></li>)}</ul> : <p className="hint">None since the start.</p>}
      <div className="form-end"><Btn busy={busy} onClick={read}>Refresh</Btn></div>
    </>}
  </section>
}
