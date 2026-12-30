import type { ComponentType } from 'react'
import { FromFg, ToConfirm } from '../components/notes'
import { Notifications, Overview, Pending } from '../modules/dashboard/dashboard'
import { ScanOut, SentOut, Unpack, Branding, Wip } from '../modules/dispatch/packing'
import { FabricChallan, ScanCutting } from '../modules/fabric/issue'
import { JobWork } from '../modules/fabric/job-work'
import { DispatchStock, FabricReceived, FabricStock, FabricStockItem, MainStock, WipStock } from '../modules/inventory/stock'
import { CutPlans, Cutted1, Cutted2, MakeLots } from '../modules/production/cutting'
import { Stitching } from '../modules/production/stitching'
import { ManualIssue, MaterialOrder } from '../modules/production/vendor-issue'
import { FgPurchase } from '../modules/purchase/orders'
import { PurchaseOrders } from '../modules/purchase/po'
import { GateEntry, MR, StockIn } from '../modules/purchase/receiving'
import { Approval, QC, Rejected } from '../modules/quality/qc'
import { FilesPage } from '../modules/reports/files'
import { Page } from '../components/kit'
import { Users } from '../login/Users'
import { ALL_MODULES, placesOf } from '../navigation/modules'

const StockTransfer = () => <Page about="Goods scanned out from WIP, and what the main godown received."><SentOut /></Page>

const SCREENS: Record<string, ComponentType> = {
  '/': Overview, '/pending': Pending, '/notifications': Notifications,
  '/po': PurchaseOrders, '/fg-purchase': FgPurchase, '/gate': GateEntry, '/mr': MR, '/stock-in': StockIn,
  '/challan': FabricChallan, '/scan-cutting': ScanCutting, '/fabric-received': FabricReceived, '/fabric-stock': FabricStock, '/fabric-stock-item': FabricStockItem, '/job-work': JobWork,
  '/cut-plan': CutPlans, '/lots': MakeLots, '/cutted-1': Cutted1, '/cutted-2': Cutted2, '/material-order': MaterialOrder, '/manual-issue': ManualIssue, '/stitching': Stitching, '/unpack': Unpack, '/branding': Branding,
  '/qc': QC, '/approval': Approval, '/rejected': Rejected,
  '/wip-stock': WipStock, '/main-stock': MainStock, '/dispatch-stock': DispatchStock, '/stock-transfer': StockTransfer,
  '/wip': Wip, '/scan-out': ScanOut, '/dispatched': FromFg, '/files': FilesPage, '/users': Users,
}
/** Screen of a page in the module list. Masters and reports have their own routes. */
export const screenOf = (path: string): ComponentType | undefined => SCREENS[path] ?? (placesOf(ALL_MODULES).find(p => p.page.path === path)?.page.confirm ? ToConfirm : undefined)
