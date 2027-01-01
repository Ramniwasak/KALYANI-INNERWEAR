import IconButton from '@mui/material/IconButton'
import { ThemeProvider } from '@mui/material/styles'
import Tooltip from '@mui/material/Tooltip'
import useMediaQuery from '@mui/material/useMediaQuery'
import { Maximize2, Minimize2, Package, X } from 'lucide-react'
import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import { faceOf, setWide, showPanel, useChat } from '../../api/chat'
import { darkTheme } from '../../app/theme'
import { PHONE } from '../../app/tokens'
import logo from '../../login/logo.png'

export const time = (on: string) => new Date(on).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })
export const dayOf = (on: string) => new Date(on).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
export const dayName = (on: string) => { const d = dayOf(on); return d === dayOf(new Date().toISOString()) ? 'Today' : d === dayOf(new Date(Date.now() - 86_400_000).toISOString()) ? 'Yesterday' : d }
export const lastSeen = (on?: string) => { if (!on) return 'Not online'; const d = dayName(on); return `Last seen ${d === 'Today' || d === 'Yesterday' ? d.toLowerCase() : d} at ${time(on)}` }

export const Close = () => <Tooltip title="Close"><IconButton aria-label="Close the chats" onClick={() => showPanel(false)}><X size={20} /></IconButton></Tooltip>

/** Is there room for the list and the chat side by side, and does the person want it? */
export const useWide = () => { const phone = useMediaQuery(PHONE, { noSsr: true }), { wide } = useChat(); return wide && !phone }
/** Big: the list and the chat. Small: only the chat, beside the page. A phone has no such choice. */
export const Size = () => {
  const phone = useMediaQuery(PHONE, { noSsr: true }), { wide } = useChat()
  if (phone) return null
  const name = wide ? 'Small, beside the page' : 'Big, with all chats'
  return <Tooltip title={name}><IconButton aria-label={name} onClick={() => setWide(!wide)}>{wide ? <Minimize2 size={18} /> : <Maximize2 size={18} />}</IconButton></Tooltip>
}

/** The picture of `who` (faceKey in api/chat.ts), or the first letters of the name. The same name has the same colour everywhere. */
export const Avatar = ({ name, order, who, kalyani }: { name: string; /** A vendor sees its POs, and no names. */ order?: boolean; who?: string; /** The office, as the vendor sees it. */ kalyani?: boolean }) => {
  const since = useChat().faces[who ?? '']
  const [url, setUrl] = useState('')
  useEffect(() => {
    if (!who || !since) return setUrl('')
    let here = true
    faceOf(who, since).then(x => { if (here) setUrl(x) }, () => { /* the letters stay */ })
    return () => { here = false }
  }, [who, since])
  const letters = name.split(/[^\p{L}\p{N}]+/u).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('')
  const tone = [...name].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 5, 0)
  if (kalyani) return <i className="avatar logo" aria-hidden="true"><img src={logo} alt="" /></i>
  return <i className={`avatar tone-${order ? 0 : tone}`} aria-hidden="true">{url ? <img src={url} alt="" /> : order ? <Package size={18} /> : letters}</i>
}

// Light or dark, only for the chat, and remembered on this device

const KEY = 'kalyani-chat-dark'
const read = () => { try { return localStorage.getItem(KEY) === '1' } catch { return false } }
let on = read()
const listeners = new Set<() => void>()
export const useDark = () => useSyncExternalStore(fn => { listeners.add(fn); return () => { listeners.delete(fn) } }, () => on)
export const setDark = (x: boolean) => { on = x; try { localStorage.setItem(KEY, x ? '1' : '0') } catch { /* only until the page is closed */ } listeners.forEach(fn => fn()) }
export const Night = ({ children }: { children: ReactNode }) => (useDark() ? <ThemeProvider theme={darkTheme()}>{children}</ThemeProvider> : children)
