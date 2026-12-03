import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import React from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { SEND_ABORT_MS } from '../chat-core/transport/sendTurn'
import { __resetForTests as resetDrafts } from '../utils/chatDrafts'
import { __resetForTests as resetPasteDrafts } from '../utils/chatPasteDrafts'

const { app, mockGet, mockPost } = vi.hoisted(() => ({
  app: { name: 'app-a' },
  mockGet: vi.fn(),
  mockPost: vi.fn(),
}))

vi.mock('../app-sdk/index', () => ({
  useAppApi: () => ({ get: mockGet, post: mockPost }),
  useAppInfo: () => ({ name: app.name, version: '0', permissions: { api: ['/api/chat'], events: [] } }),
}))

interface Row { role: string; content: string }
vi.mock('../app-sdk/ChatMessageList', () => ({
  default: React.forwardRef(function MockList({ messages }: { messages: Row[] }, ref: React.Ref<unknown>) {
    React.useImperativeHandle(ref, () => ({ scrollToBottom: () => {} }), [])
    return <ol>{messages.map((message, index) => <li key={index} data-role={message.role}>{message.content}</li>)}</ol>
  }),
}))

import ChatEmbed from '../app-sdk/ChatEmbed'

let queryClient: QueryClient
const input = () => screen.getByLabelText('Chat message') as HTMLTextAreaElement
const notices = () => screen.queryAllByRole('listitem').filter(row => row.getAttribute('data-role') === 'notice')

function embed(slot: string) {
  return <QueryClientProvider client={queryClient}><ChatEmbed slotKey={slot} /></QueryClientProvider>
}

async function mount(slot = 'slot-a') {
  let view!: ReturnType<typeof render>
  await act(async () => { view = render(embed(slot)) })
  return view
}

async function send(text: string) {
  await act(async () => { fireEvent.change(input(), { target: { value: text } }) })
  await act(async () => { fireEvent.click(screen.getByLabelText('Send message')) })
}

async function timeOutSend() {
  await act(async () => { await vi.advanceTimersByTimeAsync(SEND_ABORT_MS + 50) })
}

const lastSendId = () => (mockPost.mock.calls.at(-1)?.[1] as { meta?: { sendId?: string } })?.meta?.sendId

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  resetDrafts()
  resetPasteDrafts()
  app.name = 'app-a'
  vi.useFakeTimers()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  Element.prototype.scrollIntoView = vi.fn()
  mockGet.mockResolvedValue({ messages: [], running: false, title: '' })
  mockPost.mockReturnValue(new Promise(() => {}))
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('ChatEmbed persisted send tails', () => {
  it('rehydrates an unconfirmed send once and retires its restored draft when the poll proves delivery', async () => {
    const first = await mount()
    await send('hello')
    await timeOutSend()
    const sendId = lastSendId()
    expect(notices()).toHaveLength(1)
    expect(input().value).toBe('hello')
    first.unmount()

    await mount()
    expect(notices()).toHaveLength(1)
    expect(input().value).toBe('hello')

    mockGet.mockResolvedValue({
      messages: [{ role: 'user', content: 'hello', cls: '', meta: { sendId } }],
      running: true,
      title: '',
    })
    await act(async () => { await vi.advanceTimersByTimeAsync(5100) })
    expect(notices()).toHaveLength(0)
    expect(input().value).toBe('')
  })

  it('a composer submit after remount clears the stored tail', async () => {
    const first = await mount()
    await send('hello')
    await timeOutSend()
    first.unmount()

    const second = await mount()
    expect(notices()).toHaveLength(1)
    mockPost.mockResolvedValue({ ok: true })
    await act(async () => { fireEvent.click(screen.getByLabelText('Send message')) })
    await act(async () => { await vi.advanceTimersByTimeAsync(50) })
    expect(notices()).toHaveLength(0)
    second.unmount()

    await mount()
    expect(notices()).toHaveLength(0)
  })

  it('a re-prop to a slot shows the tail an earlier embed stored for it, with the text once', async () => {
    const first = await mount('slot-a')
    await send('hello')
    await timeOutSend()
    first.unmount()
    const view = await mount('slot-b')
    expect(notices()).toHaveLength(0)
    await act(async () => { view.rerender(embed('slot-a')) })
    expect(notices()).toHaveLength(1)
    expect(input().value).toBe('hello')
  })

  it('an app change on a mounted embed shows none of the old app\u2019s tails and stores none under the new app', async () => {
    const view = await mount('slot-a')
    await send('hello')
    await timeOutSend()
    expect(notices()).toHaveLength(1)
    app.name = 'app-b'
    await act(async () => { view.rerender(embed('slot-a')) })
    expect(notices()).toHaveLength(0)
    view.unmount()
    const otherApp = await mount('slot-a')
    expect(notices()).toHaveLength(0)
    otherApp.unmount()
    app.name = 'app-a'
    await mount('slot-a')
    expect(notices()).toHaveLength(1)
  })

  it('a send on another slot keeps the first slot\u2019s tail', async () => {
    const view = await mount('slot-a')
    await send('hello')
    await timeOutSend()
    await act(async () => { view.rerender(embed('slot-b')) })
    await send('other')
    await act(async () => { view.rerender(embed('slot-a')) })
    expect(notices()).toHaveLength(1)
    expect(input().value).toBe('hello')
    view.unmount()
    await mount('slot-a')
    expect(notices()).toHaveLength(1)
  })

  it('keeps stored tails isolated by app and slot', async () => {
    const first = await mount('slot-a')
    await send('hello')
    await timeOutSend()
    expect(notices()).toHaveLength(1)
    first.unmount()

    app.name = 'app-b'
    const otherApp = await mount('slot-a')
    expect(notices()).toHaveLength(0)
    otherApp.unmount()

    app.name = 'app-a'
    const otherSlot = await mount('slot-b')
    expect(notices()).toHaveLength(0)
    otherSlot.unmount()

    await mount('slot-a')
    expect(notices()).toHaveLength(1)
  })
})
