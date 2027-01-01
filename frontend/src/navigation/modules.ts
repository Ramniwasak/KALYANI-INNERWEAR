import { MASTERS } from '../domain/masters'
import { openLines } from '../domain/sources'
import type { InwardStage, State } from '../domain/types'

/**
 * The one list of modules. Main tabs, sub-tabs, pages, breadcrumbs, search and the phone menu all come from it.
 * To rename, move, add or remove something, change it here. A new page also needs its screen in app/pages.tsx.
 */
export interface PageDef {
  path: string
  name: string
  /** Work waiting on this page. */
  count?: (s: State) => number
  /** Reports that belong to this step, as in the workflow diagram. */
  reports?: string[]
  /** Pages with the same word here are one line in the menus, and tabs on the page. */
  tabs?: string
  /** The data comes from the FG software. */
  fg?: boolean
  /** The meaning is not agreed yet. The text is our guess. */
  confirm?: string
}
export interface SubTab { name: string; pages: PageDef[] }
export interface MainTab { name: string; subs: SubTab[] }

const inward = (stage: InwardStage) => (s: State) => s.inwards.filter(i => i.stage === stage && !(stage === 'reject' && i.type !== 'raw')).length
const lots = (loc: string) => (s: State) => s.lots.filter(l => l.loc === loc).length
const packs = (loc: string) => (s: State) => s.packs.filter(p => p.loc === loc).length

const sub = (name: string, ...pages: PageDef[]): SubTab => ({ name, pages })
const page = (path: string, name: string, more: Omit<PageDef, 'path' | 'name'> = {}): PageDef => ({ path, name, ...more })
const rep = (id: string, name: string): PageDef => page(`/reports/${id}`, name)
const ask = (path: string, name: string, confirm: string, more = {}): PageDef => page(path, name, { confirm, ...more })
/** Only these masters have a table in the database for now, so only these are shown. The others are in the lists below. */
export const SHEETS = ['item', 'vendor', 'itemType', 'category', 'subCategory', 'colour', 'unit', 'warehouse', 'bin', 'table', 'cup', 'brand', 'article', 'fgCategory']
/** The three levels of raw material are tabs of one page. */
const LEVELS = ['itemType', 'category', 'subCategory']
const masters = (name: string, keys: string): SubTab => sub(name, ...keys.split(' ').filter(k => SHEETS.includes(k)).map(k => page(`/masters/${k}`, MASTERS.find(m => m.key === k)!.name, LEVELS.includes(k) ? { tabs: 'Category' } : {})))
/** The lines of a menu: pages that are tabs of one page are one line, which opens the first of them. */
export const linesOf = (sub: SubTab): PageDef[] => sub.pages.filter((p, i, all) => !p.tabs || all.findIndex(x => x.tabs === p.tabs) === i)
export const tabsOf = (at: Place | undefined): PageDef[] => (at?.page.tabs ? at.sub.pages.filter(p => p.tabs === at.page.tabs) : [])

/**
 * Only these main tabs are shown for now. Their pages, links, search results and phone buttons all follow this list.
 * To bring a tab back, add its name here. An empty list shows every tab.
 */
const SHOWN: string[] = ['Masters', 'Purchase', 'Store', 'Manage users']
/** Pages of those tabs that still work with sample data in the browser. Take one out when it saves in the database.
 * Gate entry, MR and stock in of raw material are real in the tab Store; these old pages also have job work and stitching. */
const LATER = ['/fg-purchase', '/gate', '/mr', '/stock-in']

/** Only for people who may give rights to others. It has no rights of its own. */
const USERS = '/users'

