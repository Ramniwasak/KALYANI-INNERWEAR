import { beforeEach, describe, expect, test, vi } from 'vitest'

const api = vi.fn()
vi.mock('../login/server', () => ({ api: (...a: unknown[]) => api(...a), openLine: vi.fn(), getFile: vi.fn(), why: String, ApiError: class extends Error { status = 0 } }))
vi.stubGlobal('document', { hidden: false })
const { closeRoom, cut, firstNew, forgetChat, join, loadList, now, openRoom, sendNow, take } = await import('./chat')

const msg = (id: number, from = 'u:asha', text = `m${id}`) => ({ id, from, name: from.slice(2), text, on: '2027-01-01T10:00:00Z', form: `f${id}`, kept: '', document: null })
const chat = (id: number, title: string, last: number) => ({ id, kind: 'Private' as const, title, order: '', vendor: '', last })
const answers: Record<string, unknown> = {}

beforeEach(async () => {
  forgetChat(); api.mockReset()
  api.mockImplementation(async (path: string) => { const k = Object.keys(answers).find(k => path.startsWith(k)); if (!k) throw new Error(path); return answers[k] })
  answers['chat/list'] = { me: 'u:ram', new: 1, more: false, chats: [{ ...chat(1, 'asha', 5), unread: 2, message: msg(5) }, { ...chat(2, 'ravi', 4), unread: 0, message: msg(4, 'u:ravi') }] }
  await loadList()
})

describe('chat', () => {
  test('a chat that was open before stands there at once, and its unsent message too', async () => {
    answers['chat/open'] = { me: 'u:ram', more: false, messages: [msg(5)], chat: { ...chat(1, 'asha', 5), may: true, seen: 0, lastRead: 5, online: true } }
    await openRoom({ id: 1 })
    await sendNow('hello')
    answers['chat/open?to='] = { me: 'u:ram', more: false, messages: [msg(4, 'u:ravi')], chat: { ...chat(2, 'ravi', 4), may: true, seen: 0, lastRead: 4, online: false } }
    const first = answers['chat/open']; delete answers['chat/open']
    await openRoom({ to: 'ravi' })
    answers['chat/open'] = first; delete answers['chat/open?to=']
    const wait = openRoom({ id: 1 })
    expect(now().room!.messages.map(m => m.id)).toEqual([5])
    expect(now().room!.waiting[0].text).toBe('hello')
    await wait
    forgetChat()
    openRoom({ id: 1 })
    expect(now().room!.messages).toEqual([])
  })
  test('the line of new messages', () => {
    const head = { ...chat(1, 'asha', 5), lastRead: 3 } as Parameters<typeof firstNew>[0]
    expect(firstNew(head, [msg(3), msg(4, 'u:ram'), msg(5)], true, 'u:ram')).toBe(5)
    expect(firstNew(head, [msg(4), msg(5)], true, 'u:ram')).toBe(0)
    expect(firstNew({ ...head, lastRead: 5 }, [msg(5)], false, 'u:ram')).toBe(0)
  })
  test('messages are joined in order and without doubles', () => {
    expect(join([msg(3), msg(4)], [msg(4), msg(1)]).map(m => m.id)).toEqual([1, 3, 4])
  })
  test('an event that came in two pieces is read once it is complete', () => {
    const [a, rest] = cut('data: {"type":"hello"}\n\n: alive\n\ndata: {"ty')
    expect(a).toEqual([{ type: 'hello' }])
    expect(cut(`${rest}pe":"hello"}\n\n`)).toEqual([[{ type: 'hello' }], ''])
  })
  test('a new message moves its chat to the top and counts once, without reading the list again', () => {
    api.mockClear()
    take({ type: 'message', chat: chat(2, 'ravi', 6), message: msg(6, 'u:ravi') })
    take({ type: 'message', chat: chat(2, 'ravi', 6), message: msg(6, 'u:ravi') })
    expect(now().chats.map(c => [c.id, c.unread])).toEqual([[2, 1], [1, 2]])
    expect(now().fresh).toBe(2)
    expect(api).not.toHaveBeenCalled()
  })
  test('a message of another chat never shows in the open one', async () => {
    answers['chat/open'] = { me: 'u:ram', more: false, messages: [msg(5)], chat: { ...chat(1, 'asha', 5), may: true, seen: 0, lastRead: 5, online: true } }
    await openRoom({ id: 1 })
    take({ type: 'message', chat: chat(2, 'ravi', 6), message: msg(6, 'u:ravi') })
    expect(now().room!.messages.map(m => m.id)).toEqual([5])
    take({ type: 'message', chat: chat(1, 'asha', 7), message: msg(7) })
    expect(now().room!.messages.map(m => m.id)).toEqual([5, 7])
    expect(now().room!.head!.seen).toBe(7)
    closeRoom()
  })
  test('a message that was not saved stays as not sent', async () => {
    answers['chat/open'] = { me: 'u:ram', more: false, messages: [msg(5)], chat: { ...chat(1, 'asha', 5), may: true, seen: 0, lastRead: 5, online: true } }
    await openRoom({ id: 1 })
    await sendNow('hello')
    expect(now().room!.waiting[0]).toMatchObject({ text: 'hello' })
    expect(now().room!.waiting[0].error).not.toBe('')
    expect(now().room!.messages.map(m => m.id)).toEqual([5])
    answers['chat/send'] = { chat: chat(1, 'asha', 8), message: msg(8, 'u:ram', 'hi') }
    await sendNow('hi'); delete answers['chat/send']
    expect(now().room!.messages.at(-1)!.text).toBe('hi')
    expect(now().room!.waiting).toHaveLength(1)
  })
  test('the other login starts with nothing of the one before', () => {
    forgetChat()
    expect(now()).toMatchObject({ me: '', chats: [], fresh: 0, room: undefined })
  })
})
