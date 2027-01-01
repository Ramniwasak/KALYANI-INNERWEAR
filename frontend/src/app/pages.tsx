import type { ComponentType } from 'react'
import { FromFg, ToConfirm } from '../components/notes'
import { Page } from '../components/kit'
import { part } from '../components/lazy'
import { ListWait, TextWait } from '../components/wait'
import { ALL_MODULES, PLACES, placesOf, shown } from '../navigation/modules'

/** The browser gets each group of pages only when one of them is opened. */
const dashboard = () => import('../modules/dashboard/dashboard')
const packing = () => import('../modules/dispatch/packing')
const issue = () => import('../modules/fabric/issue')
const jobWork = () => import('../modules/fabric/job-work')
const stock = () => import('../modules/inventory/stock')
const cutting = () => import('../modules/production/cutting')
const stitching = () => import('../modules/production/stitching')
const vendorIssue = () => import('../modules/production/vendor-issue')
const orders = () => import('../modules/purchase/orders')
const po = () => import('../modules/purchase/po')
const prices = () => import('../modules/purchase/vendor-prices')
const receiving = () => import('../modules/purchase/receiving')
const qc = () => import('../modules/quality/qc')
const store = () => import('../modules/store')
const files = () => import('../modules/reports/files')
const users = () => import('../login/Users')
const guide = () => import('../modules/guide/guide')
const start = () => import('../modules/start/start')

const SentOut = part(packing, m => m.SentOut, <ListWait />)
const StockTransfer = () => <Page about="Goods scanned out from WIP, and what the main godown received."><SentOut /></Page>

const SCREENS: Record<string, ComponentType> = {
  '/': part(dashboard, m => m.Overview), '/pending': part(dashboard, m => m.Pending), '/notifications': part(dashboard, m => m.Notifications),
  '/po': part(po, m => m.PurchaseOrders), '/vendor-price': part(prices, m => m.VendorPrices), '/fg-purchase': part(orders, m => m.FgPurchase), '/gate': part(receiving, m => m.GateEntry), '/mr': part(receiving, m => m.MR), '/stock-in': part(receiving, m => m.StockIn),
  '/challan': part(issue, m => m.FabricChallan), '/scan-cutting': part(issue, m => m.ScanCutting), '/fabric-received': part(stock, m => m.FabricReceived), '/fabric-stock': part(stock, m => m.FabricStock), '/fabric-stock-item': part(stock, m => m.FabricStockItem), '/job-work': part(jobWork, m => m.JobWork),
  '/cut-plan': part(cutting, m => m.CutPlans), '/lots': part(cutting, m => m.MakeLots), '/cutted-1': part(cutting, m => m.Cutted1), '/cutted-2': part(cutting, m => m.Cutted2), '/material-order': part(vendorIssue, m => m.MaterialOrder), '/manual-issue': part(vendorIssue, m => m.ManualIssue), '/stitching': part(stitching, m => m.Stitching), '/unpack': part(packing, m => m.Unpack), '/branding': part(packing, m => m.Branding),
  '/qc': part(qc, m => m.QC), '/approval': part(qc, m => m.Approval), '/rejected': part(qc, m => m.Rejected),
  '/store/gate': part(store, m => m.GateEntry), '/store/mr': part(store, m => m.MaterialReceipt), '/store/qc': part(store, m => m.QcCheck), '/store/rejected': part(store, m => m.QcRejected), '/store/stock': part(store, m => m.StockPage), '/store/ledger': part(store, m => m.StockLedger), '/store/issue': part(store, m => m.MaterialIssue), '/store/scan': part(store, m => m.ScanAtCutting), '/store/return': part(store, m => m.ProductionReturns),
  '/wip-stock': part(stock, m => m.WipStock), '/main-stock': part(stock, m => m.MainStock), '/dispatch-stock': part(stock, m => m.DispatchStock), '/stock-transfer': StockTransfer,
  '/wip': part(packing, m => m.Wip), '/scan-out': part(packing, m => m.ScanOut), '/dispatched': FromFg, '/files': part(files, m => m.FilesPage), '/users': part(users, m => m.Users), '/start': part(start, m => m.Start, <TextWait lines={6} />), '/guide': part(guide, m => m.GuidePage),
}
/** When the browser has nothing to do, it gets the pages of the menu, so that the first press on one does not wait. */
export const prepare = () => {
  const get = () => { for (const [path, load] of [['/po', po], ['/vendor-price', prices], ...PLACES.filter(p => p.main.name === 'Store').slice(0, 1).map(p => [p.page.path, store] as const), ['/users', users]] as const) if (shown(path)) load().catch(() => { /* asked again when it is opened */ }) }
  if (!('requestIdleCallback' in window)) { const t = setTimeout(get, 2000); return () => clearTimeout(t) }
  const id = requestIdleCallback(get, { timeout: 5000 })
  return () => cancelIdleCallback(id)
}

/** Screen of a page in the module list. Masters and reports have their own routes. */
export const screenOf = (path: string): ComponentType | undefined => SCREENS[path] ?? (placesOf(ALL_MODULES).find(p => p.page.path === path)?.page.confirm ? ToConfirm : undefined)
