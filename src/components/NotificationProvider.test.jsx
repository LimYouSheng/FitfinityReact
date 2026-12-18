import { PORTAL_SESSION_ENDED } from '../hooks/usePortalData.js'
import { StrictMode } from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { NotificationProvider, useNotifications } from './NotificationProvider.jsx'
import { ActionConfirmationProvider } from './ActionConfirmationProvider.jsx'
import { EditGuardProvider, useEditGuard } from './EditGuardProvider.jsx'
import AppShell from './AppShell.jsx'

let notifications
function Consumer({ page = 'Draft' }) {
  notifications = useNotifications()
  return <input aria-label={page} />
}
const deferred = () => {
  let resolve, reject
  const promise = new Promise((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}
const show = (page = 'Draft') => render(<StrictMode><NotificationProvider><Consumer page={page} /></NotificationProvider></StrictMode>)
const advance = ms => act(() => vi.advanceTimersByTime(ms))
afterEach(() => { cleanup(); vi.useRealTimers() })

it('waits for persistence, returns the exact result and survives a component rerender without moving focus', async () => {
  const view = show(), action = deferred()
  const input = screen.getByRole('textbox')
  input.focus()
  const pending = notifications.runAction(() => action.promise, { message: 'Client created.' })
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  const created = { id: 'c-new' }
  await act(async () => { action.resolve(created); expect(await pending).toBe(created) })
  expect(input).toHaveFocus()
  expect(screen.getByRole('status')).toHaveTextContent('Client created.')
  const previous = deferred()
  const late = notifications.runAction(() => previous.promise, { message: 'Old page result' })
  act(() => notifications.clear({ preserveNotification: true }))
  await act(async () => { previous.resolve(); await late })
  expect(screen.getByRole('status')).toHaveTextContent('Client created.')
  view.rerender(<StrictMode><NotificationProvider><Consumer page="Profile" /></NotificationProvider></StrictMode>)
  expect(screen.getByRole('status')).toHaveTextContent('Client created.')
  fireEvent.click(screen.getByRole('button', { name: 'Dismiss notification' }))
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
})

it('shows a persistent red failure, rethrows it and replaces it only after a successful retry', async () => {
  vi.useFakeTimers(); show()
  const error = new Error('Storage full. Try again.')
  await act(async () => {
    await expect(notifications.runAction(() => Promise.reject(error), { message: 'Exercise saved.' })).rejects.toBe(error)
  })
  expect(screen.getByRole('alert').closest('.notification-banner')).toHaveAttribute('data-tone', 'error')
  expect(screen.getByRole('alert').closest('.notification-banner')).toHaveAttribute('data-timed', 'false')
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  advance(30000)
  expect(screen.getByRole('alert')).toHaveTextContent('Storage full.')
  await act(async () => { await notifications.runAction(() => Promise.resolve(), { message: 'Exercise saved.' }) })
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(screen.getByRole('status')).toHaveTextContent('Exercise saved.')
})

it('preserves remaining time across touch, mouse, pointer cancellation and keyboard focus', () => {
  vi.useFakeTimers(); show()
  act(() => notifications.notify({ tone: 'info', message: 'Request submitted.' }))
  const banner = screen.getByRole('status').closest('.notification-banner')
  expect(banner).toHaveAttribute('data-timed', 'true')
  banner.setPointerCapture = vi.fn()
  const pointer = (type, pointerType) => fireEvent(banner, Object.assign(new Event(type, { bubbles: true }), {
    pointerType, isPrimary: true, pointerId: 1, button: 0,
  }))
  advance(2000)
  pointer('pointerover', 'touch')
  pointer('pointerdown', 'touch')
  expect(banner).toHaveAttribute('data-timed', 'false')
  advance(8000)
  pointer('pointerup', 'touch')
  pointer('pointerout', 'touch')
  fireEvent.mouseEnter(banner)
  expect(banner).toHaveAttribute('data-timed', 'true')
  pointer('pointerover', 'mouse')
  expect(banner).toHaveAttribute('data-timed', 'false')
  advance(20000)
  expect(banner).toBeInTheDocument()
  pointer('pointerdown', 'mouse')
  expect(banner.setPointerCapture).toHaveBeenCalledWith(1)
  pointer('pointerup', 'mouse')
  expect(banner).toHaveAttribute('data-timed', 'true')
  pointer('pointerout', 'mouse')
  advance(1000)
  pointer('pointerdown', 'touch')
  pointer('pointercancel', 'touch')
  expect(banner).toHaveAttribute('data-timed', 'true')
  act(() => screen.getByRole('button', { name: 'Dismiss notification' }).focus())
  advance(20000)
  expect(banner).toBeInTheDocument()
  act(() => screen.getByRole('textbox').focus())
  expect(banner).toHaveAttribute('data-timed', 'true')
  advance(2999)
  expect(banner).toBeInTheDocument()
  advance(1)
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
})

it('replaces the previous banner and gives even an identical new message its full display time', () => {
  vi.useFakeTimers(); show()
  act(() => notifications.notify({ message: 'Details saved.' }))
  advance(5000)
  act(() => notifications.notify({ message: 'Details saved.' }))
  advance(1000)
  expect(screen.getAllByRole('status')).toHaveLength(1)
  advance(4999)
  expect(screen.getByRole('status')).toHaveTextContent('Details saved.')
  advance(1)
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
})

it('clears the previous identity and suppresses its late results while passive reads stay quiet', async () => {
  show()
  const previous = deferred()
  const pending = notifications.runAction(() => previous.promise, { message: 'Previous trainer saved.' })
  act(() => { notifications.notify({ message: 'Old notice' }); notifications.clear() })
  await act(async () => { previous.resolve(); await pending })
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  await act(async () => { await notifications.runAction(() => Promise.resolve(), null) })
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  const failed = deferred()
  const rejection = notifications.runAction(() => failed.promise, { message: 'Old save' }).catch(error => error)
  act(() => notifications.clear())
  await act(async () => { failed.reject(new Error('Previous identity error')); await rejection })
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

it('keeps banner dismissal outside the app edit lock and leaves the active draft intact', () => {
  function Editor() {
    const { setActiveEdit, activeEdit } = useEditGuard()
    const { notify } = useNotifications()
    return <div className="editing-section"><input aria-label="Draft" defaultValue="Keep me" />
      <button onClick={() => { setActiveEdit('Test draft'); notify({ tone: 'warning', message: 'Request rejected.' }) }}>Begin</button>
      <span>{activeEdit}</span>
    </div>
  }
  const user = { id: 'owner', role: 'owner', name: 'Owner' }
  render(<NotificationProvider><ActionConfirmationProvider><EditGuardProvider>
    <AppShell user={user} users={[user]} userId={user.id} route="clients" messages={[]}>
      <Editor />
    </AppShell>
  </EditGuardProvider></ActionConfirmationProvider></NotificationProvider>)
  fireEvent.click(screen.getByRole('button', { name: 'Begin' }))
  expect(document.querySelector('main .notification-banner')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Dismiss notification' }))
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  expect(screen.getByRole('textbox', { name: 'Draft' })).toHaveValue('Keep me')
  expect(screen.getByText('Test draft')).toBeVisible()
})

it('clears a resolved connection error without hiding an uncertain POST or unrelated failure', async () => {
  show()
  const fail = async (code, requestMethod) => {
    await act(async () => {
      await notifications.runAction(() => Promise.reject(Object.assign(new Error('Failure remains visible'), { code, requestMethod }))).catch(() => {})
    })
  }
  await fail('NETWORK_ERROR', 'GET')
  act(() => window.dispatchEvent(new Event('fitfinity:connection-restored')))
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  for (const [code, method] of [['NETWORK_ERROR', 'POST'], ['conflict', 'GET']]) {
    await fail(code, method)
    act(() => window.dispatchEvent(new Event('fitfinity:connection-restored')))
    expect(screen.getByRole('alert')).toHaveTextContent('Failure remains visible')
  }
})

it('keeps the latest receipt when the previous banner finishes leaving', async () => {
  show()
  const receipt = vi.fn()
  const exit = deferred()
  vi.stubGlobal('matchMedia', () => ({ matches: true }))
  try {
    act(() => notifications.notify({ message: 'Session postponed.', viewMessage: receipt }))
    const old = screen.getByRole('status').closest('.notification-banner')
    old.animate = vi.fn(() => ({ finished: exit.promise }))
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss notification' }))
    expect(old.inert).toBe(true)
    expect(receipt).not.toHaveBeenCalled()
    act(() => notifications.notify({ message: 'Session updated.', viewMessage: receipt }))
    await act(async () => { exit.resolve() })
    expect(screen.getByRole('status')).toHaveTextContent('Session updated.')
    fireEvent.click(screen.getByRole('button', { name: 'View message' }))
    expect(receipt).toHaveBeenCalledOnce()
    act(() => notifications.clear())
    expect(screen.queryByRole('button', { name: 'View message' })).toBeNull()
  } finally { vi.unstubAllGlobals() }
})

it('respects reduced motion and clears the shortcut on session end', () => {
  show()
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  try {
    act(() => notifications.notify({ message: 'Password reset.' }))
    expect(screen.queryByRole('button', { name: 'View message' })).toBeNull()
    const banner = screen.getByRole('status').closest('.notification-banner')
    banner.animate = vi.fn()
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss notification' }))
    expect(banner.animate).not.toHaveBeenCalled()
    expect(banner).not.toBeInTheDocument()
    act(() => notifications.notify({ message: 'Session postponed.', viewMessage: vi.fn() }))
    act(() => window.dispatchEvent(new Event(PORTAL_SESSION_ENDED)))
    expect(screen.queryByRole('button', { name: 'View message' })).toBeNull()
  } finally { vi.unstubAllGlobals() }
})

it('queues blue incoming messages behind confirmations, deduplicates by ID and retires on logout', () => {
  vi.useFakeTimers()
  show()
  const open = vi.fn()
  act(() => {
    notifications.notify({ message: 'Saved.', messageId: 'own' })
    notifications.receive(['own', 'first', 'second', 'first'], open)
  })
  expect(screen.getByRole('status')).toHaveTextContent('Saved.')
  advance(6000)
  expect(screen.getByRole('status')).toHaveTextContent('New message received.')
  expect(screen.getByRole('status').parentElement).toHaveClass('notification-info')
  fireEvent.click(screen.getByRole('button', { name: 'View message' }))
  expect(open).toHaveBeenCalledWith('first')
  expect(screen.getByRole('status')).toHaveTextContent('New message received.')
  act(() => window.dispatchEvent(new Event(PORTAL_SESSION_ENDED)))
  expect(screen.queryByRole('status')).toBeNull()
})
