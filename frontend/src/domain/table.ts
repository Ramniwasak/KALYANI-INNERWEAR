/** Search, filter and sort of every list. Kept apart from the screen so it can be tested. */
export type Value = string | number | null
export interface Filters { find: string; from: string; to: string; is: Record<string, string> }
export interface Sort { label: string; down: boolean }
export interface TableCol<T> { label: string; val?: (row: T) => Value; num?: boolean; date?: boolean }

export const noFilters: Filters = { find: '', from: '', to: '', is: {} }
const compare = (a: Value, b: Value) => typeof a === 'number' && typeof b === 'number' ? a - b : String(a ?? '').localeCompare(String(b ?? ''), 'en', { numeric: true })

export const distinct = <T>(rows: T[], val: (row: T) => Value): string[] =>
  [...new Set(rows.map(r => String(val(r) ?? '')))].filter(Boolean).sort(compare)

export const pickRows = <T>(rows: T[], cols: TableCol<T>[], f: Filters, sort?: Sort): T[] => {
  const words = f.find.toLowerCase().split(/\s+/).filter(Boolean)
  const texts = cols.filter(c => c.val && !c.num)
  const chosen = cols.filter(c => c.val && f.is[c.label])
  const date = cols.find(c => c.date && c.val)
  const out = rows.filter(r => {
    if (!chosen.every(c => String(c.val!(r) ?? '') === f.is[c.label])) return false
    if (date && (f.from || f.to)) {
      const d = String(date.val!(r) ?? '')
      if (!d || (f.from && d < f.from) || (f.to && d > f.to)) return false
    }
    if (!words.length) return true
    const line = texts.map(c => c.val!(r) ?? '').join(' ').toLowerCase()
    return words.every(w => line.includes(w))
  })
  const by = sort && cols.find(c => c.label === sort.label)?.val
  // Blank cells stay last in both orders.
  if (by) out.sort((a, b) => {
    const x = by(a), y = by(b), ex = x === null || x === '', ey = y === null || y === ''
    return ex || ey ? Number(ex) - Number(ey) : compare(x, y) * (sort.down ? -1 : 1)
  })
  return out
}
