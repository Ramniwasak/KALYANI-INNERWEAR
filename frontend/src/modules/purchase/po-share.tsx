import { Download, Mail, MessageCircle } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { say } from '../../api/store'
import { Btn, PopUp } from '../../components/kit'
import { poFileName, poMessage, type Po } from '../../domain/po'
import { api, why } from '../../login/server'
import { makeCopy, PAGE_WIDTH, type PoCopy } from './po-copy'
import { PoSheet } from './po-sheet'

const PHONE = /Android|iPhone|iPad/i.test(navigator.userAgent)

const savePdf = (pdf: File) => {
  const a = document.createElement('a'), url = URL.createObjectURL(pdf)
  a.href = url; a.download = pdf.name; a.click()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

const base64 = (file: File) => new Promise<string>((ok, no) => {
  const r = new FileReader()
  r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = () => no(r.error)
  r.readAsDataURL(file)
})

/** Draws the copy as soon as the pop-up is there, before a button is pressed: the browser lets a page share or copy only right after a press. */
const CopyMaker = ({ o, onCopy, onError }: { o: Po; onCopy: (c: PoCopy) => void; onError: (text: string) => void }) => {
  const sheet = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let here = true
    makeCopy(sheet.current!, poFileName(o)).then(c => { if (here) onCopy(c) }, e => {
      console.error(e)
      if (here) onError('The PO copy could not be made. It was not mailed. You can still send the message on WhatsApp, and use Print to save the PO as a PDF.')
    })
    return () => { here = false }
  }, [o, onCopy, onError])
  return <div className="po-copy" aria-hidden="true"><div ref={sheet} style={{ width: PAGE_WIDTH }}><PoSheet o={o} /></div></div>
}

/**
 * Sends the PO to the vendor by Gmail and on WhatsApp. The mail goes from the Gmail of the company, by itself right after
 * the approval (`auto`) and else with a button.
 *
 * WhatsApp is the one of the person who uses the software. A WhatsApp link can carry only text, so the copy
 * goes along in another way: on a phone through its share menu, on a computer as a picture to paste into the chat.
 * The software cannot see whether it was sent.
 */
export const SharePo = ({ o: given, phone, email, auto, onMailed, onSent, onClose }: { o: Po; phone: string; email: string; auto: boolean; onMailed: () => void; onSent?: () => void; onClose: () => void }) => {
  const [o] = useState(given) // the mail changes the status, and the copy need not be drawn again for that
  const [mail, setMail] = useState<{ state: '' | 'busy' | 'sent' | 'bad'; text?: string }>({ state: '' })
  const mailed = useRef(!auto || !email)
  const [copy, setCopy] = useState<PoCopy>()
  const [error, setError] = useState('')
  const [opened, setOpened] = useState(false)
  const text = poMessage(o)
  const sendMail = useCallback(async (pdf: File) => {
    setMail({ state: 'busy' })
    try {
      const { sent } = await api<{ sent: string }>('orders/mail', 'POST', { id: given.id, savedOn: given.savedOn, pdf: await base64(pdf) })
      setMail({ state: 'sent', text: sent })
      onMailed()
    } catch (e) { setMail({ state: 'bad', text: why(e) }) }
  }, [given.id, given.savedOn, onMailed])
  useEffect(() => {
    if (!copy || mailed.current) return
    mailed.current = true // once only
    sendMail(copy.pdf)
  }, [copy, sendMail])
  const share = PHONE && !!copy && !!navigator.canShare?.({ files: [copy.pdf] })
  const paste = !PHONE && !!copy?.picture && 'ClipboardItem' in window && !!navigator.clipboard?.write

  const chat = () => { window.open(`https://wa.me/${phone && `91${phone}`}?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer'); setOpened(true) }
  const open = async () => {
    if (paste) {
      try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': copy!.picture! })]) } catch {
        savePdf(copy!.pdf)
        say('The picture could not be copied, so the PDF is in Downloads. Attach it in the chat.', true)
      }
    } else if (copy) savePdf(copy.pdf)
    chat()
  }
  const send = async () => {
    try { await navigator.share({ files: [copy!.pdf], text }); setOpened(true) } catch (e) { if ((e as Error).name !== 'AbortError') say('Sharing did not work. Press Save PDF and attach it in WhatsApp.', true) }
  }
  const who = phone ? <>the chat with <b>{o.vendorName}</b> <span className="nowrap">(+91 {phone})</span></> : <>WhatsApp. <b>{o.vendorName}</b> has no mobile number in the Vendor master, so choose the chat there</>
  return (
    <PopUp title={`Send ${o.id} to the vendor`} onClose={onClose}>
      {error && <p className="note bad" role="alert">{error}</p>}
      <h3 className="share-head">1. Gmail</h3>
      {mail.state === 'sent' ? <p className="note good" role="status">The PO was mailed to {mail.text}</p>
        : mail.state === 'busy' || auto && email && !mail.state && !error ? <p className="note" role="status">Sending the PO to {email}…</p>
          : <>{mail.state === 'bad' && <p className="note bad" role="alert">The mail did not go. {mail.text}</p>}
            <div className="share-mail"><span>{email ? <>To <b>{email}</b>, with the PO as a PDF.</> : <><b>{o.vendorName}</b> has no Gmail in the Vendor master.</>}</span>
              {email && <Btn icon={<Mail size={16} />} disabled={!copy} onClick={() => sendMail(copy!.pdf)}>{mail.state === 'bad' ? 'Try again' : 'Send on Gmail'}</Btn>}</div></>}
      <h3 className="share-head">2. WhatsApp</h3>
      {share ? <ol className="share-steps"><li>Press <b>Share PO</b> and choose WhatsApp.</li><li>Choose <b>{o.vendorName}</b>{phone && <span className="nowrap"> (+91 {phone})</span>}.</li><li>Press send. The PO goes as a PDF.</li></ol>
        : <ol className="share-steps"><li>Press <b>Open WhatsApp</b>. It opens {who}. The message is already written.</li>
          {copy && <li>{paste ? <>Press <b>Ctrl + V</b> in the chat. The PO copy comes in.</> : <>Attach the PDF <b>{copy.pdf.name}</b> from Downloads.</>}</li>}<li>Press send.</li></ol>}
      <p className="share-text">{text}</p>
      <div className="form-end">
        {copy && <Btn icon={<Download size={16} />} onClick={() => savePdf(copy.pdf)}>Save PDF</Btn>}
        {share && <Btn onClick={chat}>Only the message</Btn>}
        {share ? <Btn kind="primary" icon={<MessageCircle size={16} />} onClick={send}>Share PO</Btn>
          : <Btn kind="primary" icon={<MessageCircle size={16} />} disabled={!copy && !error} onClick={open}>{copy || error ? 'Open WhatsApp' : 'Making the PO copy…'}</Btn>}
      </div>
      {opened && onSent && <div className="share-done"><p>Did you send it? Then mark the PO as sent.</p><Btn onClick={onSent}>Mark as sent</Btn></div>}
      <CopyMaker o={o} onCopy={setCopy} onError={setError} />
    </PopUp>
  )
}
