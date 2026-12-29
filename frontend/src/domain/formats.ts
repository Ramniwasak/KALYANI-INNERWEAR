/**
 * The reports of the present ERP, with the same column names and size columns.
 * Our own reports use these columns too, so a sheet looks the same in both.
 */
export interface Column {
  key: string
  label: string
  num?: boolean
  sum?: boolean
  filter?: boolean
  date?: boolean
  /** Not a column of the ERP report; worked out here. */
  added?: boolean
}
export type Cell = string | number | null
export type DataRow = Record<string, Cell>

export type FileKind = 'fabric-issue' | 'cut-plan' | 'lot-making' | 'cutted-1' | 'cutted-2' | 'vendor-inline' | 'stock' | 'shortage'

export interface FileFormat {
  kind: FileKind
  name: string
  /** id of the report that shows this file */
  report: string
  columns: Column[]
}

const LETTER: Record<string, number> = { XS: 30, S: 32, M: 34, L: 36, XL: 38, XXL: 40, '2XL': 40, '3XL': 42, XXXL: 42, '4XL': 44, '4X': 44, '5XL': 46 }
/** One key for every way a size is written: 32, 32/S, S and Size32 are all s32. */
export const sizeKey = (text: string): string => {
  const t = text.trim().toUpperCase().replace(/^SIZE\s*/, '')
  // The letter form is read first, because 2XL also starts with a digit.
  if (LETTER[t]) return `s${LETTER[t]}`
  const n = /^\d+/.exec(t)
  return n ? `s${n[0]}` : `s${t}`
}

