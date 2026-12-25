import { render } from '../../test/renderWithNotifications.jsx'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import OwnerProfilePage from './OwnerProfilePage.jsx'
import { ActionConfirmationProvider } from '../../components/ActionConfirmationProvider.jsx'
import { EditGuardProvider } from '../../components/EditGuardProvider.jsx'

const record = { id: 'owner', version: 1, name: 'Owner Original', email: 'owner@example.test', phone_country_code: '+65', phone_number: '91234567', birthday: '1990-01-02', gender: 'Other' }
afterEach(cleanup)
function show(saveProfile, emailAuth) {
  const onSaved = vi.fn().mockResolvedValue(undefined)
  render(<ActionConfirmationProvider><EditGuardProvider><OwnerProfilePage user={{ id: 'owner', role: 'owner', name: record.name }} services={{ ownerService: { getProfile: vi.fn().mockResolvedValue(record), saveProfile } }} today="2026-11-27" emailAuth={emailAuth} onSaved={onSaved} /></EditGuardProvider></ActionConfirmationProvider>)
  return onSaved
}

it('uses shared contact fields and saves the reviewed version while keeping email read-only', async () => {
  const save = vi.fn(async input => ({ ...record, ...input.details, version: 2 }))
  let resolveStatus
  const onSaved = show(save, { pendingEmailChange: vi.fn(() => new Promise(resolve => { resolveStatus = resolve })) })
  const emailRow = within(await screen.findByRole('region', { name: 'Owner login email' }))
  expect(document.querySelector('.profile-identity-card .eyebrow')).toHaveTextContent(/^Profile$/)
  expect([...document.querySelectorAll('.profile-fields > .info-row > span:first-child')].map(el => el.textContent))
    .toEqual(['Name', 'Mobile Number', 'Email', 'Birthday', 'Gender', 'Role'])
  expect(screen.getByText('+65 9123 4567')).toBeVisible()
  expect(emailRow.getByText('Email', { exact: true })).toBeVisible()
  expect(emailRow.getByText(record.email)).toBeVisible()
  const pencil = await emailRow.findByRole('button', { name: 'Change Login Email' })
  expect(pencil).toBeEnabled()
  expect(emailRow.queryByText('Checking email verification…')).not.toBeInTheDocument()
  expect(pencil.textContent).toBe('')
  expect(pencil.querySelector('svg')).not.toBeNull()
  await userEvent.click(pencil)
  expect(emailRow.getByText('Current email')).toBeVisible()
  expect(emailRow.getByRole('button', { name: 'Close' })).toBeEnabled()
  expect(emailRow.queryByRole('button', { name: 'Send code' })).toBeNull()
  resolveStatus(null)
  await waitFor(() => expect(emailRow.getByLabelText('New Owner login email')).toBeEnabled())
  expect(screen.getByRole('button', { name: 'Edit', exact: true })).toBeDisabled()
  expect(emailRow.queryByText('New login email')).toBeNull()
  expect(emailRow.getByRole('button', { name: 'Cancel' })).toHaveClass('secondary-button')
  expect(emailRow.getByRole('button', { name: 'Send code', exact: true })).toHaveClass('email-verify-arrow')
  const candidate = emailRow.getByLabelText('New Owner login email')
  await userEvent.type(candidate, 'cancelled@example.test')
  await userEvent.click(emailRow.getByRole('button', { name: 'Cancel' }))
  await userEvent.click(emailRow.getByRole('button', { name: 'Change Login Email' }))
  expect(emailRow.getByLabelText('New Owner login email')).toHaveValue('')
  await userEvent.click(emailRow.getByRole('button', { name: 'Cancel' }))
  await userEvent.click(await screen.findByRole('button', { name: 'Edit', exact: true }))
  expect(screen.getByLabelText('Owner email')).toHaveAttribute('readonly')
  expect(screen.getByLabelText('Owner email')).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Save', exact: true })).toHaveClass('primary-button')
  expect(screen.getByRole('button', { name: 'Cancel', exact: true })).toHaveClass('secondary-button')
  expect(screen.getByLabelText('Owner phone country code')).toHaveValue('+65')
  expect(screen.getByLabelText('Owner phone number')).toHaveValue('91234567')
  await userEvent.clear(screen.getByLabelText('Owner name'))
  await userEvent.click(screen.getByRole('button', { name: 'Save', exact: true }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Profile not saved. Enter the staff name.')
  expect(save).not.toHaveBeenCalled()
  await userEvent.type(screen.getByLabelText('Owner name'), 'Updated Owner')
  expect(screen.queryByRole('alert')).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: 'Save', exact: true }))
  expect(save).not.toHaveBeenCalled()
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirm', description: 'Save Changes' }))
  expect(await screen.findByRole('heading', { name: 'Updated Owner' })).toBeVisible()
  expect(save).toHaveBeenCalledExactlyOnceWith({ id: 'owner', expectedVersion: 1, details: { name: 'Updated Owner', email: record.email, phone_country_code: '+65', phone_number: '91234567', birthday: record.birthday, gender: record.gender } })
  expect(onSaved).toHaveBeenCalledOnce()
})

it('locks an uncertain save to its original fields and retries the same reviewed input', async () => {
  const save = vi.fn().mockRejectedValueOnce(new Error('Connection lost')).mockResolvedValue({ ...record, version: 2 })
  show(save)
  await userEvent.click(await screen.findByRole('button', { name: 'Edit', exact: true }))
  await userEvent.click(screen.getByRole('button', { name: 'Save', exact: true }))
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirm', description: 'Save Changes' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Connection lost')
  expect(screen.getByLabelText('Owner name')).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Cancel', exact: true })).toBeDisabled()
  expect(screen.queryByRole('button', { name: /Check|Retry|Resume/ })).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(await screen.findByRole('button', { name: 'Edit', exact: true })).toBeVisible()
  expect(save.mock.calls[1][0]).toEqual(save.mock.calls[0][0])
})
