import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { ActionConfirmationProvider } from '../../components/ActionConfirmationProvider.jsx'
import { clientDeactivationCommands } from '../../services/apiClientDeactivation.js'
import { ApiError } from '../../services/apiClient.js'
import { deactivationReview } from '../../test/clientLifecycleApi.js'
import ClientDeactivationButton from './ClientDeactivationButton.jsx'

afterEach(cleanup)
const reviewed = { id: 'client', version: 2, name: 'Client One', purchases: [{ id: 'purchase', status: 'active' }] }
const show = props => render(<ActionConfirmationProvider><ClientDeactivationButton {...props} /></ActionConfirmationProvider>)

it('waits for client/purchase review and confirmation and prevents duplicate submissions', async () => {
  let finish
  const onReview = vi.fn().mockResolvedValue({ reviewed })
  const onDeactivate = vi.fn(() => new Promise(resolve => { finish = resolve }))
  show({ onReview, onDeactivate })
  const start = screen.getByRole('button', { name: 'Deactivate Client' })
  fireEvent.click(start)
  const dialog = screen.getByRole('dialog')
  expect(start).toBeDisabled()
  expect(start).toHaveAccessibleName('Deactivate Client')
  expect(start.querySelector('.saving-spinner')).toBeNull()
  expect(within(dialog).getByRole('button', { name: 'Deactivate Client' })).toBeDisabled()
  await within(dialog).findByText(/1 active package/)
  expect(screen.getByRole('dialog')).toBe(dialog)
  expect(onDeactivate).not.toHaveBeenCalled()
  fireEvent.click(within(dialog).getByRole('button', { name: 'Deactivate Client' }))
  await waitFor(() => expect(onDeactivate).toHaveBeenCalledWith(reviewed))
  const opener = screen.getByRole('button', { name: 'Deactivate Client' })
  expect(opener).toBeDisabled()
  expect(document.querySelectorAll('.saving-spinner')).toHaveLength(1)
  expect(within(dialog).getByRole('button', { name: 'Deactivating' })).toBeDisabled()
  fireEvent.click(opener)
  expect(onReview).toHaveBeenCalledTimes(1)
  expect(onDeactivate).toHaveBeenCalledTimes(1)
  finish()
  await waitFor(() => expect(screen.queryByRole('button')).toBeNull())
})

it('cancellation performs no write', async () => {
  const onDeactivate = vi.fn()
  show({ onReview: async () => ({ reviewed }), onDeactivate })
  fireEvent.click(screen.getByRole('button'))
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }))
  await waitFor(() => expect(screen.getByRole('button', { name: 'Deactivate Client' }).disabled).toBe(false))
  expect(onDeactivate).not.toHaveBeenCalled()
})

it('checks an uncertain request using the retained review without another confirmation', async () => {
  const onReview = vi.fn().mockResolvedValueOnce({ reviewed }).mockResolvedValue({ reviewed, uncertain: true })
  const onDeactivate = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined)
  show({ onReview, onDeactivate })
  fireEvent.click(screen.getByRole('button'))
  await screen.findByText(/1 active package/)
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Deactivate Client' }))
  const dialog = screen.getByRole('dialog')
  const button = await within(dialog).findByRole('button', { name: 'Deactivate Client' })
  expect(onDeactivate).toHaveBeenCalledTimes(1)
  expect(onReview).toHaveBeenCalledTimes(1)
  fireEvent.click(button)
  await waitFor(() => expect(onDeactivate).toHaveBeenCalledTimes(2))
  expect(onDeactivate.mock.calls[1]).toEqual([reviewed, true])
  await waitFor(() => expect(screen.queryByRole('button')).toBeNull())
})

it('never submits a retained deactivation just by opening the review', async () => {
  const onDeactivate = vi.fn()
  show({ onReview: async () => ({ reviewed, uncertain: true }), onDeactivate })
  fireEvent.click(screen.getByRole('button', { name: 'Deactivate Client' }))
  await screen.findByText(/1 active package/)
  expect(onDeactivate).not.toHaveBeenCalled()
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }))
  expect(onDeactivate).not.toHaveBeenCalled()
})

it.each([['preflight', 503], ['preflight', 423], ['write', 423]])(
  'keeps the reviewed client after a temporary %s failure (%s) without inventing a receipt', async (stage, status) => {
    const review = deactivationReview()
    const verification = vi.fn().mockResolvedValue({ user: { role: 'owner' }, sessionGeneration: 0 })
    const get = vi.fn().mockResolvedValue(review)
    const post = vi.fn().mockResolvedValue({ id: review.id, version: review.version + 1, status: 'inactive' })
    const service = clientDeactivationCommands({ get, post }, verification)
    const onDeactivate = vi.fn((value, retryOnly) => service.save({ id: review.id, reviewed: value, retryOnly }, 0))
    show({ onReview: () => service.review({ id: review.id, expectedVersion: review.version }, 0), onDeactivate })
    fireEvent.click(screen.getByRole('button', { name: 'Deactivate Client' }))
    const dialog = screen.getByRole('dialog')
    const button = within(dialog).getByRole('button', { name: 'Deactivate Client' })
    await waitFor(() => expect(button).toBeEnabled())
    const failure = new ApiError(status === 423 ? 'DAILY_MFA_REQUIRED' : 'service_unavailable', 'Verification interrupted.', status)
    const step = stage === 'preflight' ? verification : post
    step.mockRejectedValueOnce(failure)
    fireEvent.click(button)
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Deactivate Client' })).toBeEnabled())
    expect(screen.getByRole('dialog')).toBe(dialog)
    expect(onDeactivate).toHaveBeenCalledTimes(1)
    expect(post).toHaveBeenCalledTimes(stage === 'preflight' ? 0 : 1)
    fireEvent.click(button)
    await waitFor(() => expect(dialog).not.toBeInTheDocument())
    expect(onDeactivate.mock.calls).toEqual([[review], [review]])
    expect(get).toHaveBeenCalledOnce()
    expect(post).toHaveBeenCalledTimes(stage === 'preflight' ? 1 : 2)
  })