// "key:Label" with marks: * filter, @ date, # number, + number that is added up
const col = (spec: string): Column => {
  const [, key, marks, label] = /^(\w+)([*@#+]*):(.*)$/.exec(spec)!
  return {
    key, label, ...(marks.includes('*') && { filter: true }), ...(marks.includes('@') && { date: true }),
    ...(/[#+]/.test(marks) && { num: true }), ...(marks.includes('+') && { sum: true }),
  }
}
const cols = (...specs: (string | Column[])[]): Column[] => specs.flatMap(s => (typeof s === 'string' ? s.split('|').map(col) : s))
const sizes = (labels: string): Column[] => labels.split(' ').map(label => ({ key: sizeKey(label), label, num: true, sum: true }))
export const isSize = (key: string) => /^s\d+$/.test(key)

const ISSUE_SIZES = sizes('28 30 32/S 34/M 36/L 38/XL 40/XXL 42/3XL 44/4XL 46/5XL 48 50 52')
const LOT_SIZES = sizes('Size28 Size30 Size32 Size34 Size36 Size38 Size40 Size42 Size44 Size46 Size48 Size50 Size52')
const STORE_SIZES = sizes('28 30 32/S 34/M 36/L 38/XL 40/2XL 42/3XL 44/4XL 46 48 50')

export const FORMATS: FileFormat[] = [
  { kind: 'fabric-issue', name: 'Fabric issue report', report: 'article-fabric-issue', columns: cols(
    'no:Issue_No|date@:Issue_Date|brand*:Brand|category*:Category|code:Item Code|name*:Item Name|cup*:Cup|colour*:Colour', ISSUE_SIZES, 'qty+:Total Qty') },
  { kind: 'cut-plan', name: 'Cut plan summary', report: 'cut-plan', columns: cols(
    'issueNo:Issue_No|issueDate:Issue Date|no:Cut_Plan_No|challanDate:Challan_Date|date@:Cut_Plan Date|brand*:Brand|category*:Category|fabric:Fabric Name|layer*:Layer No|code:Item Code|name*:Item Name|colour*:Colour|cup*:Cup',
    ISSUE_SIZES, 'qty+:Total Qty|table*:Table No|fabricType*:Fabric Type') },
  { kind: 'lot-making', name: 'Lot making report', report: 'ready-lot', columns: cols(
    'issueNo:FChallanNo|issueDate:IssueDate|date@:CuttingDate|planNo:ChallanNo|challanDate:ChallanDate|no:LotNo|master*:MChallanNo|brand*:BrandName|category*:Section|code:ItemCode|name*:ItemName|colour*:Color|cup*:Cup',
    LOT_SIZES, 'qty+:TotalQty') },
  { kind: 'cutted-1', name: 'Cutted 1', report: 'cutted-1', columns: cols(
    'brand*:Category|category*:SubCategory|code:ItemCode|name*:Article|colour*:Colour|cup*:Cup|issueNo:F.Ch.no|date@:Cut date|master*:M.code|shade:Shade no|no:Lot no',
    STORE_SIZES, 'qty+:TotalQty|rack*:RackNo|dyeOrder:Dying order no|dyeDate:Dying Plan date') },
  { kind: 'cutted-2', name: 'Cutted 2', report: 'cutted-2', columns: cols(
    'brand*:Category|category*:SubCategory|code:ItemCode|name*:Article|colour*:Colour|cup*:Cup', STORE_SIZES, 'qty+:TotalQty') },
  { kind: 'vendor-inline', name: 'Vendor inline', report: 'stitching-pending', columns: cols(
    'brand*:Category|category*:SubCategory|code:ItemCode|name*:Article|colour*:Colour|shade:ShadeNo|cup*:Cup|no:Bag No|vendor*:VendorName|issueNo:IssueNo|date@:IssueDate',
    STORE_SIZES, 'qty+:TotalQty|entryNo:EntryNo|entryDate:EntryDate') },
  { kind: 'stock', name: 'Stock report', report: 'stock', columns: cols(
    'code:Item Code|name*:Item Name|category*:Category|colour*:Colour|no:Roll ID|qty+:Qty|unit*:Unit|gsm:GSM|width:Width|dyeShade:Dying Shade|cutShade:Cutting Shade|thread:Thread No|reserve*:Reserve_Article|reason:Rejection_Reason|warehouse*:Warehouse|bin*:Bin|remarks:Item Remarks|qcNo:QC No|qcDate:QC Date|mrNo:MR No|date@:MR_Date|vendor*:Vendor Name|dyeRemarks:Dying_Remarks') },
  { kind: 'shortage', name: 'All godown shortage report', report: 'all-godown', columns: cols(
    'brand*:Brand|category*:Category|code:Item Code|name*:Item Name|colour*:Colour|cup*:Cup|size*:Size',
    // The label Dipatch_MSL is spelled as in the ERP file.
    'dispatchMsl+:Dipatch_MSL|dispatch+:Dispatch Stock|pending+:Pending Order|dispatchShort+:Dispatch_Shortage|mainToDispatch+:Issue_Main_To_Dispatch|mainMsl+:Main_Godown_MSL|main+:Main_Godown_Stock|mainShort+:Main_Godown_Shortage|directToDispatch+:Issue_Direct_To_Dispatch|toMain+:Issue_To_Main_Godown|wip+:WIP_Stock|wipShort+:WIP_Shortage|fromUnpack+:Issue_To_WIP_From_Unpack|unpackMsl+:Unpack_MSL|unpack+:Unpack_Stock|unpackShort+:Unpack_Shortage|urgent+:Urgent_from_Inline|inlineMsl+:Inline_MSL|inline+:Inline_Stock|inlineShort+:Inline_Shortage|fromCutted+:Issue_from_cutted_to_inline|cutted+:Cutted_1+2|cutInline+:Cutting_Inline|cutNow+:Cut_Now') },
]
export const format = (kind: FileKind): FileFormat => FORMATS.find(f => f.kind === kind)!

/** Date columns that are not the main date of the report. */
const DATE_KEYS = new Set(['date', 'issueDate', 'challanDate', 'dyeDate', 'entryDate', 'qcDate'])
export const isDate = (key: string) => DATE_KEYS.has(key)
