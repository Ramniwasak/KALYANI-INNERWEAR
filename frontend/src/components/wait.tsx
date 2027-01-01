import type { CSSProperties, ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import logo from '../login/logo.png'
import useMediaQuery from '@mui/material/useMediaQuery'
import { WIDE } from '../app/tokens'
import { useWorkspace } from '../layout/workspace'
import { placeOf } from '../navigation/modules'

/**
 * What stands on the screen until the data is there. Each part has the frame and the size of what comes in its place, so
 * nothing jumps. One light goes over the whole part (`.shimmer`). The bars come in after a moment, so a fast answer does not flash.
 */
export const Bar = ({ w, h }: { w: number | string; h?: number }) => <i className="bar" style={{ width: w, height: h } as CSSProperties} />

/** Words of different length, always the same for the same place. */
export const barWidth = (row: number, col: number): string => `${[72, 48, 88, 60, 80, 54, 66][(row * 3 + col * 2) % 7]}%`

export const Waiting = ({ children, className = '' }: { children: ReactNode; className?: string }) => <div className={`shimmer ${className}`} role="status" aria-label="Loading">{children}</div>

/** Lines of text, in a box or a panel. */
export const TextWait = ({ lines = 3 }: { lines?: number }) => <Waiting className="text-wait">{Array.from({ length: lines }, (_, i) => <Bar key={i} w={i === lines - 1 ? '45%' : `${96 - (i % 3) * 8}%`} />)}</Waiting>

/** A list of which not even the columns are known yet. */
export const ListWait = () => (
  <Waiting className="data list-wait">
    <div className="toolbar"><Bar w={300} h={36} /><Bar w={84} h={36} /></div>
    {Array.from({ length: 9 }, (_, r) => <div key={r}>{[0, 1, 2, 3, 4].map(c => <Bar key={c} w={barWidth(r, c)} />)}</div>)}
  </Waiting>
)

/** A page whose program part is still on its way. Its name is known already. */
export const PageWait = () => {
  const { pathname } = useLocation()
  return <div className="page"><header className="page-head"><div className="page-title"><h1>{placeOf(pathname)?.page.name ?? ''}</h1></div></header><ListWait /></div>
}

/** The office frame, until it is known who is logged in. */
export const AppWait = () => {
  const room = useMediaQuery(WIDE, { noSsr: true }), { sideMenu } = useWorkspace()
  return (
    <div className="office" aria-busy="true">
      <aside className={`sidebar desk-only${room && sideMenu ? '' : ' narrow'}`}><div className="side-logo"><img src={logo} width="442" height="198" alt="Kalyani" /></div></aside>
      <div className="work"><div className="topbar"><span className="phone-only bar-logo"><img src={logo} width="442" height="198" alt="" /></span></div><div className="open-pages desk-only" /><main><div className="page"><header className="page-head"><Bar w={180} h={22} /></header><ListWait /></div></main></div>
    </div>
  )
}

/** The orders of a vendor. */
export const OrdersWait = () => <>
  <Waiting><ul className="vendor-count">{[0, 1, 2].map(i => <li key={i}><Bar w={22} h={28} /><Bar w={90} /></li>)}</ul></Waiting>
  <Waiting><h2><Bar w={110} h={16} /></h2><div className="vendor-card">
    <header><div><Bar w={100} h={16} /><Bar w={150} /></div><Bar w={120} /></header>
    <ol className="track">{[0, 1, 2, 3].map(i => <li key={i}><Bar w="40%" /></li>)}</ol>
    <div className="text-wait"><Bar w="100%" h={36} /><Bar w="100%" h={44} /><Bar w="100%" h={44} /></div>
  </div></Waiting>
</>

/** The raw materials for which a vendor types prices. */
export const PricesWait = () => <Waiting>
  <div className="price-find"><div className="price-box"><Bar w="min(400px, 100%)" h={36} /></div><div className="quick-tabs">{[60, 110, 90].map(w => <Bar key={w} w={w} />)}</div></div>
  <div className="price-list">{[0, 1, 2, 3].map(i => <div key={i} className="price-row"><div className="price-line"><div className="text-wait"><Bar w="35%" h={14} /><Bar w="28%" /><Bar w="55%" /><Bar w="45%" /></div><Bar w="100%" h={36} /></div></div>)}</div>
</Waiting>

/** A record with its paper and the panels beside it. */
export const RecordWait = () => <Waiting className="record"><div className="panel text-wait"><Bar w={150} h={70} />{[90, 60, 100, 100, 100, 45].map((w, i) => <Bar key={i} w={`${w}%`} h={i > 1 && i < 5 ? 30 : undefined} />)}</div><aside><div className="panel text-wait">{[50, 70, 64, 76, 60].map(w => <Bar key={w} w={`${w}%`} />)}</div></aside></Waiting>

/** The new prices of the vendors that wait for a yes or no. */
export const PriceAnswerWait = ({ lines, answer }: { lines: number; answer: boolean }) => <Waiting className="panel price-wait"><h2><Bar w={220} h={22} /></h2>{answer && <>
  <div className="check"><Bar w={60} h={16} /></div>
  <div className="table-wrap"><table><thead><tr><th><Bar w={30} /></th></tr></thead><tbody>{Array.from({ length: lines }, (_, i) => <tr key={i}><td><div className="text-wait"><Bar w="40%" /><Bar w="28%" /></div></td></tr>)}</tbody></table></div>
  <div className="form-end"><Bar w={200} h={36} /></div>
</>}</Waiting>
