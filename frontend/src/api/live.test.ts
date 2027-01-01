import { afterEach, expect, it, vi } from 'vitest'

const asked: { path: string; ok: (x: unknown) => void; no: (e: Error) => void }[] = []
vi.mock('../login/server', () => ({ api: (path: string) => new Promise((ok, no) => asked.push({ path, ok, no })), why: (e: Error) => e.message }))
const { load, put, viewOf, forgetLive } = await import('./live')
const rows = (path: string) => (viewOf<{ rows: number[] }>(path).data)?.rows

afterEach(() => { forgetLive(); asked.length = 0 })

it('keeps what it shows while it asks again, and after an error', async () => {
  let wait = load('a'); asked[0].ok({ rows: [1], tag: 'x' }); await wait
  wait = load('a')
  expect(viewOf('a').loading).toBe(true); expect(rows('a')).toEqual([1]); expect(asked[1].path).toBe('a?have=x')
  asked[1].no(new Error('off')); await wait
  expect(rows('a')).toEqual([1]); expect(viewOf('a').error).toBe('off')
  wait = load('a'); asked[2].ok({ same: true }); await wait
  expect(rows('a')).toEqual([1]); expect(viewOf('a').error).toBe('')
})
it('does not use an answer that is older than a save or a later question', async () => {
  const first = load('a'); asked[0].ok({ rows: [1] }); await first
  const slow = load('a')
  put<{ rows: number[] }>('a', () => ({ rows: [2] }))
  asked[1].ok({ rows: [1] }); await slow
  expect(rows('a')).toEqual([2]); expect(viewOf('a').loading).toBe(false)
  const old = load('a'), late = load('a')
  asked[3].ok({ rows: [4] }); await late
  asked[2].ok({ rows: [3] }); await old
  expect(rows('a')).toEqual([4])
})
it('forgets everything with the person, also an answer on its way', async () => {
  const first = load('a'); asked[0].ok({ rows: [1], tag: 'x' }); await first
  const late = load('a')
  forgetLive()
  asked[1].ok({ rows: [1] }); await late
  expect(rows('a')).toBeUndefined()
  load('a'); expect(asked[2].path).toBe('a')
})
