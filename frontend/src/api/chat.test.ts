import { beforeEach, describe, expect, test, vi } from 'vitest'

const api = vi.fn()
vi.mock('../login/server', () => ({ api: (...a: unknown[]) => api(...a), openLine: vi.fn(), getFile: vi.fn(), upload: vi.fn(), why: String, ApiError: class extends Error { constructor(m: string, readonly status = 0) { super(m) } } }))
vi.stubGlobal('document', { hidden: false })
const { ApiError } = await import('../login/server')
const { closeRoom, react, cut, firstNew, forgetChat, join, loadList, now, openRoom, sendNow, take } = await import('./chat')

const msg = (id: number, from = 'v:V1:c1', text = `m${id}`) => ({ id, from, name: from.slice(2), text, on: '2027-01-01T10:00:00Z', form: `f${id}`, kept: '', document: null })
const chat = (id: number, title: string, last: number) => ({ id, title, order: title, vendor: 'Fabrics', last })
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
    answers['chat/open?order='] = { me: 'u:ram', more: false, messages: [msg(4, 'u:ravi')], chat: { ...chat(2, 'ravi', 4), may: true, seen: 0, lastRead: 4, online: false } }
    const first = answers['chat/open']; delete answers['chat/open']
    await openRoom({ order: 'ravi' })
    answers['chat/open'] = first; delete answers['chat/open?order=']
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
  test('a changed message is another one everywhere: in the chat, in its answers, in the pins and in the list', async () => {
    const answer = { ...msg(6), reply: { id: 5, from: 'v:V1:c1', name: 'x', text: 'm5', file: '' } }
    answers['chat/open'] = { me: 'u:ram', more: false, messages: [msg(5), answer], chat: { ...chat(1, 'asha', 5), may: true, seen: 0, delivered: 0, lastRead: 6, online: true, pinned: [{ id: 5, from: 'v:V1:c1', name: 'x', text: 'm5', file: '' }] } }
    await openRoom({ id: 1 })
    take({ type: 'changed', chat: 1, message: { ...msg(5), text: '', deleted: true } })
    const r = now().room!
    expect([r.messages[0].deleted, r.messages[1].reply!.deleted, r.messages[1].reply!.text, r.head!.pinned![0].deleted, now().chats.find(c => c.id === 1)!.message!.deleted]).toEqual([true, true, '', true, true])
    take({ type: 'delivered', chat: 1, person: 'v:V1:c1', last: 6 }); take({ type: 'delivered', chat: 2, person: 'v:V1:c1', last: 9 })
    expect(now().room!.head!.delivered).toBe(6)
  })
  test('a reaction that the server refuses goes away again', async () => {
    answers['chat/open'] = { me: 'u:ram', more: false, messages: [msg(5)], chat: { ...chat(1, 'asha', 5), may: true, seen: 0, lastRead: 5, online: true } }
    await openRoom({ id: 1 })
    const going = react(now().room!.messages[0], '👍')
    expect(now().room!.messages[0].reactions).toEqual({ 'u:ram': ['👍', ''] })
    await expect(going).rejects.toThrow()
    expect(now().room!.messages[0].reactions).toBeUndefined()
  })
  test('what was written without a connection goes once by itself, with the same key', async () => {
    answers['chat/open'] = { me: 'u:ram', more: false, messages: [msg(5)], chat: { ...chat(1, 'asha', 5), may: true, seen: 0, lastRead: 5, online: true } }
    await openRoom({ id: 1 })
    const sent: string[] = []
    const old = api.getMockImplementation()!
    api.mockImplementation(async (path: string, _how: string, body: { form: string }) => {
      if (path !== 'chat/send') return old(path)
      sent.push(body.form)
      if (sent.length === 1) throw new ApiError('gone', 0)
      return { chat: chat(1, 'asha', 8), message: { ...msg(8, 'u:ram', 'hi'), form: body.form } }
    })
    await sendNow('hi')
    expect(now().room!.waiting[0].offline).toBe(true)
    take({ type: 'hello' }); take({ type: 'hello' })
    await vi.waitFor(() => expect(now().room!.waiting).toEqual([]))
    expect([sent.length, sent[0] === sent[1], now().room!.messages.length]).toEqual([2, true, 2])
  })
  test('the other login starts with nothing of the one before', () => {
    forgetChat()
    expect(now()).toMatchObject({ me: '', chats: [], fresh: 0, room: undefined })
  })
})
