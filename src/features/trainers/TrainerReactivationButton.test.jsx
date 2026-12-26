import { afterEach, expect, it, vi } from 'vitest'
import { render } from '../../test/renderWithNotifications.jsx'
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { ActionConfirmationProvider } from '../../components/ActionConfirmationProvider.jsx'
import TrainerReactivationButton from './TrainerReactivationButton.jsx'

afterEach(cleanup)
const trainer = { id: 'trainer', name: 'Trainer One' }
const reviewed = { id: 'trainer', version: 2, accountId: null, accountVersion: null }
const show = props => render(<ActionConfirmationProvider><TrainerReactivationButton trainer={trainer} {...props} /></ActionConfirmationProvider>)

it('waits for account review and confirmation and prevents duplicate submissions', async () => {
  let finish
  const onReview = vi.fn().mockResolvedValue({ reviewed })
  const onReactivate = vi.fn(() => new Promise(resolve => { finish = resolve }))
  show({ onReview, onReactivate })
  fireEvent.click(screen.getByRole('button', { name: 'Reactivate Trainer' }))
  const dialog = screen.getByRole('dialog')
  expect(onReview).not.toHaveBeenCalled()
  expect(onReactivate).not.toHaveBeenCalled()
  fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm', description: 'Reactivate Trainer' }))
  await waitFor(() => expect(onReactivate).toHaveBeenCalledWith(reviewed))
  const original = screen.getByRole('button', { name: 'Reactivate Trainer' })
  expect(original).toBeDisabled()
  expect(original.querySelector('.saving-spinner')).toBeNull()
  expect(dialog.querySelectorAll('.saving-spinner')).toHaveLength(1)
  fireEvent.click(original)
  expect(onReview).toHaveBeenCalledTimes(1)
  expect(onReactivate).toHaveBeenCalledTimes(1)
  finish()
  await waitFor(() => expect(screen.queryByRole('button')).toBeNull())
})

it('pauses reactivation until access returns and waits for a fresh tap', async () => {
  const onReview = vi.fn().mockResolvedValue({ reviewed }), onReactivate = vi.fn()
  const view = checking => <ActionConfirmationProvider>
    <TrainerReactivationButton trainer={trainer} authorityPending={checking} onReview={onReview} onReactivate={onReactivate} />
  </ActionConfirmationProvider>
  const { rerender } = render(view(false))
  fireEvent.click(screen.getByRole('button', { name: 'Reactivate Trainer' }))
  const dialog = screen.getByRole('dialog'), confirm = within(dialog).getByRole('button', { name: 'Confirm' })
  rerender(view(true))
  expect(confirm).toBeDisabled()
  expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeEnabled()
  fireEvent.click(confirm)
  rerender(view(false))
  expect(screen.getByRole('dialog')).toBe(dialog)
  expect(confirm).toBeEnabled()
  expect(onReview).not.toHaveBeenCalled()
  fireEvent.click(confirm)
  await waitFor(() => expect(onReactivate).toHaveBeenCalledExactlyOnceWith(reviewed))
})

it('cancellation performs no write', async () => {
  const onReactivate = vi.fn()
  show({ onReview: async () => ({ reviewed }), onReactivate })
  fireEvent.click(screen.getByRole('button'))
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }))
  await waitFor(() => expect(screen.getByRole('button', { name: 'Reactivate Trainer' }).disabled).toBe(false))
  expect(onReactivate).not.toHaveBeenCalled()
})

it('withdraws a reactivation prompt when the Trainer changes before confirmation', () => {
  const onReactivate = vi.fn(), onReview = vi.fn()
  const button = version => <ActionConfirmationProvider>
    <TrainerReactivationButton trainer={{ ...trainer, status: 'inactive', version }} onReview={onReview} onReactivate={onReactivate} />
  </ActionConfirmationProvider>
  const app = render(button(1))
  fireEvent.click(screen.getByRole('button', { name: 'Reactivate Trainer' }))
  const confirm = screen.getByRole('button', { name: 'Confirm' })
  app.rerender(button(2))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByRole('alert')).toHaveTextContent('The trainer changed and your edits weren’t saved')
  fireEvent.click(confirm)
  expect(onReview).not.toHaveBeenCalled()
  expect(onReactivate).not.toHaveBeenCalled()
})

it('checks an uncertain request using the retained review without another confirmation', async () => {
  const onReview = vi.fn().mockResolvedValueOnce({ reviewed }).mockResolvedValue({ reviewed, uncertain: true })
  const onReactivate = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined)
  show({ onReview, onReactivate })
  fireEvent.click(screen.getByRole('button'))
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Confirm', description: 'Reactivate Trainer' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(screen.queryByRole('button', { name: /Check Reactivation/ })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Reactivate Trainer' }))
  await waitFor(() => expect(onReactivate).toHaveBeenCalledTimes(2))
  expect(onReactivate.mock.calls[1]).toEqual([reviewed, true])
  await waitFor(() => expect(screen.queryByRole('button')).toBeNull())
})
