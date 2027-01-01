import { Barcode, BookOpen, CircleCheck, CircleX, ClipboardList, Database, DoorOpen, Package, PackageCheck, PackageOpen, ScanBarcode, ScrollText, Shirt, ShoppingCart, Store, Tag, Undo2, Users, type LucideIcon } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Page } from '../../components/kit'
import { useWorkspace } from '../../layout/workspace'
import { usePerson } from '../../login/Gate'
import { choose, GUIDE, linesOf, MODULES, placeOf, type Place } from '../../navigation/modules'

/** A page without its own icon gets the one of its main tab. */
const ICONS: Record<string, LucideIcon> = {
  '/po': ShoppingCart, '/vendor-price': Tag, '/store/gate': DoorOpen, '/store/mr': PackageCheck, '/store/qc': CircleCheck, '/store/rejected': CircleX, '/store/stock': Package, '/store/ledger': ScrollText,
  '/store/issue': PackageOpen, '/store/scan': ScanBarcode, '/store/return': Undo2, '/masters/item': Package, '/masters/vendor': Users, '/masters/article': Shirt, '/masters/barcode': Barcode, '/users': Users, '/guide': BookOpen,
  Masters: Database, Purchase: ShoppingCart, Store,
}
/** What is done every day comes first. */
const LAST = ['Masters', 'Manage users']

const Tiles = ({ name, places }: { name: string; places: Place[] }) => (
  <section className="tiles"><h2>{name}</h2><ul>{places.map(p => {
    const Icon = ICONS[p.page.path] ?? ICONS[p.main.name] ?? ClipboardList
    return <li key={p.page.path}><Link to={p.page.path} onClick={() => choose(p)}><Icon size={24} strokeWidth={1.75} aria-hidden="true" /><span>{p.page.tabs ?? p.page.name}</span></Link></li>
  })}</ul></section>
)

/** Home on a phone: every page that the person may open, as a big button. */
export const Start = () => {
  usePerson() // the buttons follow the rights
  const { favourites } = useWorkspace()
  const stars = favourites.flatMap(f => placeOf(f) ?? [])
  const mains = [...MODULES.filter(m => !LAST.includes(m.name)), ...MODULES.filter(m => LAST.includes(m.name))]
  return <Page title="Home">
    {stars.length > 0 && <Tiles name="Favourites" places={stars} />}
    {mains.map(main => <Tiles key={main.name} name={main.name} places={[...main.subs.flatMap(sub => linesOf(sub).map(page => ({ main, sub, page }))), ...(main === mains.at(-1) ? [GUIDE] : [])]} />)}
  </Page>
}
