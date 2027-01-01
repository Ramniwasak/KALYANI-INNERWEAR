import IconButton from '@mui/material/IconButton'
import { Package, Users, X } from 'lucide-react'
import { showPanel, type ChatKind } from '../../api/chat'

export const PHONE = '(max-width: 800px)'
export const time = (on: string) => new Date(on).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })
export const dayOf = (on: string) => new Date(on).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
export const dayName = (on: string) => { const d = dayOf(on); return d === dayOf(new Date().toISOString()) ? 'Today' : d === dayOf(new Date(Date.now() - 86_400_000).toISOString()) ? 'Yesterday' : d }

export const Close = () => <IconButton aria-label="Close the chats" onClick={() => showPanel(false)}><X size={20} /></IconButton>

/** The first letters of a name. The same name has the same colour everywhere. */
export const Avatar = ({ name, kind, order }: { name: string; kind?: ChatKind; /** A vendor sees its POs, and no names. */ order?: boolean }) => {
  const letters = name.split(/[^\p{L}\p{N}]+/u).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('')
  const tone = [...name].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 5, 0)
  return <i className={`avatar tone-${kind === 'PO team' ? 'team' : order ? 0 : tone}`} aria-hidden="true">{kind === 'PO team' ? <Users size={18} /> : order ? <Package size={18} /> : letters}</i>
}
