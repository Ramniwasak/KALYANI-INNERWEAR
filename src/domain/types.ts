/** Quantity. Pieces are kept size by size ({ s30: 40 }); metres and loose material use the single key NO_SIZE. */
export type Qty = Record<string, number>
export const NO_SIZE = '-'

export type Row = { id: string } & Record<string, string>

/** raw = material P.O., job = subcontracting (colouring), stitch = stitching, fg = imported finished goods */
export type FlowType = 'raw' | 'job' | 'stitch' | 'fg'

/** The four statuses a vendor can set are accepted, process, done and dispatch (dispatch is a list of part deliveries). */
export type VendorStatus = 'new' | 'accepted' | 'rejected' | 'process' | 'done'

export interface OrderLine {
  /** raw/job: item id. stitch: lot id. fg: article id. */
  ref: string
  /** raw: the article the material is bought for. */
  article?: string
  colour?: string
  cup?: string
  q: Qty
  rate: number
}

export interface VendorDispatch {
  id: string
  line: number
  date: string
  q: Qty
  /** true once our gate entry is made for it */
  entered: boolean
  by: 'vendor' | 'gate'
}

export interface Order {
  id: string
  type: FlowType
  vendor: string
  date: string
  due: string
  terms: string
  status: 'draft' | 'approved' | 'destroyed' | 'sent'
  vendorStatus: VendorStatus
  vendorNote?: string
  /** Challan number of the material that went with a job work or stitching order. */
  challanNo?: string
  lines: OrderLine[]
  dispatches: VendorDispatch[]
}

/** The step a received parcel is waiting for. */
export type InwardStage = 'mr' | 'qc' | 'approval' | 'stock' | 'reject' | 'done'

export interface Inward {
  id: string
  type: FlowType
  order: string
  line: number
  vendor: string
  date: string
  vendorChallan: string
  q: Qty
  rate: number
  stage: InwardStage
  /** Date the parcel entered the present stage. */
  since: string
  qcRejected?: Qty
  note?: string
  decision?: 'negotiated' | 'debit'
  debitNo?: string
  returned?: string
}

/** A roll of fabric or a pack of material in stock. Its id is printed as the barcode. */
export interface Roll {
  id: string
  item: string
  qty: number
  bal: number
  warehouse: string
  bin: string
  date: string
  vendor: string
  inward: string
  source: 'raw' | 'job'
  rate: number
}

export interface Issue {
  id: string
  date: string
  kind: 'fabric' | 'job' | 'order' | 'manual'
  challanNo: string
  vendor: string
  item: string
  qty: number
  ref: string
  note?: string
}

export interface Challan {
  id: string
  date: string
  article: string
  colour: string
  cup: string
  rolls: { id: string; item: string; qty: number }[]
  scanned: string[]
  issuedOn?: string
  plan?: string
}

export interface PlanRow {
  person: string
  table: string
  q: Qty
  lot?: string
}

export interface CutPlan {
  id: string
  challan: string
  date: string
  article: string
  colour: string
  cup: string
  rows: PlanRow[]
}

export interface Lot {
  id: string
  plan: string
  article: string
  colour: string
  cup: string
  q: Qty
  person: string
  table: string
  date: string
  loc: 'ready' | 'cutted1' | 'cutted2' | 'vendor'
  since: string
}

/** Goods in the unpack store and after it. */
export interface Pack {
  id: string
  kind: 'own' | 'fg'
  lot: string
  article: string
  colour: string
  cup: string
  q: Qty
  vendor: string
  issueDate: string
  loc: 'unpack' | 'branding' | 'wip' | 'packed' | 'out'
  since: string
  /** Sent back by the main godown software. */
  received?: Qty
  receivedOn?: string
}

/** Comes from the FG software. This software never changes it. */
export interface GodownStock {
  article: string
  colour: string
  cup: string
  size: string
  main: number
  dispatch: number
  pendingOrder: number
}

export interface State {
  version: number
  seq: Record<string, number>
  masters: Record<string, Row[]>
  orders: Order[]
  inwards: Inward[]
  rolls: Roll[]
  issues: Issue[]
  challans: Challan[]
  plans: CutPlan[]
  lots: Lot[]
  packs: Pack[]
  godown: GodownStock[]
}