export const ALL_MODULES: MainTab[] = [
  { name: 'Dashboard', subs: [sub('Overview', page('/', 'Overview')), sub('Pending tasks', page('/pending', 'Pending tasks')), sub('Notifications', page('/notifications', 'Notifications'))] },
  { name: 'Masters', subs: [
    masters('General', 'item vendor itemType category subCategory colour unit warehouse bin table cup brand terms'),
    masters('Finished goods', 'article fgCategory size season msl restriction barcode'),
    masters('BOM', 'bomFabric cutRatio bomJob bomMaterial'),
    masters('Rates', 'vendorRate jobRate stitchRate'),
  ].filter(s => s.pages.length) },
  { name: 'Purchase', subs: [
    sub('Orders',
      page('/po', 'Purchase order', { reports: ['po-pending'] }),
      page('/vendor-price', 'Vendor prices'),
      page('/fg-purchase', 'FG purchase')),
    sub('Receiving',
      page('/gate', 'Gate entry', { count: s => s.orders.reduce((n, o) => n + o.dispatches.filter(d => !d.entered).length, 0) }),
      page('/mr', 'MR', { count: inward('mr'), reports: ['step-pending'] }),
      page('/stock-in', 'Stock in', { count: inward('stock'), reports: ['step-pending', 'stock-in'] })),
  ] },
  { name: 'Store', subs: [
    sub('Receiving', page('/store/gate', 'Gate entry'), page('/store/mr', 'Material receipt (MR)'), page('/store/qc', 'QC check'), page('/store/rejected', 'QC rejected')),
    sub('Stock', page('/store/stock', 'Stock'), page('/store/ledger', 'Stock ledger')),
    sub('Issue', page('/store/issue', 'Material issue'), page('/store/scan', 'Scan at cutting'), page('/store/return', 'Production return')),
  ] },
  { name: 'Fabric', subs: [
    sub('Fabric issue',
      page('/challan', 'Fabric challan', { reports: ['stock', 'stock-item'] }),
      page('/scan-cutting', 'Scan to cutting', { count: s => s.challans.filter(c => !c.issuedOn).length, reports: ['article-fabric-issue'] })),
    sub('Fabric received', page('/fabric-received', 'Fabric received', { reports: ['stock-in'] })),
    sub('Fabric stock', page('/fabric-stock', 'Roll wise', { reports: ['stock'] }), page('/fabric-stock-item', 'Item wise', { reports: ['stock-item'] })),
    sub('Job work', page('/job-work', 'Subcontracting order', { reports: ['job-pending', 'vendor-material'] })),
    sub('Consumption', ask('/fabric-consumption', 'Fabric consumption', 'Total fabric used for each article.')),
    sub('Fabric average', ask('/fabric-average', 'Fabric average', 'Fabric used for one piece, against the BOM for fabric.')),
  ] },
  { name: 'Production', subs: [
    sub('Cutting',
      page('/cut-plan', 'Cut plan', { count: s => s.challans.filter(c => c.issuedOn && !c.plannedOn).length, reports: ['article-fabric-issue', 'cut-inline'] }),
      ask('/final-quantity', 'Final quantity', 'Pieces really cut, against the cut plan.'),
      page('/lots', 'LOT making', { count: s => openLines(s).filter(x => x.p.type === 'MAIN').length, reports: ['cut-plan', 'cut-inline'] }),
      page('/cutted-1', 'Cutting stage 1', { count: lots('ready'), reports: ['ready-lot', 'cutted-1', 'cut-inline'] }),
      page('/cutted-2', 'Cutting stage 2', { count: lots('cutted1'), reports: ['cutted-2'] })),
    sub('Vendor issue',
      page('/material-order', 'Material order by LOT', { count: lots('cutted2'), reports: ['stock'] }),
      page('/manual-issue', 'Manual issue', { reports: ['stock', 'vendor-material'] })),
    sub('Vendor inline', page('/stitching', 'Stitching orders', { reports: ['stitching-pending', 'vendor-material'] })),
    sub('Unpack', page('/unpack', 'Unpack store', { count: packs('unpack') }), page('/branding', 'Branding', { count: packs('branding') })),
  ] },
  { name: 'Quality', subs: [
    sub('Quality check', page('/qc', 'QC check', { count: inward('qc'), reports: ['step-pending'] }), page('/approval', 'QC approval', { count: inward('approval'), reports: ['step-pending'] })),
    sub('Rejection', page('/rejected', 'QC rejected', { count: inward('reject'), reports: ['qc-reject'] })),
    sub('Inline QC', ask('/inline-qc', 'Inline QC', 'Check at the stitching vendor, before the goods come back.')),
    sub('Final QC', ask('/final-qc', 'Final QC', 'Check after unpack, before packing.')),
  ] },
  { name: 'Inventory', subs: [
    sub('Raw material', rep('stock', 'Stock report'), rep('vendor-material', 'Vendor material balance')),
    sub('Cutting stock', rep('cutted-1', 'Cutted 1'), rep('cutted-2', 'Cutted 2')),
    sub('WIP stock', page('/wip-stock', 'WIP stock')),
    sub('Main and dispatch', page('/main-stock', 'Main stock', { fg: true }), page('/dispatch-stock', 'Dispatch stock', { fg: true })),
    sub('Stock transfer', page('/stock-transfer', 'WIP to main godown')),
    sub('Shortage', rep('all-godown', 'All godown report'), rep('msl-check', 'MSL check')),
  ] },
  { name: 'Dispatch', subs: [
    sub('Packing', page('/wip', 'WIP packing', { count: packs('wip') }), page('/scan-out', 'Scan out', { count: packs('packed'), reports: ['wip-godown', 'all-godown'] })),
    sub('Dispatch', page('/dispatched', 'Dispatched goods', { fg: true })),
    sub('Delivery tracking', ask('/delivery', 'Delivery tracking', 'Where each parcel is after dispatch.', { fg: true })),
  ] },
  { name: 'Reports', subs: [
    sub('Production', rep('article-fabric-issue', 'Article fabric issue'), rep('cut-plan', 'Cut plan report'), rep('ready-lot', 'Ready lot report'), rep('cut-inline', 'Total cut inline')),
    sub('Vendor', rep('stitching-pending', 'Stitching pending'), rep('job-pending', 'Job work pending')),
    sub('Pending', rep('po-pending', 'PO pending'), rep('step-pending', 'Step pending'), rep('qc-reject', 'QC reject')),
    sub('Stock', rep('stock-in', 'Stock in report'), rep('stock-item', 'Stock by item'), rep('wip-godown', 'WIP to godown'), rep('all-godown', 'All godown report')),
    sub('Your ERP files', page('/files', 'Your ERP files')),
  ] },
  { name: 'Manage users', subs: [sub('Users and rights', page(USERS, 'Users and rights'))] },
]

