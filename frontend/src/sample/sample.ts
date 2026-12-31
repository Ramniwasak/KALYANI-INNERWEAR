/** Made-up data, so every screen has something to show. No real vendor, article or stock figure is here. */
import * as act from '../domain/actions'
import { splitBySize, total } from '../domain/logic'
import { sizesOf } from '../domain/masters'
import type { Row, SkuQty, State } from '../domain/types'

export const VERSION = 2

const names = (prefix: string, list: string[]): Row[] => list.map((name, i) => ({ id: `${prefix}${i + 1}`, name }))

export const sampleState = (): State => {
  const article = (id: string, name: string, brand: string, category: string, colours: string, cups: string, sizes: string): Row => ({ id, name, brand, category, season: 'se1', colours, cups, sizes })
  const item = (id: string, name: string, kind: string, category: string, unit: string, colour = ''): Row => ({ id, name, kind, category, unit, colour })
  const masters: State['masters'] = {
    itemType: [], subCategory: [],
    category: names('ca', ['Knit fabric', 'Lace', 'Elastic', 'Hook and eye', 'Label']),
    colour: names('co', ['Grey (undyed)', 'White', 'Black', 'Red', 'Skin']),
    unit: names('un', ['mtr', 'pcs', 'kg']),
    terms: names('te', ['30 days credit', 'Advance payment', 'Payment after QC']),
    warehouse: names('wh', ['Fabric store', 'Material store']),
    bin: [['F-01', 'wh1'], ['F-02', 'wh1'], ['F-03', 'wh1'], ['M-01', 'wh2'], ['M-02', 'wh2']].map(([name, warehouse], i) => ({ id: `bi${i + 1}`, name, warehouse })),
    table: names('ta', ['Table 1', 'Table 2', 'Table 3']),
    item: [
      item('i1', 'Cotton knit black', 'Fabric', 'ca1', 'un1', 'co3'), item('i2', 'Cotton knit red', 'Fabric', 'ca1', 'un1', 'co4'),
      item('i3', 'Cotton knit grey', 'Fabric', 'ca1', 'un1', 'co1'), item('i4', 'Stretch lace white', 'Fabric', 'ca2', 'un1', 'co2'),
      item('i9', 'Lining net white', 'Fabric', 'ca1', 'un1', 'co2'),
      item('i5', 'Hook 2 x 3', 'Material', 'ca4', 'un2'), item('i6', 'Elastic 10 mm', 'Material', 'ca3', 'un1', 'co3'),
      item('i7', 'Brand label', 'Material', 'ca5', 'un2'), item('i8', 'Code label', 'Material', 'ca5', 'un2'),
    ],
    vendor: [
      ['Sample Fabrics', 'Raw material'], ['Sample Trims', 'Raw material'], ['Sample Dyeing', 'Job work'],
      ['Sample Stitching A', 'Stitching'], ['Sample Stitching B', 'Stitching'], ['Sample Imports', 'Finished goods'],
    ].map(([name, type], i) => ({ id: `V00${i + 1}`, name, type, phone: '', password: 'demo' })),
    season: names('se', ['All season', 'Summer']),
    brand: names('br', ['Demo Brand', 'Demo Lite', 'Demo Panty']),
    fgCategory: names('fc', ['Moulded', 'Sports', 'Hipster']),
    cup: names('cu', ['B', 'C', 'D']),
    fgColour: names('fo', ['Black', 'Red', 'Skin']),
    size: ['28', '30', '32/S', '34/M', '36/L', '38/XL', '40/XXL', '42/3XL', '44/4XL', '46/5XL', '48', '50', '52'].map(name => ({ id: `s${parseInt(name)}`, name })),
    article: [
      article('a1', 'Demo Daisy', 'br1', 'fc1', 'fo1,fo2', 'cu1,cu2', 's30,s32,s34,s36'),
      article('a2', 'Demo Tulip', 'br1', 'fc1', 'fo1,fo3', 'cu1', 's32,s34,s36,s38'),
      article('a3', 'Demo Active', 'br2', 'fc2', 'fo1', 'cu1', 's30,s32,s34'),
      article('a4', 'Demo Breeze', 'br3', 'fc3', 'fo1', '', 's32,s34,s36,s38'),
    ],
    vendorRate: [['V001', 'i1', '145'], ['V001', 'i2', '150'], ['V001', 'i3', '110'], ['V001', 'i4', '180'], ['V001', 'i9', '60'], ['V002', 'i5', '1.4'], ['V002', 'i6', '3'], ['V002', 'i7', '0.6'], ['V002', 'i8', '0.4']]
      .map(([vendor, it, rate], i) => ({ id: `vr${i + 1}`, vendor, item: it, rate })),
    bomFabric: [['a1', 'i1', '0.25', 'MAIN'], ['a2', 'i1', '0.3', 'MAIN'], ['a3', 'i1', '0.4', 'MAIN'], ['a4', 'i2', '0.2', 'MAIN'], ['a1', 'i9', '0.1', 'ASTER']].map(([a, it, perPc, type], i) => ({ id: `bf${i + 1}`, article: a, item: it, perPc, type })),
    bomMaterial: ['a1', 'a2', 'a3', 'a4'].flatMap(a => [['i5', '1'], ['i6', '0.8'], ['i7', '1'], ['i8', '1']].map(([it, perPc]) => ({ id: `bm-${a}-${it}`, article: a, item: it, perPc }))),
    cutRatio: [['a1', 's30', '1'], ['a1', 's32', '2'], ['a1', 's34', '2'], ['a1', 's36', '1'], ['a2', 's32', '1'], ['a2', 's34', '2'], ['a2', 's36', '2'], ['a2', 's38', '1'], ['a3', 's30', '1'], ['a3', 's32', '2'], ['a3', 's34', '1'], ['a4', 's32', '1'], ['a4', 's34', '2'], ['a4', 's36', '2'], ['a4', 's38', '1']]
      .map(([a, size, ratio], i) => ({ id: `cr${i + 1}`, article: a, size, ratio })),
    bomJob: [['i1', 'i3', '1.05'], ['i2', 'i3', '1.05']].map(([output, input, perUnit], i) => ({ id: `bj${i + 1}`, output, input, perUnit })),
    jobRate: [['V003', 'i1', '28'], ['V003', 'i2', '32']].map(([vendor, it, rate], i) => ({ id: `jr${i + 1}`, vendor, item: it, rate })),
    stitchRate: ['V004', 'V005'].flatMap(v => [['a1', '22'], ['a2', '24'], ['a3', '20'], ['a4', '12']].map(([a, rate]) => ({ id: `sr-${v}-${a}`, vendor: v, article: a, rate }))),
    msl: [], restriction: [], itemCode: [],
    barcode: [{ id: 'bc1', name: 'Roll and lot label', width: '50', height: '25' }],
  }
  // An item code is one article in one colour and cup.
  masters.article.forEach((a, i) => a.colours.split(',').forEach((colour, c) => a.cups.split(',').forEach((cup, k) => {
    const id = `D${i + 1}${c + 1}${k + 1}`
    masters.itemCode.push({ id, name: id, article: a.id, colour, cup })
  })))
  // One item code is left without MSL, for the MSL check report.
  for (const c of masters.itemCode) for (const size of masters.article.find(a => a.id === c.article)!.sizes.split(','))
    if (c.id !== 'D221') masters.msl.push({ id: `ms-${c.id}-${size}`, code: c.id, size, msl: size === 's34' ? '60' : '40' })

  const s: State = { version: VERSION, seq: { vendor: 6 }, masters, orders: [], inwards: [], rolls: [], issues: [], challans: [], plans: [], lots: [], packs: [], godown: [] }
  s.godown = masters.msl.map((m, i) => ({ code: m.code, size: m.size, main: (i * 13) % 70, dispatch: (i * 7) % 50, pendingOrder: (i * 11) % 30 }))

  const at = act.withDay
  const po = (day: number, vendor: string, lines: [string, string, number, number][], due: number) => at(day, () => {
    const id = act.createPO(s, { vendor, due: act.dayOffset(due), terms: 'te1', lines: lines.map(([it, a, qty, rate]) => ({ item: it, article: a, qty, rate })) })
    act.decidePO(s, id, 'approved')
    act.decidePO(s, id, 'sent')
    act.vendorStatus(s, vendor, id, 'accepted')
    act.vendorStatus(s, vendor, id, 'process')
    return id
  })
  /** Receives goods up to the given step. */
  const receive = (day: number, order: string, line: number, q: Record<string, number>, upTo: 'mr' | 'qc' | 'approval' | 'stock' | 'done', bin = '', parts?: number[], reserve = '') => at(day, () => {
    const id = act.gateDirect(s, order, line, q, `CH-${100 + s.inwards.length}`)
    if (upTo === 'mr') return id
    act.materialReceived(s, id, q)
    if (upTo === 'qc') return id
    act.qcCheck(s, id, {}, '')
    if (upTo === 'approval') return id
    if (s.inwards.find(i => i.id === id)!.stage === 'approval') act.approveQc(s, id, true)
    if (upTo === 'stock') return id
    if (bin) act.stockIn(s, id, { bin, rolls: (parts ?? [total(q)]).map((qty, i) => ({ qty, cutShade: parts ? `1A-${i + 1}` : '' })), gsm: parts ? '180' : '', width: parts ? '60' : '', dyeShade: parts ? '1' : '', reserve })
    else act.toUnpack(s, id)
    return id
  })
  const m = (n: number) => ({ '-': n })

  const p1 = po(-40, 'V001', [['i1', 'a1', 1400, 145], ['i3', 'a1', 900, 110], ['i9', 'a1', 200, 60]], -20)
  receive(-32, p1, 0, m(800), 'done', 'bi1', [150, 150, 125, 125, 125, 125], 'Demo Daisy')
  receive(-32, p1, 2, m(200), 'done', 'bi3', [60, 60, 80])
  receive(-30, p1, 1, m(700), 'done', 'bi2', [350, 350])
  const p2 = po(-38, 'V002', [['i5', 'a1', 6000, 1.4], ['i6', 'a1', 4000, 3], ['i7', 'a1', 6000, 0.6], ['i8', 'a1', 6000, 0.4]], -25)
  receive(-30, p2, 0, m(5000), 'done', 'bi4')
  receive(-30, p2, 1, m(4000), 'done', 'bi5')
  receive(-30, p2, 2, m(6000), 'done', 'bi4')
  receive(-30, p2, 3, m(6000), 'done', 'bi4')

  // Raw material at every receiving step
  receive(-4, p1, 0, m(200), 'stock')
  receive(-2, p1, 0, m(150), 'approval')
  receive(-1, p2, 0, m(600), 'qc')
  receive(0, p1, 1, m(120), 'mr')
  const bad = receive(-3, p1, 0, m(100), 'qc')
  at(-3, () => { act.qcCheck(s, bad, m(40), 'Shade is different'); act.approveQc(s, bad, true) })
  at(-1, () => act.vendorDispatch(s, 'V001', p1, 0, m(100)))

  // Purchase orders not yet running
  at(-1, () => act.createPO(s, { vendor: 'V001', due: act.dayOffset(15), terms: 'te3', lines: [{ item: 'i4', article: 'a2', qty: 300, rate: 180 }] }))
  at(-2, () => { const id = act.createPO(s, { vendor: 'V002', due: act.dayOffset(10), terms: 'te1', lines: [{ item: 'i6', article: 'a2', qty: 2000, rate: 3 }] }); act.decidePO(s, id, 'approved'); act.decidePO(s, id, 'sent') })

  // Job work
  const j1 = at(-20, () => act.createJob(s, { vendor: 'V003', due: act.dayOffset(-3), item: 'i2', qty: 300, rate: 32 }))
  at(-18, () => { act.vendorStatus(s, 'V003', j1, 'accepted'); act.vendorStatus(s, 'V003', j1, 'process') })
  receive(-8, j1, 0, m(120), 'done', 'bi3', [60, 60])
  receive(-1, j1, 0, m(80), 'qc')
  at(-2, () => act.createJob(s, { vendor: 'V003', due: act.dayOffset(12), item: 'i1', qty: 200, rate: 28 }))

  // Fabric to cutting. Each part is an item code with its pieces.
  const parts = (list: [string, number][]): SkuQty[] => list.map(([code, pcs]) => {
    const { article: a, colour, cup } = masters.itemCode.find(c => c.id === code)!
    return { article: a, colour, cup, q: { ...Object.fromEntries(sizesOf(s, a).map(k => [k, 0])), ...splitBySize(s, a, pcs) } }
  })
  const challan = (day: number, list: [string, number][], rolls: string[], scan = true) => at(day, () => {
    const id = act.createChallan(s, { lines: parts(list), rolls })
    if (scan) rolls.forEach(x => act.scanRoll(s, x))
    return id
  })
  // Rolls R-0001 to R-0006 are main fabric, R-0007 to R-0009 are lining.
  const c1 = challan(-26, [['D111', 600]], ['R-0001', 'R-0007'])
  const c2 = challan(-22, [['D211', 480]], ['R-0002'])
  const c3 = challan(-6, [['D112', 240], ['D111', 240]], ['R-0003', 'R-0008'])
  challan(-2, [['D311', 312]], ['R-0004'])
  challan(0, [['D111', 480]], ['R-0005'], false)
  const plan = (day: number, c: string, list: [person: string, table: string, parts: [string, number][], lining?: boolean][]) => at(day, () =>
    act.createPlans(s, c, list.map(([person, table, p, lining], i) => ({ fabric: lining ? 'i9' : 'i1', type: lining ? 'ASTER' : 'MAIN', layer: i + 1, table, person, lines: parts(p) }))))
  const [k1, k2] = plan(-25, c1, [['AB', 'ta1', [['D111', 300]]], ['CD', 'ta2', [['D111', 300]]], ['CD', 'ta2', [['D111', 600]], true]])
  const [k3, k4] = plan(-21, c2, [['AB', 'ta1', [['D211', 240]]], ['EF', 'ta3', [['D211', 240]]]])
  const [k5] = plan(-5, c3, [['CD', 'ta2', [['D112', 240], ['D111', 240]]], ['CD', 'ta2', [['D112', 240], ['D111', 240]], true]])
  const lots = (day: number, k: string, line: number, cuts: Record<string, number>[], to?: 'cutted1' | 'cutted2') => at(day, () => act.makeLots(s, k, line, cuts.map((q, i) => ({ q, shade: `1A BLACK-${i + 1}/A` }))).map((id, i) => {
    if (to) act.moveLot(s, id, 'cutted1', `${10 + i}B`)
    if (to === 'cutted2') act.moveLot(s, id, 'cutted2')
    return id
  }))
  const [l1] = lots(-24, k1, 0, [{ s30: 50, s32: 100, s34: 100, s36: 50 }], 'cutted2')
  const [l2] = lots(-24, k2, 0, [{ s30: 50, s32: 100, s34: 100, s36: 50 }], 'cutted2')
  const [l3] = lots(-20, k3, 0, [{ s32: 40, s34: 80, s36: 80, s38: 40 }], 'cutted2')
  const [l4] = lots(-4, k4, 0, [{ s32: 40, s34: 80 }, { s36: 80, s38: 40 }], 'cutted1')
  lots(-1, k5, 0, [{ s30: 40, s32: 80 }, { s34: 80, s36: 36 }])

  // Stitching vendors
  const stitch = (day: number, vendor: string, lots: string[], due: number) => at(day, () => {
    const id = act.issueByOrder(s, { vendor, lots, due: act.dayOffset(due) })
    act.vendorStatus(s, vendor, id, 'accepted')
    act.vendorStatus(s, vendor, id, 'process')
    return id
  })
  const qty = (id: string) => s.lots.find(l => l.id === id)!.q
  const t1 = stitch(-22, 'V004', [l1, l2], -8)
  receive(-12, t1, 0, qty(l1), 'done')
  receive(-7, t1, 1, { s30: 30, s32: 60 }, 'done')
  receive(-1, t1, 1, { s34: 50 }, 'qc')
  const t2 = stitch(-15, 'V005', [l3], 3)
  at(-1, () => act.vendorDispatch(s, 'V005', t2, 0, { s32: 20, s34: 40 }))
  // A free lot in Cutted 2, ready for the next vendor
  at(-3, () => act.moveLot(s, l4, 'cutted2'))
  at(-10, () => act.issueManual(s, { vendor: 'V004', note: 'Extra hooks for damage', lines: [{ item: 'i5', qty: 50 }] }))

  // Imported finished goods
  const g1 = at(-14, () => act.createFgPurchase(s, { vendor: 'V006', due: act.dayOffset(-2), article: 'a3', colour: 'fo1', cup: 'cu1', q: { s30: 50, s32: 100, s34: 50 }, rate: 95 }))
  at(-13, () => { act.vendorStatus(s, 'V006', g1, 'accepted'); act.vendorStatus(s, 'V006', g1, 'process') })
  receive(-3, g1, 0, { s30: 50, s32: 60 }, 'done')

  // Packing
  const [u1] = s.packs
  at(-10, () => { act.movePack(s, u1.id, 'wip'); act.movePack(s, u1.id, 'packed') })
  at(-9, () => act.scanOut(s, u1.id))
  // What the FG software sent back: 2 pieces short
  u1.received = { ...u1.q, s34: u1.q.s34 - 2 }
  u1.receivedOn = act.dayOffset(-8)
  return s
}
