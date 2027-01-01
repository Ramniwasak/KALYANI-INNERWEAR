import { useState } from 'react'
import { readRoom, type RoomHead } from '../../api/chat'
import { say } from '../../api/store'
import { Check, Form, PopUp, Select, Text } from '../../components/kit'
import { api, why } from '../../login/server'

/** What the store cannot know: an open dispute, goods that will be replaced, and a legal hold. All keep the chat. */
export const MarkPo = ({ head, onClose }: { head: RoomHead; onClose: () => void }) => {
  const [issue, setIssue] = useState(head.issue ?? '')
  const [hold, setHold] = useState(!!head.hold)
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const needs = issue && issue !== head.issue || hold !== !!head.hold
  const save = async () => {
    if (needs && !note.trim()) return setError('Write the reason')
    setBusy(true)
    try {
      await api('chat/mark', 'POST', { order: head.order, note, ...(issue !== head.issue && { issue }), ...(hold !== !!head.hold && { hold }) })
      say('Saved'); readRoom(); onClose()
    } catch (e) { say(why(e), true); setBusy(false) }
  }
  return <PopUp title={`Dispute or hold, ${head.order}`} onClose={onClose}><Form submit="Save" busy={busy} onSubmit={save}>
    <p>The PO is not completed while something is open here, so its chat stays and can be written in.</p>
    {head.mayMark && <Select label="What is open" blank="Nothing" value={issue} onChange={setIssue} options={['Dispute pending', 'Replacement pending'].map(id => ({ id, name: id }))} />}
    {head.mayHold && <Check checked={hold} onChange={setHold}>Legal hold: never delete this chat</Check>}
    <Text label="Reason" need={!!needs} value={note} onChange={setNote} error={error} />
  </Form></PopUp>
}
