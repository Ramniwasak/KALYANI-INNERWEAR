import { BrowserMultiFormatReader, type IScannerControls } from '@zxing/browser'
import { useEffect, useRef, useState } from 'react'

/** Reads a barcode or QR code with the camera. Stays open, so several lots can be scanned one after the other. */
const Camera = ({ onCode }: { onCode: (code: string) => void }) => {
  const video = useRef<HTMLVideoElement>(null)
  const [error, setError] = useState('')
  const [last, setLast] = useState('')
  const seen = useRef({ code: '', at: 0 })
  const send = useRef(onCode)
  useEffect(() => { send.current = onCode })
  useEffect(() => {
    let controls: IScannerControls | undefined, stopped = false
    new BrowserMultiFormatReader().decodeFromConstraints({ video: { facingMode: 'environment' } }, video.current!, result => {
      const code = result?.getText()
      if (!code) return
      // The camera sees the same label many times a second.
      const now = Date.now(), again = seen.current.code === code && now - seen.current.at < 4000
      seen.current = { code, at: now }
      if (!again) { setLast(code); send.current(code) }
    }).then(c => { controls = c; if (stopped) c.stop() }, (e: Error) => setError(e.name === 'NotAllowedError' ? 'The browser may not use the camera. Allow the camera for this site, then try again.' : 'No camera could be opened on this device. Type the code instead.'))
    return () => { stopped = true; controls?.stop() }
  }, [])
  return (
    <div className="camera">
      {error ? <p className="note bad" role="alert">{error}</p> : <video ref={video} muted playsInline />}
      <p role="status">{last ? `Scanned ${last}. Show the next one.` : !error && 'Hold the barcode in front of the camera.'}</p>
    </div>
  )
}
export default Camera
