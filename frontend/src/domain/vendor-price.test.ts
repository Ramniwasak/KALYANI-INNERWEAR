import { describe, expect, it } from 'vitest'
import { changedPrices, changeText, findItems, groupItems, type MyItem } from './vendor-price'

const item = (id: string, name: string, more: Partial<MyItem> = {}): MyItem => ({ id, name, colour: '', technicalName: '', category: 'Net', subCategory: '', gsm: '', width: '', unit: 'KG', bought: false, price: '', newPrice: '', status: '', note: '', sentBy: '', sentOn: '', ...more })
const ALL = [
  item('1', 'Hook'), item('2', 'T2 12D', { colour: 'Red', technicalName: 'Nylon Spandex 80/20', gsm: '180' }), item('3', 'T2 12D', { colour: 'Black', technicalName: 'Nylon Spandex 80/20', gsm: '180' }),
  item('4', 'Lining', { technicalName: 'Polyester Spandex', bought: true }),
]
const found = (typed: string) => findItems(ALL, typed).map(i => i.id)

describe('vendor prices', () => {
  it('finds an item by any words of its technical name, name or colour', () => {
    expect([found('spandex'), found('SPANDEX nylon'), found('12 d'), found('t2-12d red'), found('black 180'), found('80 20'), found('cotton')]).toEqual([['4', '2', '3'], ['2', '3'], ['2', '3'], ['2'], ['3'], ['2', '3'], []])
    expect(found('')[0]).toBe('4') // bought before
    expect(found('nylon')[0]).toBe('2')
  })
  it('puts the colours of one item together', () => {
    expect(groupItems(ALL).map(g => g.items.map(i => i.id))).toEqual([['1'], ['2', '3'], ['4']])
  })
  it('sends only prices that are really other ones', () => {
    const items = [item('a', 'A', { price: '10', status: 'Accepted' }), item('b', 'B', { price: '10', newPrice: '12', status: 'Waiting' }), item('c', 'C'), item('d', 'D', { price: '10', newPrice: '15', status: 'Refused' })]
    expect(changedPrices(items, { a: '10.00', b: '12', c: ' ', d: '15' })).toEqual([{ item: 'd', price: '15' }])
    expect(changedPrices(items, { a: '11', b: '10', c: '5' }).map(x => x.item)).toEqual(['a', 'b', 'c'])
  })
  it('says how much a price changes', () => {
    expect([changeText({ price: '240', newPrice: '250' }), changeText({ price: '10', newPrice: '9' }), changeText({ price: '', newPrice: '9' })]).toEqual(['+4.2%', '-10%', ''])
  })
})
