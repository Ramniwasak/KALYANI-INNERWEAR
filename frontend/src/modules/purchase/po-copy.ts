/** The PO copy that goes to the vendor: a PDF, and a picture to paste into a chat. Both are made from the sheet as it is printed. */

export interface PoCopy {
  pdf: File
  /** Only when the PO fits on one page. A longer one would be too small to read as a picture. */
  picture?: Blob
}

/** A4 at 96 dots per inch, so that the letters come out as large as in print. */
export const PAGE_WIDTH = 794
const PAGE_HEIGHT = 1123
/** Empty space at the top and bottom of a page. The first page has it in the sheet itself. */
const EDGE = 32
const SHARP = 2.5
/** A4 in points, the unit of a PDF. */
const POINTS = { w: 595.28, h: 841.89 }

/** Where each page starts and ends. A page ends only at one of `ends`, the lower edges of the rows, so no row is cut in two. */
export const cutPages = (height: number, ends: number[], page: number): [number, number][] => {
  const pages: [number, number][] = []
  let from = 0
  while (height - from > page) {
    const to = Math.max(0, ...ends.filter(e => e > from && e <= from + page)) || from + page
    pages.push([from, to])
    from = to
  }
  return [...pages, [from, height]]
}

/** A PDF with one JPEG picture on each page. That needs no library. */
export const pdfOf = (pages: { jpeg: Uint8Array; width: number; height: number }[]): Uint8Array<ArrayBuffer> => {
  const parts: Uint8Array[] = [], starts: number[] = []
  let size = 0
  const add = (x: string | Uint8Array) => { const b = typeof x === 'string' ? new TextEncoder().encode(x) : x; parts.push(b); size += b.length }
  const object = (n: number, ...body: (string | Uint8Array)[]) => { starts[n] = size; add(`${n} 0 obj\n`); body.forEach(add); add('\nendobj\n') }
  add('%PDF-1.4\n')
  object(1, '<< /Type /Catalog /Pages 2 0 R >>')
  object(2, `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}] >>`)
  pages.forEach((p, i) => {
    const n = 3 + i * 3, h = (p.height / p.width) * POINTS.w
    const draw = `q ${POINTS.w} 0 0 ${h.toFixed(2)} 0 ${(POINTS.h - h).toFixed(2)} cm /P Do Q`
    object(n, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${POINTS.w} ${POINTS.h}] /Resources << /XObject << /P ${n + 2} 0 R >> >> /Contents ${n + 1} 0 R >>`)
    object(n + 1, `<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`)
    object(n + 2, `<< /Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`, p.jpeg, '\nendstream')
  })
  const table = size
  add(`xref\n0 ${starts.length}\n0000000000 65535 f \n${starts.slice(1).map(s => `${String(s).padStart(10, '0')} 00000 n \n`).join('')}`)
  add(`trailer\n<< /Size ${starts.length} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF\n`)
  const all = new Uint8Array(size)
  let at = 0
  for (const p of parts) { all.set(p, at); at += p.length }
  return all
}

const blobOf = (c: HTMLCanvasElement, type: string) => new Promise<Blob>((ok, no) => c.toBlob(b => (b ? ok(b) : no(new Error('The PO copy could not be made. Try again.'))), type, 0.92))

export const makeCopy = async (sheet: HTMLElement, name: string): Promise<PoCopy> => {
  const { toCanvas } = await import('html-to-image')
  await document.fonts.ready
  await Promise.all([...sheet.querySelectorAll('img')].map(i => i.decode()))
  // Long words in many columns can need more than the page has. Then all of it is drawn a little smaller, so nothing is cut off.
  const box = sheet.querySelector<HTMLElement>('.po-scroll')!
  sheet.style.width = `${PAGE_WIDTH + Math.max(0, box.scrollWidth - box.clientWidth)}px`
  const page = (PAGE_HEIGHT * sheet.offsetWidth) / PAGE_WIDTH
  const top = sheet.getBoundingClientRect().top, height = sheet.offsetHeight
  const ends = [...sheet.querySelectorAll('tr, header, footer, .po-terms, article > p')].map(e => Math.ceil(e.getBoundingClientRect().bottom - top))
  // A phone cannot make a very large picture, so a long PO is a little less sharp.
  const ratio = Math.min(SHARP, 14_000 / height)
  const whole = await toCanvas(sheet, { pixelRatio: ratio, backgroundColor: '#ffffff' })
  const scale = whole.width / sheet.offsetWidth
  const pages = []
  for (const [from, to] of cutPages(height, ends, height > page ? page - 2 * EDGE : page)) {
    const above = from ? EDGE : 0
    const c = document.createElement('canvas')
    c.width = whole.width; c.height = Math.round((to - from + above) * scale)
    const g = c.getContext('2d')!
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height)
    g.drawImage(whole, 0, Math.round(from * scale), whole.width, Math.round((to - from) * scale), 0, Math.round(above * scale), whole.width, Math.round((to - from) * scale))
    pages.push({ jpeg: new Uint8Array(await (await blobOf(c, 'image/jpeg')).arrayBuffer()), width: c.width, height: c.height })
  }
  return { pdf: new File([pdfOf(pages)], name, { type: 'application/pdf' }), picture: pages.length === 1 ? await blobOf(whole, 'image/png') : undefined }
}
