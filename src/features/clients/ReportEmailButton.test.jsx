import { render } from '../../test/renderWithNotifications.jsx'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { PortalData } from '../../hooks/usePortalData.js'
import { ApiError } from '../../services/apiClient.js'
import ReportEmailButton from '../../test/fixtures/ReportEmailButton.jsx'

import { ActionConfirmationProvider } from '../../components/ActionConfirmationProvider.jsx'

const notify = vi.hoisted(() => vi.fn())
vi.mock('../../components/NotificationProvider.jsx', async original => ({ ...await original(), useNotifications: () => ({ notify, dismissOwned: () => {} }) }))
afterEach(() => { cleanup(); vi.resetAllMocks() })
function setup() {
  const services = {
    prepareReportSharing: vi.fn().mockResolvedValue({}), retryReportSharing: vi.fn().mockResolvedValue({}),
    reviewReportEmail: vi.fn().mockResolvedValue({ expected: 'a'.repeat(64), recipients: [{ name: 'Client', email: 'client@example.test' }] }),
    sendReportEmail: vi.fn().mockResolvedValue({ queued: 1 }), recoverReportEmail: vi.fn(), retryReportEmail: vi.fn(),
  }
  render(<PortalData.Provider value={{ services }}><ActionConfirmationProvider><ReportEmailButton clientId="client" purchaseId="purchase" /></ActionConfirmationProvider></PortalData.Provider>)
  return services
}
it('requires recipient confirmation and reports queuing rather than delivery', async () => {
  const services = setup()
  const sent = Promise.withResolvers()
  services.sendReportEmail.mockReturnValueOnce(sent.promise)
  fireEvent.click(screen.getByRole('button', { name: 'Email Report' }))
  expect(screen.getByRole('button', { name: 'Email Report' }).querySelector('.saving-spinner')).toBeVisible()
  const dialog = await screen.findByRole('dialog', { name: 'Email progress report?' })
  await waitFor(() => expect(dialog).toHaveTextContent('client@example.test'))
  expect(screen.getByRole('dialog')).toBe(dialog)
  expect(services.prepareReportSharing).not.toHaveBeenCalled()
  expect(services.sendReportEmail).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Send Email' }))
  await waitFor(() => expect(services.sendReportEmail).toHaveBeenCalledTimes(1))
  expect(screen.getByRole('button', { name: 'Sending' }).querySelector('.saving-spinner')).toBeVisible()
  expect(notify).not.toHaveBeenCalled()
  sent.resolve({ queued: 1 })
  await waitFor(() => expect(dialog).not.toBeInTheDocument())
  expect(services.sendReportEmail).toHaveBeenCalledWith(expect.objectContaining({ targetId: 'client', purchaseId: 'purchase', expected: 'a'.repeat(64) }))
  expect(notify).toHaveBeenCalledWith({ message: 'Progress report email queued. Delivery is not yet confirmed.' })
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
})
it('cancelling recipient confirmation sends nothing', async () => {
  const services = setup()
  fireEvent.click(screen.getByRole('button', { name: 'Email Report' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }))
  await waitFor(() => expect(screen.getByRole('button', { name: 'Email Report' })).toBeEnabled())
  expect(services.sendReportEmail).not.toHaveBeenCalled()
  expect(notify).not.toHaveBeenCalled()
})
it('recovers uncertain approval preparation separately from an email submission', async () => {
  const services = setup()
  services.reviewReportEmail.mockRejectedValueOnce(new ApiError('REPORT_APPROVAL_REQUIRED', 'Approval required', 409))
  services.prepareReportSharing.mockRejectedValue(new ApiError('SAVE_UNCERTAIN', 'Check preparation'))
  fireEvent.click(screen.getByRole('button', { name: 'Email Report' }))
  const approval = await screen.findByRole('button', { name: 'Send Request' })
  expect(services.prepareReportSharing).not.toHaveBeenCalled()
  fireEvent.click(approval)
  await waitFor(() => expect(notify).toHaveBeenCalledWith(expect.objectContaining({ message: 'Check preparation' })))
  fireEvent.click(screen.getByRole('button', { name: 'Email Report' }))
  await waitFor(() => expect(services.retryReportSharing).toHaveBeenCalledTimes(1))
  expect(services.recoverReportEmail).not.toHaveBeenCalled()
  expect(services.retryReportEmail).not.toHaveBeenCalled()
  expect(services.sendReportEmail).not.toHaveBeenCalled()
})
