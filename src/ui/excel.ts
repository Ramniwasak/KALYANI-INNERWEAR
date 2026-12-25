import type { Cell, Column } from '../domain/reports'

/** Libraries are loaded only when somebody uses Excel. */
export const downloadExcel = async (file: string, columns: Column[], rows: Record<string, Cell>[]) => {
  const { default: write } = await import('write-excel-file/browser')
  const data = [
    columns.map(c => ({ value: c.label, fontWeight: 'bold' as const })),
    ...rows.map(r => columns.map(c => {
      const v = r[c.key]
      return v === null || v === undefined || v === '' ? null : { value: v }
    })),
  ]
  await write(data, { columns: columns.map(c => ({ width: Math.max(12, c.label.length + 3) })), stickyRowsCount: 1 }).toFile(`${file}.xlsx`)
}

export const readExcel = async (file: File): Promise<unknown[][]> => {
  const { readSheet } = await import('read-excel-file/browser')
  return readSheet(file)
}
