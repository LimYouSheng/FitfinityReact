import { notificationHelp } from '../app/deviceNotifications.js'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { NotificationProvider } from '../components/NotificationProvider.jsx'
import { useMessageAlerts } from './useMessageAlerts.js'

function Portal(props) {
  useMessageAlerts(props)
  return <input aria-label="Draft" />
}
const show = props => <NotificationProvider><Portal {...props} /></NotificationProvider>
const page = (cursor, ...messages) => ({ cursor, messages, publicKey: null, bindings: [] })
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals() })

function sockets() {
  const opened = []
  vi.stubGlobal('WebSocket', class {
    constructor(url, protocols) {
      this.url = url
      this.protocols = protocols
      this.close = vi.fn()
      opened.push(this)
    }
  })
  return opened
}
const grant = { url: 'wss://example.test/live', ticket: 'opaque' }
const livePage = (cursor, ...ids) => ({ ...page(cursor, ...ids), live: true })

it('checks grants on every wake without losing the cursor or an unsaved field', async () => {
  vi.useFakeTimers()
  const opened = sockets()
  const readMessageAlerts = vi.fn().mockResolvedValueOnce(livePage('start')).mockResolvedValueOnce(livePage('first')).mockResolvedValueOnce(livePage('quiet')).mockResolvedValueOnce(livePage('second', 'edit')).mockResolvedValueOnce(livePage('third', 'more'))
  const props = { services: { readMessageAlerts, openMessageSocket: vi.fn().mockResolvedValue(grant) }, enabled: true, identity: 'user/1', refresh: vi.fn(async () => {}), navigate: vi.fn() }
  const view = render(show(props))
  await act(() => vi.advanceTimersByTimeAsync(0))
  expect(opened[0].protocols).toEqual(['fitfinity-v1', 'ticket.opaque'])
  await act(async () => opened[0].onopen())
  await act(() => vi.advanceTimersByTimeAsync(120000))
  expect(readMessageAlerts).toHaveBeenCalledTimes(2)
  expect(screen.queryByRole('status')).toBeNull()
  view.rerender(show({ ...props, editing: true }))
  fireEvent.change(screen.getByLabelText('Draft'), { target: { value: 'keep this' } })
  await act(async () => opened[0].onmessage({ data: 'messages' }))
  expect(readMessageAlerts).toHaveBeenLastCalledWith({ cursor: 'first', recheckAssignments: true })
  expect(screen.queryByRole('status')).toBeNull()
  expect(props.refresh).toHaveBeenCalledExactlyOnceWith({ passive: true, recheckGrants: 'signal' })
  await act(async () => opened[0].onmessage({ data: 'messages' }))
  expect(readMessageAlerts).toHaveBeenLastCalledWith({ cursor: 'quiet', recheckAssignments: true })
  expect(screen.getByLabelText('Draft')).toHaveValue('keep this')
  expect(props.refresh).toHaveBeenCalledTimes(2)
  expect(props.refresh).toHaveBeenLastCalledWith({ passive: true, recheckGrants: 'signal' })
  expect(props.navigate).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'View message' }))
  expect(props.navigate).toHaveBeenCalledWith('messages', { messageId: 'edit' })
  view.rerender(show(props))
  expect(props.refresh).toHaveBeenCalledTimes(2)
  await act(async () => opened[0].onmessage({ data: 'messages' }))
  expect(props.refresh).toHaveBeenCalledTimes(3)
  expect(screen.getByRole('status')).toHaveTextContent('New message received.')
  view.rerender(show({ ...props, enabled: false, identity: null }))
  expect(screen.queryByRole('status')).toBeNull()
})

it('ignores a response that arrives after account switch', async () => {
  const delayed = Promise.withResolvers()
  const props = { services: { readMessageAlerts: vi.fn().mockReturnValueOnce(delayed.promise).mockResolvedValue(page('b')) }, enabled: true, identity: 'a', refresh: vi.fn(), navigate: vi.fn() }
  const view = render(show(props))
  view.rerender(show({ ...props, identity: 'b' }))
  await act(async () => delayed.resolve(page('old', 'hidden')))
  expect(screen.queryByRole('status')).toBeNull()
  expect(props.refresh).not.toHaveBeenCalled()
})

