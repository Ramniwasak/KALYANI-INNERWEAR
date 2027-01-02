/** The prices of raw material: what the vendor types, and what the office answers (backend/purchase/prices.py). */
export type PriceStatus = '' | 'Waiting' | 'Accepted' | 'Refused'
interface Common { name: string; colour: string; technicalName: string; category: string; gsm: string; width: string; unit: string; price: string; newPrice: string; status: PriceStatus; note: string; sentBy: string; sentOn: string }
/** An item as the vendor sees it. */
export interface MyItem extends Common { id: string; subCategory: string; bought: boolean }
/** A price as the office sees it. */
export interface VendorPrice extends Common { id: number; vendor: string; item: string; answeredBy: string; answeredOn: string }
/** One item in all its colours. */
export interface ItemGroup { key: string; first: MyItem; items: MyItem[] }

/** What an item is found by. */
export interface Findable { id: string; name: string; colour: string; technicalName: string; category: string; subCategory?: string; itemType?: string; gsm: string; width: string; bought: boolean }

const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
const byName = new Intl.Collator('en', { numeric: true }) // much quicker than localeCompare in a long list
const textOf = (i: Findable) => [i.technicalName, i.name, i.colour, i.itemType, i.category, i.subCategory, i.gsm && `${i.gsm} gsm`, i.width, i.id].join(' ').toLowerCase()

/**
 * Every typed word must be in the item, in any order. Spaces and signs do not matter, so "t2 12d", "T2-12D" and "12 d t2" find
 * the same item. Best first: the name starts with the typed text, then what Kalyani bought before, then by name.
 */
export const findItems = <T extends Findable>(items: T[], typed: string): T[] => {
  const words = typed.toLowerCase().split(/\s+/).filter(Boolean), all = plain(typed)
  const starts = (i: T) => !!all && [i.technicalName, i.name].some(t => plain(t).startsWith(all))
  return items
    .flatMap(i => {
      const text = textOf(i), close = plain(text)
      const hit = !words.length || (!!all && close.includes(all)) || words.every(w => text.includes(w) || (!!plain(w) && close.includes(plain(w))))
      return hit ? [{ i, rank: (starts(i) ? 0 : 2) + (i.bought ? 0 : 1) }] : []
    })
    .sort((a, b) => a.rank - b.rank || byName.compare(a.i.name, b.i.name) || byName.compare(a.i.colour, b.i.colour))
    .map(x => x.i)
}

/** The colours of one item stand together, in the order of the list. */
export const groupItems = (items: MyItem[]): ItemGroup[] => {
  const groups = new Map<string, ItemGroup>()
  for (const i of items) {
    const key = JSON.stringify([i.name, i.technicalName, i.category, i.gsm, i.width, i.unit])
    const g = groups.get(key)
    if (g) g.items.push(i)
    else groups.set(key, { key, first: i, items: [i] })
  }
  return [...groups.values()]
}

/** What stands in the box of an item: the price that waits, or else the accepted one. */
export const nowOf = (i: Common): string => (i.status === 'Waiting' ? i.newPrice : i.price)
/** Only what is really another price. Blank boxes are left out: a price cannot be taken away, only changed. */
export const changedPrices = (items: MyItem[], typed: Record<string, string>): { item: string; price: string; unit: string }[] =>
  items.flatMap(i => { const t = typed[i.id]?.trim(); return t && !(nowOf(i) && Number(t) === Number(nowOf(i))) ? [{ item: i.id, price: t, unit: i.unit }] : [] })
/** How much higher or lower the new price is: +4.2%. Blank for a first price. */
export const changeText = (p: Pick<Common, 'price' | 'newPrice'>): string => {
  if (!Number(p.price) || !p.newPrice) return ''
  const by = (Number(p.newPrice) / Number(p.price) - 1) * 100
  return `${by > 0 ? '+' : ''}${by.toLocaleString('en-IN', { maximumFractionDigits: 1 })}%`
}
export const rupees = (text: string): string => (text ? `₹ ${Number(text).toLocaleString('en-IN', { maximumFractionDigits: 4 })}` : '')
