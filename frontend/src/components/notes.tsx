import { useLocation } from 'react-router-dom'
import { placeOf } from '../navigation/modules'
import { Page } from './kit'

/** Pages whose meaning is not agreed yet. They stay empty, so nobody trusts a figure that was only guessed. */
export const ToConfirm = () => {
  const { pathname } = useLocation()
  const page = placeOf(pathname)!.page
  return (
    <Page>
      <section className="panel to-confirm">
        <h2>This page needs your answer first</h2>
        <p>My guess of what it should show: {page.confirm}</p>
        <p>Tell me if this is right, and which figures you want here. Then the page can be made.</p>
      </section>
    </Page>
  )
}

export const FromFg = () => (
  <Page>
    <section className="panel to-confirm">
      <h2>Comes from the FG software</h2>
      <p>Dispatch is done in the FG software. The dispatched goods will show here when the two are connected.</p>
    </section>
  </Page>
)