/** What a person may do on a page. The same names as in backend/accounts/rights.py. */
export type Right = 'view' | 'add' | 'update' | 'delete' | 'admin'
export type Rights = Record<string, Right[]>
/** Whose rights the lists below follow. Nobody before the login: then every tab that is shown for now counts. */
let who: { admin: boolean; rights: Rights } | undefined

/** May this person do it on this page? Only for what the screens show: the server checks every call by itself. */
export const can = (path: string, right: Right): boolean => !who || who.admin || !!who.rights[path]?.includes(right)
const opens = (path: string) => (path === USERS ? !who || who.admin || Object.values(who.rights).some(has => has.includes('admin')) : can(path, 'view'))
const mine = (): MainTab[] => ALL_MODULES.filter(m => !SHOWN.length || SHOWN.includes(m.name)).flatMap(m => {
  const subs = m.subs.map(s => ({ ...s, pages: s.pages.filter(p => !LATER.includes(p.path) && opens(p.path)) })).filter(s => s.pages.length)
  return subs.length ? [{ ...m, subs }] : []
})

/** The tabs of the person who is logged in. These lists change with the login, see setRights. */
export let MODULES = mine()

export interface Place { main: MainTab; sub: SubTab; page: PageDef }
export const placesOf = (modules: MainTab[]): Place[] => modules.flatMap(main => main.subs.flatMap(s => s.pages.map(p => ({ main, sub: s, page: p }))))
export let PLACES = placesOf(MODULES)

/** The guide opens from Profile. It is not in the menu and needs no right, so it is not in ALL_MODULES. */
const guide: PageDef = { path: '/guide', name: 'Guide' }, guideTab: SubTab = { name: 'Guide', pages: [guide] }
export const GUIDE: Place = { main: { name: 'Guide', subs: [guideTab] }, sub: guideTab, page: guide }

/** Home on a phone: big buttons for all pages. Not in the menu, and it needs no right. */
const start: PageDef = { path: '/start', name: 'Home' }, startTab: SubTab = { name: 'Home', pages: [start] }
export const START: Place = { main: { name: 'Home', subs: [startTab] }, sub: startTab, page: start }

/** A page can be listed under two tabs. The place it was last opened from is remembered here. */
const chosen = new Map<string, Place>()
export const choose = (place: Place) => { chosen.set(place.page.path, place) }
export const placeOf = (path: string): Place | undefined => chosen.get(path) ?? [...PLACES, GUIDE, START].find(p => p.page.path === path)
/** Is this address, such as /lots?open=NK-1, one of the pages shown now? */
export const shown = (to: string): boolean => !!placeOf(to.split('?')[0])
/** The first page after login. */
const home = () => (shown('/') ? '/' : PLACES[0]?.page.path ?? '/')
export let HOME = home()

/** Pages with waiting work, in the order of the work. */
export const FLOW_ORDER = ['/gate', '/mr', '/qc', '/approval', '/rejected', '/stock-in', '/scan-cutting', '/cut-plan', '/lots', '/cutted-1', '/cutted-2', '/material-order', '/unpack', '/branding', '/wip', '/scan-out']
const tasks = () => FLOW_ORDER.flatMap(path => PLACES.find(p => p.page.path === path) ?? [])
export let TASKS = tasks()

/** Called with every answer about who is logged in. True when the tabs are other ones now. */
export const setRights = (next: { admin: boolean; rights: Rights }): boolean => {
  if (who && JSON.stringify([who.admin, who.rights]) === JSON.stringify([next.admin, next.rights])) return false
  who = { admin: next.admin, rights: next.rights }
  chosen.clear()
  MODULES = mine()
  PLACES = placesOf(MODULES)
  HOME = home()
  TASKS = tasks()
  return true
}
