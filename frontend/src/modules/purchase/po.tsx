import { Pencil, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { say } from '../../api/store'
import { DataTable } from '../../components/DataTable'
import { Btn, FormView, Page, PopUp, Status, useParam } from '../../components/kit'
import { qtyByUnit, showMoney, type Po, type PoLists, type PoStatus } from '../../domain/po'
import { usePerson } from '../../login/Gate'
import { api, why } from '../../login/server'
import { can } from '../../navigation/modules'
import { PoForm } from './po-form'
import { PoSheet, PrintPo } from './po-sheet'

const TONE: Record<PoStatus, 'wait' | 'plain' | 'good' | 'bad'> = { 'Needs approval': 'wait', Approved: 'plain', Sent: 'good', Destroyed: 'bad' }
const may = (right: 'add' | 'update' | 'delete' | 'admin') => can('/po', right)
/** Only a PO that waits for its approval can be changed. After a first approval its number must stay, so it cannot be deleted. */
const mayUpdate = (o: Po) => may('update') && o.status === 'Needs approval'
const mayDelete = (o: Po) => may('delete') && o.status === 'Needs approval' && !o.approvedOn

type Step = 'approve' | 'send' | 'destroy' | 'takeBack' | 'delete'
const ASK: Partial<Record<Step, { title: string; text: string; yes: string }>> = {
  destroy: { title: 'Destroy', text: 'The PO stays in the list as Destroyed, and its number is not used again. An admin can take it back.', yes: 'Destroy PO' },
  delete: { title: 'Delete', text: 'It is removed from the database and cannot be brought back. The next PO may get its number.', yes: 'Delete PO' },
  takeBack: { title: 'Take back', text: 'The PO needs approval again, and can be changed. Was it sent already? Then tell the vendor.', yes: 'Take back' },
}
const DONE: Record<Step, string> = { approve: 'is approved', send: 'is marked as sent', destroy: 'is destroyed', takeBack: 'needs approval again', delete: 'is deleted' }

export const PurchaseOrders = () => {
  usePerson() // the buttons follow the rights of the person
  const [open, setOpen] = useParam('open')
  const [data, setData] = useState<{ orders: Po[]; lists: PoLists | null }>()
  const [error, setError] = useState('')
  const [asking, setAsking] = useState<{ step: Step; o: Po }>()
  const load = useCallback(async () => { try { setData(await api('orders')); setError('') } catch (e) { setError(why(e)) } }, [])
  // Runs again each time the page is looked at, so what others saved is there.
  useEffect(() => { load() }, [load])

  const orders = data?.orders ?? [], lists = data?.lists
  const editing = open.startsWith('edit:') ? orders.find(o => o.id === open.slice(5)) : undefined
  const current = orders.find(o => o.id === open)
  const step = async (o: Po, what: Step) => {
    await api(`orders/${what}`, 'POST', { id: o.id, savedOn: o.savedOn })
    say(`${o.id} ${DONE[what]}`)
    if (what === 'delete') setOpen('')
    await load()
  }
  const go = (o: Po, what: Step) => { if (ASK[what]) setAsking({ step: what, o }); else step(o, what).catch(e => { say(why(e), true); load() }) }

  return (
    <Page about="Make the PO here. An admin approves it, then it is sent to the vendor." action={may('add') && lists && <Btn kind="primary" onClick={() => setOpen('new')}>New PO</Btn>}>
      {error && <p className="note bad" role="alert">{error}</p>}
      {data && <DataTable name="Purchase order" rows={orders} id={o => o.id} empty="No PO yet." onOpen={o => setOpen(o.id)}
        action={orders.some(o => mayUpdate(o) || mayDelete(o)) ? o => <>
          {mayUpdate(o) && <Btn icon={<Pencil size={16} />} onClick={() => setOpen(`edit:${o.id}`)}>Update</Btn>}
          {mayDelete(o) && <Btn kind="danger" icon={<Trash2 size={16} />} onClick={() => go(o, 'delete')}>Delete</Btn>}
        </> : undefined}
        cols={[
          { label: 'Order No', val: o => o.id }, { label: 'Order Date', val: o => o.date, date: true }, { label: 'Party Name', val: o => o.vendorName, filter: true },
          { label: 'Items', val: o => o.lines.map(l => l.itemName).join(', '), cell: o => <>{o.lines.slice(0, 3).map((l, i) => <div key={i}>{l.itemName}</div>)}{o.lines.length > 3 && <small>and {o.lines.length - 3} more</small>}</> },
          { label: 'Total Qty', num: true, val: o => qtyByUnit(o.lines) }, { label: 'Net Total', num: true, val: o => Number(o.netTotal), cell: o => showMoney(o.netTotal) },
          { label: 'Delivery Date', val: o => o.delivery }, { label: 'Status', filter: true, val: o => o.status, cell: o => <Status tone={TONE[o.status]}>{o.status}</Status> },
          { label: 'User Name', filter: true, val: o => o.madeBy },
        ]} />}
      {lists && (open === 'new' && may('add') || editing && mayUpdate(editing)) && <PoForm key={open} order={editing} orders={orders} lists={lists} onClose={() => setOpen('')} onDone={o => { setData(d => d && { ...d, orders: [o, ...d.orders.filter(x => x.id !== o.id)] }); setOpen(o.id); load() }} />}
      {current && <FormView title={current.id} onClose={() => setOpen('')} action={<PrintPo o={current} />}>
        <div className="po-status"><Status tone={TONE[current.status]}>{current.status}</Status><span className="hint">{{
          'Needs approval': may('admin') ? 'Check it, then approve it.' : 'An admin has to approve it.', Approved: 'Print it and send it to the vendor, then press Mark as sent.', Sent: '', Destroyed: '',
        }[current.status]}</span></div>
        <PoSheet o={current} />
        <div className="form-end">
          {mayDelete(current) && <Btn kind="danger" onClick={() => go(current, 'delete')}>Delete</Btn>}
          {may('admin') && (current.status === 'Needs approval' || current.status === 'Approved') && <Btn kind="danger" onClick={() => go(current, 'destroy')}>Destroy</Btn>}
          {may('admin') && current.status !== 'Needs approval' && <Btn onClick={() => go(current, 'takeBack')}>Take back</Btn>}
          {mayUpdate(current) && <Btn onClick={() => setOpen(`edit:${current.id}`)}>Update</Btn>}
          {may('admin') && current.status === 'Needs approval' && <Btn kind="primary" onClick={() => go(current, 'approve')}>Approve</Btn>}
          {may('update') && current.status === 'Approved' && <Btn kind="primary" onClick={() => go(current, 'send')}>Mark as sent</Btn>}
        </div>
      </FormView>}
      {asking && <Ask {...ASK[asking.step]!} id={asking.o.id} onClose={() => setAsking(undefined)} onYes={() => step(asking.o, asking.step)} />}
    </Page>
  )
}

const Ask = ({ title, text, yes, id, onYes, onClose }: { title: string; text: string; yes: string; id: string; onYes: () => Promise<void>; onClose: () => void }) => {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const go = async () => { setBusy(true); setError(''); try { await onYes(); onClose() } catch (e) { setError(why(e)); setBusy(false) } }
  return (
    <PopUp title={`${title} ${id}?`} onClose={onClose}>
      <p>{text}</p>
      {error && <p className="note bad" role="alert">{error}</p>}
      <div className="form-end"><Btn onClick={onClose}>Cancel</Btn><Btn kind="danger" disabled={busy} onClick={go}>{busy ? 'Please wait…' : yes}</Btn></div>
    </PopUp>
  )
}
