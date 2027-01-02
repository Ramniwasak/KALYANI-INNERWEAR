/** Purchase orders as the server gives them. Every number comes as text, so that nothing is rounded on the way. */
export interface PoLine {
  item: string; itemName: string; colour: string; technicalName: string; category: string; gsm: string; width: string; unit: string
  article: string; qty: string; rate: string; gst: string; amount: string; remarks: string; dispatched: string; delivery: string
  /** What the store did with it. Only the pages of the office get these. */
  itemType?: string; received?: string; accepted?: string; rejected?: string; hold?: string; inQc?: string
}
export type PoStatus = 'Needs approval' | 'Approved' | 'Sent' | 'Destroyed'
/** Blank: the vendor has not answered yet. */
export type VendorStatus = '' | 'Accept' | 'Reject' | 'Process' | 'Done' | 'Dispatch'
export interface Po {
  id: string; date: string; vendor: string; vendorName: string; delivery: string; remarks: string; terms: string
  totalQty: string; subTotal: string; gstAmt: string; freight: string; netTotal: string
  status: PoStatus; madeBy: string; approvedBy: string; approvedOn: string; vendorStatus: VendorStatus; vendorNote: string; vendorStatusBy: string; vendorStatusOn: string; savedBy: string; savedOn: string; lines: PoLine[]
}
export interface PoItem { id: string; name: string; colour: string; technicalName: string; itemType: string; category: string; subCategory?: string; gsm: string; width: string; unit: string; gst: string }
/** One item name can be there in many colours. An older name may have its colour inside already. */
export const withColour = (name: string, colour: string | undefined): string => (colour && !name.toLowerCase().includes(colour.toLowerCase()) ? `${name}, ${colour}` : name)
/** What the form can choose from. */
export interface PoLists { vendors: { id: string; name: string; phone: string; email: string }[]; items: PoItem[]; articles: string[]
  /** Vendor, then item: the price the vendor typed and the office accepted. */
  prices: Record<string, Record<string, string>> }
/** A line while it is typed. */
export interface TypedLine { key: number; item: string; article: string; qty: string; rate: string; gst: string; remarks: string; delivery: string }

/** A typed number as a whole number of its smallest part: 1.5 with 3 places is 1500. Money is never counted with fractions. */
const whole = (text: string, places: number): bigint => {
  const m = /^(\d*)\.?(\d*)$/.exec(text.trim())
  return m ? BigInt((m[1] || '0') + m[2].slice(0, places).padEnd(places, '0')) : 0n
}
const half = (n: bigint, by: bigint) => (n + by / 2n) / by

/** All amounts in paisa. The server counts the same way (money in backend/purchase/views.py), and its result is what is saved. */
export const amountOf = (l: { qty: string; rate: string }): bigint => half(whole(l.qty, 3) * whole(l.rate, 4), 100_000n)
export const totalsOf = (lines: { qty: string; rate: string; gst: string }[], freight: string) => {
  const sub = lines.reduce((n, l) => n + amountOf(l), 0n)
  const gst = lines.reduce((n, l) => n + half(amountOf(l) * whole(l.gst, 4), 1_000_000n), 0n)
  const extra = whole(freight, 2)
  return { sub, gst, net: sub + gst + extra }
}
const rupees = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
export const showPaisa = (paisa: bigint): string => rupees.format(Number(paisa) / 100)
export const showMoney = (text: string): string => rupees.format(Number(text))

/** Metres and pieces are not one number, so each unit has its own total: 120.5 KG + 500 PCS. */
export const qtyByUnit = (lines: { qty: string; unit: string }[]): string => {
  const sums = new Map<string, bigint>()
  for (const l of lines) if (Number(l.qty)) sums.set(l.unit, (sums.get(l.unit) ?? 0n) + whole(l.qty, 3))
  return [...sums].map(([unit, n]) => `${(Number(n) / 1000).toLocaleString('en-IN', { maximumFractionDigits: 3 })} ${unit}`.trim()).join(' + ')
}

/** What the vendor still has to send of a line, exact to the third digit. */
export const balanceOf = (l: { qty: string; dispatched: string }): string => {
  const left = whole(l.qty, 3) - whole(l.dispatched, 3)
  return left > 0n ? String(Number(left) / 1000) : '0'
}
/** Did the vendor send a part, but not all? */
export const inParts = (lines: { qty: string; dispatched: string }[]): boolean => lines.some(l => Number(l.dispatched) > 0) && lines.some(l => balanceOf(l) !== '0')

/** The rate of this item on the newest PO of this vendor. `orders` has the newest first. */
export const lastRate = (orders: Po[], vendor: string, item: string): string => {
  for (const o of orders) {
    if (o.vendor !== vendor || o.status === 'Destroyed') continue
    const line = o.lines.find(l => l.item === item)
    if (line) return line.rate
  }
  return ''
}

/** What a new line starts with: the accepted price of the vendor, or else the rate of the last PO. */
export const startRate = (prices: PoLists['prices'], orders: Po[], vendor: string, item: string): string => prices[vendor]?.[item] ?? lastRate(orders, vendor, item)

/** 15 Jan 2027 */
const dayText = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const MOST_LINES = 15
/** The delivery dates of the items, the first one first, each once. */
export const datesOf = (lines: { delivery: string }[]): string[] => [...new Set(lines.map(l => l.delivery).filter(Boolean))].sort()
/** The date when all items have the same one. */
export const oneDate = (lines: { delivery: string }[]): string => (lines.every(l => l.delivery === lines[0].delivery) ? lines[0]?.delivery ?? '' : '')
/** Vendors know an item by its technical name. */
export const nameForVendor = (l: Pick<PoLine, 'itemName' | 'technicalName'>): string => l.technicalName || l.itemName
/** The WhatsApp message to the vendor. Rates are only on the PO copy. */
export const poMessage = (o: Pick<Po, 'id' | 'date' | 'vendorName' | 'lines'>): string => [
  `Hello ${o.vendorName},`, '', `Please find our Purchase Order ${o.id} of ${dayText(o.date)}.`, '',
  ...o.lines.slice(0, MOST_LINES).map((l, i) => `${i + 1}. ${withColour(nameForVendor(l), l.colour)}: ${qtyByUnit([l])}${l.delivery && !oneDate(o.lines) ? `, delivery ${dayText(l.delivery)}` : ''}`), ...(o.lines.length > MOST_LINES ? [`and ${o.lines.length - MOST_LINES} more items`] : []),
  ...(oneDate(o.lines) ? ['', `Delivery date: ${dayText(oneDate(o.lines))}`] : []), '', 'Please confirm the order.', '', 'Kalyani',
].join('\n')
export const poFileName = (o: Pick<Po, 'id'>): string => `PO ${o.id.replace(/[^\w-]/g, '-')}.pdf`