it('recovers a disconnect and coalesces signals in flight without losing a commit', async () => {
  vi.useFakeTimers()
  const opened = sockets()
  const delayed = Promise.withResolvers()
  const readMessageAlerts = vi.fn().mockResolvedValueOnce(livePage('a')).mockReturnValueOnce(delayed.promise)
    .mockResolvedValueOnce(livePage('b')).mockResolvedValueOnce(livePage('c', 'caught-up'))
  const services = { readMessageAlerts, openMessageSocket: vi.fn().mockResolvedValue(grant) }
  const props = { services, enabled: true, identity: 'a', refresh: vi.fn(async () => {}), navigate: vi.fn() }
  const view = render(show(props))
  await act(() => vi.advanceTimersByTimeAsync(0))
  await act(async () => {
    opened[0].onopen()
    opened[0].onmessage({ data: 'messages' })
    opened[0].onmessage({ data: 'messages' })
  })
  expect(readMessageAlerts).toHaveBeenCalledTimes(2)
  await act(async () => delayed.resolve(livePage('pending')))
  expect(readMessageAlerts).toHaveBeenLastCalledWith({ cursor: 'pending', recheckAssignments: true })
  opened[0].onclose()
  await act(() => vi.advanceTimersByTimeAsync(1600))
  expect(services.openMessageSocket).toHaveBeenCalledTimes(2)
  await act(async () => opened[1].onopen())
  expect(readMessageAlerts).toHaveBeenLastCalledWith({ cursor: 'b' })
  expect(screen.getByRole('status')).toHaveTextContent('New message received.')
  view.unmount()
  expect(opened[1].close).toHaveBeenCalledOnce()
  opened[1].onclose()
  await act(() => vi.advanceTimersByTimeAsync(60000))
  expect(opened).toHaveLength(2)
})

it('never opens a socket for a retired login or polls a disabled deployment', async () => {
  vi.useFakeTimers()
  const opened = sockets()
  const pending = Promise.withResolvers()
  const readMessageAlerts = vi.fn().mockResolvedValueOnce(livePage('a')).mockResolvedValue(page('b'))
  const services = { readMessageAlerts, openMessageSocket: vi.fn().mockReturnValue(pending.promise) }
  const props = { services, enabled: true, identity: 'a', refresh: vi.fn(), navigate: vi.fn() }
  const view = render(show(props))
  await act(() => vi.advanceTimersByTimeAsync(0))
  view.rerender(show({ ...props, identity: 'b' }))
  await act(async () => pending.resolve(grant))
  await act(() => vi.advanceTimersByTimeAsync(120000))
  expect(opened).toHaveLength(0)
  expect(readMessageAlerts).toHaveBeenCalledTimes(2)
})

it('explains Android site settings without assuming an installed app entry', () => {
  expect(notificationHelp('Android Chrome/136')).toContain('Chrome, open Settings → Site settings')
  expect(notificationHelp('Android Chrome/136 SamsungBrowser/26')).toContain('your browser')
  expect(notificationHelp('iPhone Safari')).toContain('OneFitfinity Staff')
})

it('keeps a quiet wake pending across a failed alert read until the next successful reconnect', async () => {
  vi.useFakeTimers()
  const opened = sockets()
  const readMessageAlerts = vi.fn().mockResolvedValueOnce(livePage('initial')).mockResolvedValueOnce(livePage('usual'))
    .mockRejectedValueOnce(new Error('Temporary read failure')).mockResolvedValueOnce(livePage('restored'))
  const props = { services: { readMessageAlerts, openMessageSocket: vi.fn().mockResolvedValue(grant) }, enabled: true, identity: 'a', refresh: vi.fn().mockResolvedValue({}), navigate: vi.fn() }
  render(show(props))
  await act(() => vi.advanceTimersByTimeAsync(0))
  await act(async () => opened[0].onopen())
  await act(async () => opened[0].onmessage({ data: 'messages' }))
  expect(readMessageAlerts).toHaveBeenLastCalledWith({ cursor: 'usual', recheckAssignments: true })
  opened[0].onclose()
  await act(() => vi.advanceTimersByTimeAsync(1600))
  await act(async () => opened[1].onopen())
  expect(readMessageAlerts).toHaveBeenLastCalledWith({ cursor: 'usual', recheckAssignments: true })
  expect(props.refresh).toHaveBeenCalledOnce()
})

it('keeps a failed grant check through an edit and reconnect', async () => {
  vi.useFakeTimers()
  const opened = sockets()
  const readMessageAlerts = vi.fn().mockResolvedValueOnce(livePage('initial')).mockResolvedValueOnce(livePage('usual'))
    .mockResolvedValueOnce(livePage('quiet')).mockResolvedValueOnce(livePage('restored'))
  const services = { readMessageAlerts, openMessageSocket: vi.fn().mockResolvedValue(grant) }
  const refresh = vi.fn().mockRejectedValueOnce(new Error('Offline')).mockResolvedValue({})
  const props = { services, enabled: true, identity: 'a', refresh, navigate: vi.fn() }
  const view = render(show({ ...props, editing: true }))
  await act(() => vi.advanceTimersByTimeAsync(0))
  await act(async () => opened[0].onopen())
  await act(async () => opened[0].onmessage({ data: 'messages' }))
  expect(refresh).toHaveBeenCalledExactlyOnceWith({ passive: true, recheckGrants: 'signal' })
  view.rerender(show(props))
  await act(() => vi.advanceTimersByTimeAsync(0))
  expect(refresh).toHaveBeenCalledOnce()
  opened[0].onclose()
  await act(() => vi.advanceTimersByTimeAsync(1600))
  await act(async () => opened[1].onopen())
  expect(readMessageAlerts).toHaveBeenLastCalledWith({ cursor: 'quiet', recheckAssignments: true })
  expect(refresh).toHaveBeenCalledTimes(2)
})
