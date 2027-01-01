import { MessageCircle, Pencil, Plus, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { say } from '../../api/store'
import { DataTable } from '../../components/DataTable'
import { Btn, FormView, Loading, Page, plural, PopUp, RowBtn, showNum, Status, Steps, useParam, type StepDef } from '../../components/kit'
import { balanceOf, inParts, qtyByUnit, showMoney, withColour, type Po, type PoLists, type PoStatus, type VendorStatus } from '../../domain/po'
import { usePerson } from '../../login/Gate'
import { api, why, type Same } from '../../login/server'
import { can } from '../../navigation/modules'
import { PoForm } from './po-form'
import { SharePo } from './po-share'
import { PoSheet, PrintPo } from './po-sheet'

const TONE: Record<PoStatus, 'wait' | 'plain' | 'good' | 'bad'> = { 'Needs approval': 'wait', Approved: 'plain', Sent: 'good', Destroyed: 'bad' }
const VENDOR_TONE: Record<VendorStatus, 'wait' | 'plain' | 'good' | 'bad'> = { '': 'wait', Accept: 'plain', Process: 'plain', Done: 'good', Dispatch: 'good', Reject: 'bad' }
/** The vendor sees a PO from its approval on. */
const atVendor = (o: Po) => o.status === 'Approved' || o.status === 'Sent'
const vendorText = (o: Po) => (!atVendor(o) ? '' : `${o.vendorStatus || 'No answer yet'}${inParts(o.lines) ? ', part sent' : ''}`)
const may = (right: 'add' | 'update' | 'delete' | 'admin') => can('/po', right)
/** Only a PO that waits for its approval can be changed. After a first approval its number must stay, so it cannot be deleted. */
const mayUpdate = (o: Po) => may('update') && o.status === 'Needs approval'
/** Only an approved PO goes to a vendor. */
const mayShare = (o: Po) => (may('add') || may('update')) && (o.status === 'Approved' || o.status === 'Sent')
const mayDelete = (o: Po) => may('delete') && o.status === 'Needs approval' && !o.approvedOn

type Step = 'approve' | 'send' | 'destroy' | 'takeBack' | 'delete'
const ASK: Partial<Record<Step, { title: string; text: string; yes: string }>> = {
  destroy: { title: 'Destroy', text: 'The PO stays in the list as Destroyed, and its number is not used again. An admin can take it back.', yes: 'Destroy PO' },
  delete: { title: 'Delete', text: 'It is removed from the database and cannot be brought back. The next PO may get its number.', yes: 'Delete PO' },
  takeBack: { title: 'Take back', text: 'The PO needs approval again, and can be changed. It goes away from the vendor login, and the status and sent quantities of the vendor are cleared.', yes: 'Take back' },
}
const DONE: Record<Step, string> = { approve: 'is approved', send: 'is marked as sent', destroy: 'is destroyed', takeBack: 'needs approval again', delete: 'is deleted' }

export const PurchaseOrders = () => {
  usePerson() // the buttons follow the rights of the person
  const [open, setOpen] = useParam('open')
  const [data, setData] = useState<{ orders: Po[]; lists: PoLists | null; pricesWaiting: number }>()
  const [error, setError] = useState('')
  const [asking, setAsking] = useState<{ step: Step; o: Po }>()
  const [sharing, setSharing] = useState<'' | 'button' | 'approved'>('')
  const tag = useRef('') // of the list on the screen
  const load = useCallback(async () => {
    try {
      const got = await api<{ orders: Po[]; lists: PoLists | null; pricesWaiting: number; tag?: string } | Same>(`orders${tag.current && `?have=${tag.current}`}`)
      if (!('same' in got)) { tag.current = got.tag ?? ''; setData(got) }
      setError('')
    } catch (e) { setError(why(e)) }
  }, [])
  // Runs again each time the page is looked at, so what others saved is there.
  useEffect(() => {
    load()
    // A vendor answers at any time, so the status shows within a minute. Without a change only a few letters are sent
    const again = () => { if (!document.hidden) load() }
    const timer = setInterval(again, 60_000)
    document.addEventListener('visibilitychange', again)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', again) }
  }, [load])

  const orders = data?.orders ?? [], lists = data?.lists
  const editing = open.startsWith('edit:') ? orders.find(o => o.id === open.slice(5)) : undefined
  const current = orders.find(o => o.id === open)
  const vendor = lists?.vendors.find(v => v.id === current?.vendor)
  const step = async (o: Po, what: Step) => {
    await api(`orders/${what}`, 'POST', { id: o.id, savedOn: o.savedOn })
    say(`${o.id} ${DONE[what]}`)
    if (what === 'delete') setOpen('')
    await load()
    if (what === 'approve') setSharing('approved') // the PO goes to the vendor at once
  }
  const go = (o: Po, what: Step) => { if (ASK[what]) setAsking({ step: what, o }); else step(o, what).catch(e => { say(why(e), true); load() }) }

  const newPo = <Btn kind="primary" icon={<Plus size={18} />} onClick={() => setOpen('new')}>New PO</Btn>
  return (
    <Page about="Make the PO here. An admin approves it, then it is sent to the vendor." action={may('add') && lists && newPo}>
      {error && <p className="note bad" role="alert">{error}</p>}
      {!!data?.pricesWaiting && <p className="note">{plural(data.pricesWaiting, 'new vendor price waits', 'new vendor prices wait')} for your answer. <Link to="/vendor-price">Open Vendor prices</Link></p>}
      {!data && !error && <Loading />}
      {data && <DataTable tick quick="Status" first={may('add') && lists && newPo} name="Purchase order" rows={orders} id={o => o.id} empty="No PO yet." onOpen={o => setOpen(o.id)}
        action={orders.some(o => mayUpdate(o) || mayDelete(o)) ? o => <>
          {mayUpdate(o) && <RowBtn label="Update" icon={<Pencil size={16} />} onClick={() => setOpen(`edit:${o.id}`)} />}
          {mayDelete(o) && <RowBtn short danger label="Delete" icon={<Trash2 size={16} />} onClick={() => go(o, 'delete')} />}
        </> : undefined}
        cols={[
          { label: 'Order No', val: o => o.id }, { label: 'Order Date', val: o => o.date, date: true }, { label: 'Party Name', val: o => o.vendorName, filter: true }, { label: 'Status', filter: true, order: Object.keys(TONE), val: o => o.status, cell: o => <Status tone={TONE[o.status]}>{o.status}</Status> },
          { label: 'Items', val: o => o.lines.map(l => withColour(l.itemName, l.colour)).join(', '), cell: o => <>{o.lines.slice(0, 3).map((l, i) => <div key={i}>{withColour(l.itemName, l.colour)}</div>)}{o.lines.length > 3 && <small>and {o.lines.length - 3} more</small>}</> },
          { label: 'Total Qty', num: true, val: o => qtyByUnit(o.lines) }, { label: 'Net Total', num: true, val: o => Number(o.netTotal), cell: o => showMoney(o.netTotal) },
          { label: 'Delivery Date', val: o => o.delivery },
          { label: 'Vendor status', filter: true, val: vendorText, cell: o => (vendorText(o) ? <Status tone={VENDOR_TONE[o.vendorStatus]}>{vendorText(o)}</Status> : null) },
          { label: 'User Name', filter: true, val: o => o.madeBy },
        ]} />}
      {lists && (open === 'new' && may('add') || editing && mayUpdate(editing)) && <PoForm key={open} order={editing} orders={orders} lists={lists} onClose={() => setOpen('')} onDone={o => { tag.current = ''; setData(d => d && { ...d, orders: [o, ...d.orders.filter(x => x.id !== o.id)] }); setOpen(o.id); load() }} />}
      {current && <FormView plain title={current.id} onClose={() => setOpen('')} mark={<Status tone={TONE[current.status]}>{current.status}</Status>} action={<>
        <PrintPo o={current} />
        {mayUpdate(current) && <Btn icon={<Pencil size={16} />} onClick={() => setOpen(`edit:${current.id}`)}>Update</Btn>}
        {may('admin') && current.status === 'Needs approval' && <Btn kind="primary" onClick={() => go(current, 'approve')}>Approve and send</Btn>}
        {mayShare(current) && <Btn kind="primary" icon={<MessageCircle size={16} />} onClick={() => setSharing('button')}>Send to vendor</Btn>}
      </>}>
        <div className="record">
          <div className="panel"><PoSheet o={current} /></div>
          <aside aria-label="Status of the PO">
            <section className="panel"><h2>Progress</h2><Steps steps={wayOf(current)} />
              {current.status === 'Needs approval' && <p className="hint">{may('admin') ? 'Check it, then approve it. It then goes to the Gmail of the vendor at once, and the WhatsApp message opens.' : 'An admin has to approve it.'}</p>}
              {current.status === 'Approved' && <p className="hint">The vendor sees it in the vendor login now. Press Send to vendor for Gmail and WhatsApp.</p>}
            </section>
            {atVendor(current) && <VendorPart o={current} />}
            {(mayDelete(current) || may('update') && current.status === 'Approved' || may('admin')) && <section className="panel other-steps"><h2>Other steps</h2>
              {may('update') && current.status === 'Approved' && <Btn onClick={() => go(current, 'send')}>Mark as sent</Btn>}
              {may('admin') && current.status !== 'Needs approval' && <Btn onClick={() => go(current, 'takeBack')}>Take back</Btn>}
              {may('admin') && (current.status === 'Needs approval' || current.status === 'Approved') && <Btn kind="danger" onClick={() => go(current, 'destroy')}>Destroy</Btn>}
              {mayDelete(current) && <Btn kind="danger" onClick={() => go(current, 'delete')}>Delete</Btn>}
            </section>}
          </aside>
        </div>
      </FormView>}
      {current && sharing && mayShare(current) && <SharePo o={current} phone={vendor?.phone ?? ''} email={vendor?.email ?? ''} auto={sharing === 'approved'} onMailed={load} onClose={() => setSharing('')}
        onSent={may('update') && current.status === 'Approved' ? () => { setSharing(''); go(current, 'send') } : undefined} />}
      {asking && <Ask {...ASK[asking.step]!} id={asking.o.id} onClose={() => setAsking(undefined)} onYes={() => step(asking.o, asking.step)} />}
    </Page>
  )
}

const VENDOR_STEPS: VendorStatus[] = ['Accept', 'Process', 'Done', 'Dispatch']
/** The way of a PO, first here and then at the vendor. */
const wayOf = (o: Po): StepDef[] => {
  const made: StepDef = { name: 'Made', state: 'done', more: `by ${o.madeBy}` }
  if (o.status === 'Destroyed') return [made, { name: 'Destroyed', state: 'bad' }]
  const at = VENDOR_STEPS.indexOf(o.vendorStatus), approved = atVendor(o), sent = o.status === 'Sent'
  return [made,
    { name: 'Approved', state: approved ? 'done' : 'next', more: approved && o.approvedBy && `by ${o.approvedBy}` },
    { name: 'Sent to vendor', state: sent ? 'done' : approved ? 'next' : 'later' },
    ...(o.vendorStatus === 'Reject' ? [{ name: 'Rejected by vendor', state: 'bad' as const }]
      : VENDOR_STEPS.map((name, i): StepDef => ({ name: `Vendor: ${name}`, state: i <= at ? 'done' : sent && i === at + 1 ? 'next' : 'later' })))]
}

/** What the vendor said in the vendor login. It is only information: stock changes only at your own gate entry and QC. */
const VendorPart = ({ o }: { o: Po }) => (
  <section className="panel vendor-part" aria-label="Vendor status">
    <h2>Vendor</h2>
    <p><Status tone={VENDOR_TONE[o.vendorStatus]}>{vendorText(o)}</Status></p>
    {o.vendorStatusOn && <p className="hint">{new Date(o.vendorStatusOn).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}{o.vendorStatusBy && `, by ${o.vendorStatusBy}`}</p>}
    {o.vendorNote && <p>Reason: {o.vendorNote}</p>}
    {o.vendorStatus === 'Reject' && <p className="hint">An admin can press Take back, and then the PO can be changed or given to another vendor.</p>}
    {o.lines.some(l => Number(l.dispatched) > 0) && <ul>{o.lines.map((l, i) => <li key={i}>{withColour(l.itemName, l.colour)}: sent {showNum(Number(l.dispatched))} of {showNum(Number(l.qty))} {l.unit}, balance {showNum(Number(balanceOf(l)))} {l.unit}</li>)}</ul>}
  </section>
)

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
