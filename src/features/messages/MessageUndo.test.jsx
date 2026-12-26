import { render } from '../../test/renderWithNotifications.jsx'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import { ActionConfirmationProvider } from '../../components/ActionConfirmationProvider.jsx'
import MessageUndo from './MessageUndo.jsx'
import { PortalData } from '../../hooks/usePortalData.js'

const base = Date.parse('2026-10-03T01:00:00Z')
const message = { id: 'message', title: 'Upcoming sessions deleted', undo: { id: 'operation', status: 'available', expiresAt: '2026-10-04T01:00:00Z', count: 3 } }
const show = (onUndo = vi.fn().mockResolvedValue({ status: 'undone' }), data = message) => {
  const view = render(<ActionConfirmationProvider><MessageUndo message={data} timeZone="Asia/Singapore" onUndo={onUndo} /></ActionConfirmationProvider>)
  return { ...view, onUndo }
}
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] }); vi.setSystemTime(base) })
afterEach(() => { cleanup(); vi.useRealTimers() })
it('shows a prominent Undo and deadline, requires confirmation and prevents duplicate clicks', async () => {
  const { onUndo } = show()
  expect(screen.getByText(/Until/)).toHaveTextContent('04/10/2026')
  const button = screen.getByRole('button', { name: 'Undo Upcoming sessions deleted' })
  expect(button).toHaveClass('primary-button')
  fireEvent.click(button); fireEvent.click(button)
  expect(screen.getAllByRole('dialog', { name: 'Undo session change?' })).toHaveLength(1)
  expect(screen.getByText(/all 3 affected sessions/)).toBeVisible()
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Confirm', description: 'Undo Change' })))
  expect(onUndo).toHaveBeenCalledExactlyOnceWith('message')
  expect(screen.getByRole('status')).toHaveTextContent('Undone')
})
it('cancels without submitting or changing the deadline', async () => {
  const { onUndo } = show()
  fireEvent.click(screen.getByRole('button', { name: 'Undo Upcoming sessions deleted' }))
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Cancel', exact: true })))
  expect(onUndo).not.toHaveBeenCalled(); expect(screen.getByRole('button', { name: 'Undo Upcoming sessions deleted' })).toBeEnabled()
})
it('expires at exactly 24 hours while the Message stays open', async () => {
  for (const statusOnly of [false, true]) {
    vi.setSystemTime(base)
    render(<ActionConfirmationProvider><MessageUndo message={message} statusOnly={statusOnly} /></ActionConfirmationProvider>)
    if (statusOnly) expect(screen.queryByRole('button')).not.toBeInTheDocument()
    await act(async () => vi.advanceTimersByTime(86400000))
    expect(screen.getByText('Undo expired')).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Undo Upcoming sessions deleted' })).not.toBeInTheDocument()
    cleanup()
  }
})
it('refuses confirmation if its 24-hour deadline passed while reviewing', async () => {
  const { onUndo } = show()
  const open = () => fireEvent.click(screen.getByRole('button', { name: 'Undo Upcoming sessions deleted' }))
  open()
  const decision = screen.getByRole('button', { name: 'Confirm', description: 'Undo Change' })
  await act(async () => vi.advanceTimersByTime(86400000))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.getByText('Undo expired')).toBeVisible()
  expect(screen.getByRole('alert')).toHaveTextContent('Undo expired after 24 hours.')
  fireEvent.click(decision)
  expect(onUndo).not.toHaveBeenCalled()

  // On a suspended device the clock can cross the deadline before the timer fires.
  cleanup()
  vi.setSystemTime(base)
  show(onUndo)
  open()
  vi.setSystemTime(base + 86400000)
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Confirm', description: 'Undo Change' })))
  expect(onUndo).not.toHaveBeenCalled()
  expect(screen.getByRole('alert')).toHaveTextContent('expired')
})
it('withdraws an Undo blocked during review with one explanation', () => {
  const { rerender, onUndo } = show()
  fireEvent.click(screen.getByRole('button', { name: 'Undo Upcoming sessions deleted' }))
  const blocked = { ...message, undo: { ...message.undo, status: 'blocked', reason: 'The session changed again.' } }
  rerender(<ActionConfirmationProvider><MessageUndo message={blocked} onUndo={onUndo} /></ActionConfirmationProvider>)
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByRole('alert')).toHaveTextContent('This Undo is no longer available.')
  expect(onUndo).not.toHaveBeenCalled()
})
it('keeps an unavailable Undo visible with its dependency reason', () => {
  show(undefined, { ...message, undo: { ...message.undo, status: 'blocked', reason: 'The session changed again.' } })
  expect(screen.getByRole('button', { name: 'Undo Upcoming sessions deleted' })).toBeDisabled()
  expect(screen.getByText('The session changed again.')).toBeVisible()
})
it('preserves retry feedback after failure without claiming the change was undone', async () => {
  const onUndo = vi.fn().mockRejectedValue(new Error('New booking conflicts'))
  show(onUndo); fireEvent.click(screen.getByRole('button', { name: 'Undo Upcoming sessions deleted' }))
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Confirm', description: 'Undo Change' })))
  expect(screen.getByRole('alert')).toHaveTextContent('New booking conflicts')
  expect(screen.getByRole('button', { name: 'Undo Upcoming sessions deleted' })).toBeEnabled()
  expect(screen.queryByText('Undone')).not.toBeInTheDocument()
})
it('keeps a private receipt check after the refreshed inbox reports Undone', async () => {
  const onUndo = vi.fn().mockResolvedValue({ status: 'undone' })
  const refreshed = { ...message, undo: { ...message.undo, status: 'undone' } }
  const panel = pendingId => <PortalData.Provider value={{ services: { peekRecovery: ({ resource }) => resource === 'messageUndo' && { pendingId } } }}>
    <ActionConfirmationProvider><MessageUndo message={refreshed} onUndo={onUndo} /></ActionConfirmationProvider>
  </PortalData.Provider>
  const view = render(panel('another-message'))
  expect(screen.getByRole('status')).toHaveTextContent('Undone')
  expect(screen.queryByRole('button')).not.toBeInTheDocument()
  expect(onUndo).not.toHaveBeenCalled()
  await act(async () => view.rerender(panel(message.id)))
  expect(screen.queryByRole('button')).toBeNull()
  expect(onUndo).toHaveBeenCalledExactlyOnceWith(message.id, { receiptOnly: true })
  expect(screen.getByRole('status')).toHaveTextContent('Undone')
})
it('does not submit a confirmation after its owning Message unmounts', async () => {
  function Host({ visible, onUndo }) { return <ActionConfirmationProvider>{visible && <MessageUndo message={message} onUndo={onUndo} />}</ActionConfirmationProvider> }
  const onUndo = vi.fn(); const view = render(<Host visible onUndo={onUndo} />)
  fireEvent.click(screen.getByRole('button', { name: 'Undo Upcoming sessions deleted' }))
  await act(async () => view.rerender(<Host visible={false} onUndo={onUndo} />))
  expect(screen.queryByRole('dialog', { name: 'Undo session change?' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Confirm', description: 'Undo Change' })).not.toBeInTheDocument()
  expect(onUndo).not.toHaveBeenCalled()
})
it('marks a supervised Undo as pending without claiming compensation or offering duplicate submission', async () => {
  const onUndo = vi.fn().mockRejectedValue(Object.assign(new Error('Submitted for Owner approval.'), { code: 'APPROVAL_PENDING', status: 409 }))
  show(onUndo)
  fireEvent.click(screen.getByRole('button', { name: 'Undo Upcoming sessions deleted' }))
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Confirm', description: 'Undo Change' })))
  expect(screen.getByRole('status')).toHaveTextContent('Undo submitted for Owner approval. The original change remains.')
  expect(screen.queryByText('Undone')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Undo Upcoming sessions deleted' })).not.toBeInTheDocument()
  expect(onUndo).toHaveBeenCalledExactlyOnceWith('message')
})

it('requires an explicit second confirmation for a pending available Undo', async () => {
  const onUndo = vi.fn().mockResolvedValue({ status: 'undone' })
  render(<PortalData.Provider value={{ services: { peekRecovery: () => ({ pendingId: message.id }) } }}>
    <ActionConfirmationProvider><MessageUndo message={message} onUndo={onUndo} /></ActionConfirmationProvider>
  </PortalData.Provider>)
  const undo = screen.getByRole('button', { name: 'Undo Upcoming sessions deleted' })
  expect(onUndo).not.toHaveBeenCalled()
  fireEvent.click(undo)
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Cancel' })))
  expect(onUndo).not.toHaveBeenCalled()
  fireEvent.click(undo)
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Confirm', description: 'Undo Change' })))
  expect(onUndo).toHaveBeenCalledExactlyOnceWith(message.id, { retryOnly: true })
  expect(screen.getByRole('status')).toHaveTextContent('Undone')
})
