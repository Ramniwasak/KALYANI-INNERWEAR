import { Download, MessageCircle } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { say } from '../../api/store'
import { Btn, PopUp } from '../../components/kit'
import { poFileName, poMessage, type Po } from '../../domain/po'
import { makeCopy, PAGE_WIDTH, type PoCopy } from './po-copy'
import { PoSheet } from './po-sheet'

const PHONE = /Android|iPhone|iPad/i.test(navigator.userAgent)

const savePdf = (pdf: File) => {
  const a = document.createElement('a'), url = URL.createObjectURL(pdf)
  a.href = url; a.download = pdf.name; a.click()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

/** Draws the copy as soon as the pop-up is there, before a button is pressed: the browser lets a page share or copy only right after a press. */
const CopyMaker = ({ o, onCopy, onError }: { o: Po; onCopy: (c: PoCopy) => void; onError: (text: string) => void }) => {
  const sheet = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let here = true
    makeCopy(sheet.current!, poFileName(o)).then(c => { if (here) onCopy(c) }, e => {
      console.error(e)
      if (here) onError('The PO copy could not be made. You can still send the message, and use Print to save the PO as a PDF.')
    })
    return () => { here = false }
  }, [o, onCopy, onError])
  return <div className="po-copy" aria-hidden="true"><div ref={sheet} style={{ width: PAGE_WIDTH }}><PoSheet o={o} /></div></div>
}

/**
 * Sends the PO from the WhatsApp of the person who uses the software. A WhatsApp link can carry only text, so the copy
 * goes along in another way: on a phone through its share menu, on a computer as a picture to paste into the chat.
 * The software cannot see whether it was sent.
 */
export const SharePo = ({ o, phone, onSent, onClose }: { o: Po; phone: string; onSent?: () => void; onClose: () => void }) => {
  const [copy, setCopy] = useState<PoCopy>()
  const [error, setError] = useState('')
  const [opened, setOpened] = useState(false)
  const text = poMessage(o)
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
    <PopUp title={`Send ${o.id} on WhatsApp`} onClose={onClose}>
      {error && <p className="note bad" role="alert">{error}</p>}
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
