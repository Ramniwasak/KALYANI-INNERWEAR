/** KG, MTR and YD of fabric, one into the other. The server does the same (backend/masters/units.py) and its result is what is
 * saved. A new report with fabric uses this too, never an own formula. */
export type Kind = 'KG' | 'MTR' | 'YD'
export const KINDS: Kind[] = ['KG', 'MTR', 'YD']
type Any = Kind | 'IN'

/** What can be wrong below 1 and above these is a typing mistake. Width in inches. */
export const MOST = { gsm: 2000, width: 200 }
export const isMeasure = (text: string, of: keyof typeof MOST): boolean => /^\d{1,6}(\.\d{1,3})?$/.test(text.trim()) && Number(text) >= 1 && Number(text) <= MOST[of]

const SPELLINGS: [Any, string][] = [['KG', 'kg kgs kilo kilos kilogram kilograms'], ['MTR', 'm mt mts mtr mtrs meter meters metre metres'], ['YD', 'yd yds yrd yrds yard yards'], ['IN', 'in inch inches']]
/** What a unit measures, by its name. */
export const guess = (name: string): Any | '' => SPELLINGS.find(([, words]) => words.split(' ').includes(name.trim().replace(/^\.+|\.+$/g, '').toLowerCase()))?.[0] ?? ''

/** Whole numbers only, so that the third digit is the same as on the server. */
const whole = (text: string): bigint => { const [a, b = ''] = text.trim().split('.'); return BigInt((a || '0') + b.slice(0, 3).padEnd(3, '0')) }
const METRES: Record<Any, bigint> = { KG: 0n, MTR: 10_000n, YD: 9_144n, IN: 254n } // in tenths of a millimetre
const text3 = (n: bigint): string => { const t = String(n).padStart(4, '0'); return `${t.slice(0, -3)}.${t.slice(-3)}`.replace(/\.?0+$/, '') }

/** Blank when it cannot be worked out: no quantity, or no GSM and width between weight and length. */
export const convert = (qty: string, was: Any, now: Any, gsm = '', width = ''): string => {
  if (!/^\d*\.?\d*$/.test(qty.trim()) || !Number(qty)) return Number(qty) === 0 && qty.trim() ? '0' : ''
  const q = whole(qty)
  let top = q, below = 1n
  if (was === now) return text3(q)
  if (was !== 'KG' && now !== 'KG') { top = q * METRES[was]; below = METRES[now] } else {
    if (!isMeasure(gsm, 'gsm') || !isMeasure(width, 'width')) return ''
    const sheet = whole(gsm) * whole(width) * METRES.IN, part = 100_000_000_000_000n
    if (was === 'KG') { top = q * 1000n * part; below = sheet * METRES[now] } else { top = q * METRES[was] * sheet; below = part * 1000n }
  }
  return text3((top * 2n + below) / (below * 2n))
}

/** An item or roll whose quantity can be shown in KG, MTR and YD. `kind` is blank for all others. */
export interface Measured { kind: Kind | ''; stockUnit: string; gsm: string; width: string }
/** How a unit is written for this item: as in the Unit master, or KG, MTR or YD. */
export const unitName = (i: { kind: string; stockUnit: string }, kind: string): string => (!kind || kind === i.kind ? i.stockUnit : kind)
/** And back: what the written unit is. */
export const kindOf = (i: { kind: Kind | ''; stockUnit: string }, unit: string): Kind | '' => { const k = guess(unit); return !i.kind ? '' : unit && unit !== i.stockUnit && k && k !== 'IN' ? k : i.kind }
/** A quantity of a roll in another unit. Other material has one unit only, so it stays. */
export const inUnit = (i: Measured, qty: string, was: Kind | '', now: Kind | ''): string => (was && now ? convert(qty, was, now, i.gsm, i.width) : qty)
export const allUnits = (i: Measured, qty: string, was: Kind | ''): Record<Kind, string> | undefined =>
  was ? { KG: convert(qty, was, 'KG', i.gsm, i.width), MTR: convert(qty, was, 'MTR', i.gsm, i.width), YD: convert(qty, was, 'YD', i.gsm, i.width) } : undefined

/** 320 for 1 KG is 97.5360 for 1 MTR of GSM 200 and 60 inches. Blank when it cannot be worked out. */
export const convertRate = (rate: string, was: Kind | '', now: Kind | '', gsm: string, width: string): string => {
  if (!rate || was === now || !was || !now) return rate
  if ((was === 'KG' || now === 'KG') && !(isMeasure(gsm, 'gsm') && isMeasure(width, 'width'))) return ''
  const metre = Number(gsm) * Number(width) * 0.0254 / 1000 // KG of 1 MTR
  const inMetres = (k: Kind) => (k === 'KG' ? 1 / metre : k === 'YD' ? 0.9144 : 1)
  return String(Math.round(Number(rate) * inMetres(now) / inMetres(was) * 10_000) / 10_000)
}
