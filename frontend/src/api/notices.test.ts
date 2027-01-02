import { expect, it, vi } from 'vitest'

const say = vi.fn(), look = vi.fn()
vi.mock('./store', () => ({ say }))
const page = { hidden: false, addEventListener: (_: string, f: () => void) => look.mockImplementation(f) }
vi.stubGlobal('document', page)
const { notice, forgetNotices } = await import('./notices')

it('shows one after the other, and waits for a person who looks at another tab', () => {
  vi.useFakeTimers()
  notice(['a']); notice(['b'])
  expect(say.mock.calls).toEqual([['a']])
  vi.advanceTimersByTime(5000)
  expect(say).toHaveBeenLastCalledWith('b')
  vi.advanceTimersByTime(5000)
  page.hidden = true; notice(['c'])
  expect(say).toHaveBeenCalledTimes(2)
  page.hidden = false; look()
  expect(say).toHaveBeenLastCalledWith('c')
  vi.advanceTimersByTime(5000)
  notice(['1', '2', '3', '4'])
  expect(say).toHaveBeenLastCalledWith('While you were away: 4 · 3 · 2 · and 1 more')
  notice(['gone']); forgetNotices(); vi.advanceTimersByTime(5000)
  expect(say).toHaveBeenCalledTimes(4)
  vi.useRealTimers()
})
