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
  mrNo?: string
  mrDate?: string
  qcNo?: string
  qcDate?: string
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
  gsm: string
  width: string
  dyeShade: string
  cutShade: string
  /** Article the roll is kept for. */
  reserve: string
  remarks: string
}

/** One item code: an article in one colour and cup. Articles without a cup have cup ''. */
export interface Sku { article: string; colour: string; cup: string }
/** Pieces of one item code, size by size. */
export interface SkuQty extends Sku { q: Qty }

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
  lines: SkuQty[]
  rolls: { id: string; item: string; qty: number }[]
  scanned: string[]
  issuedOn?: string
  /** Date the cut plan was made. */
  plannedOn?: string
}

export type FabricType = 'MAIN' | 'ASTER'

/** One layer on one table. MAIN is the fabric the pieces are counted from; ASTER is lining for the same pieces. */
export interface CutPlan {
  id: string
  challan: string
  date: string
  fabric: string
  type: FabricType
  layer: number
  table: string
  person: string
  lines: (SkuQty & { lots?: string[] })[]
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
  shade: string
  rack: string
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
  /** Item code */
  code: string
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
  /** Newest last. Written by the store for every saved action. */
  log?: Change[]
}

/** One saved action, and the records it changed. */
export interface Change { at: string; text: string; ids: string[] }
