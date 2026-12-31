import { lazy, Suspense, type ComponentType, type ReactNode } from 'react'
import { Btn } from './kit'

/** After an update the parts of the old version are gone from the server. A page that is open since then must be loaded again. */
const Gone = () => <div className="panel"><p className="note bad" role="alert">This page could not be opened. The internet may be off, or the software has a new version.</p><Btn kind="primary" onClick={() => location.reload()}>Load again</Btn></div>

/** A part of the software that the browser gets only when somebody opens it. So the first page opens sooner. */
export const part = <M,>(load: () => Promise<M>, pick: (all: M) => ComponentType, wait: ReactNode = <p className="empty" role="status">Opening…</p>): ComponentType => {
  const Part = lazy(() => load().then(all => ({ default: pick(all) }), () => ({ default: Gone })))
  return () => <Suspense fallback={wait}><Part /></Suspense>
}
