import Button from '@mui/material/Button'
import InputAdornment from '@mui/material/InputAdornment'
import OutlinedInput from '@mui/material/OutlinedInput'
import { ArrowLeft, ArrowRight, Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Btn, Page, Select, useParam } from '../../components/kit'
import { shown } from '../../navigation/modules'
import { OFFICE } from './office'
import { TopicText } from './parts'
import { findTopics } from './text'

/** What each page does and how the work goes, one topic at a time. The topic stands in the address, so a link to it can be sent. */
export const GuidePage = () => {
  const [id, setId] = useParam('topic')
  const [find, setFind] = useState('')
  const found = useMemo(() => findTopics(OFFICE, find), [find])
  const n = Math.max(0, OFFICE.findIndex(t => t.id === id)), t = OFFICE[n], before = OFFICE[n - 1], next = OFFICE[n + 1]
  const go = (to: string) => { setId(to); window.scrollTo(0, 0) }
  return (
    <Page about="Har page ka kaam, kaise karna hai, aur poora workflow.">
      <div className="guide">
        <nav className="guide-topics" aria-label="Topics of the guide">
          <OutlinedInput size="small" fullWidth type="search" value={find} onChange={e => setFind(e.target.value)} placeholder="Guide me dhundhein" slotProps={{ input: { 'aria-label': 'Search in the guide' } }}
            startAdornment={<InputAdornment position="start"><Search size={16} /></InputAdornment>} />
          <div className={find ? 'guide-tree' : 'guide-tree desk-only'}>
            {[...new Set(found.map(x => x.group))].map(g => <div key={g} role="group" aria-label={g}><p>{g}</p>{found.filter(x => x.group === g).map(x => <button key={x.id} aria-current={x === t ? 'page' : undefined} onClick={() => { go(x.id); if (matchMedia('(max-width: 800px)').matches) setFind('') }}>{x.name}</button>)}</div>)}
            {!found.length && <p className="hint">Kuch nahi mila. Chhota shabd likhein.</p>}
          </div>
          {!find && <div className="phone-only"><Select label="Topic" value={t.id} onChange={v => { if (v) go(v) }} options={OFFICE.map(x => ({ id: x.id, name: `${x.group}: ${x.name}` }))} /></div>}
        </nav>
        <article className="panel" key={t.id}>
          <header className="head-line"><h2>{t.name}</h2>{t.path && shown(t.path) && <Button component={Link} variant="outlined" to={t.path}>Page kholein</Button>}</header>
          <TopicText t={t} link={(to, name) => <button className="link" onClick={() => go(to)}>{name}</button>} />
          <div className="guide-turn">{before ? <Btn icon={<ArrowLeft size={16} />} onClick={() => go(before.id)}>{before.name}</Btn> : <span />}{next && <Btn icon={<ArrowRight size={16} />} onClick={() => go(next.id)}>{next.name}</Btn>}</div>
        </article>
      </div>
    </Page>
  )
}
