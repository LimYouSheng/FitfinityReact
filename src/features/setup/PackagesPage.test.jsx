import { CreationReturn } from '../../hooks/useCreationReturn.js'
import { render } from '../../test/renderWithNotifications.jsx'
import { mockPolicy } from '../../data/mockPolicy.js'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ActionConfirmationProvider } from '../../components/ActionConfirmationProvider.jsx'
import { EditGuardProvider } from '../../components/EditGuardProvider.jsx'

import { DEFAULT_PACKAGES } from '../../data/mockPackages.js'
import PackagesPage from './PackagesPage.jsx'

afterEach(cleanup)
const show = props => render(<CreationReturn value={{ reveal: (resource, result) => props.onNavigate?.(resource, result) }}><ActionConfirmationProvider><EditGuardProvider><PackagesPage policy={mockPolicy} packages={DEFAULT_PACKAGES} selectedId="new" onNavigate={() => {}} {...props} /></EditGuardProvider></ActionConfirmationProvider></CreationReturn>)

it('keeps invalid count text visible and accepts a custom integer with explicitly entered validity', async () => {
  const user = userEvent.setup(), onSave = vi.fn().mockResolvedValue({ id: 'custom' })
  show({ onSave })
  await user.type(screen.getByLabelText('Package name'), 'Custom count')
  const count = screen.getByLabelText('Package session count')
  expect(count).toHaveAttribute('inputmode', 'numeric')
  for (const invalid of ['0', '366', '1.5', '1e2']) {
    await user.clear(count); await user.type(count, invalid)
    await user.click(screen.getByRole('button', { name: 'Create Package', exact: true }))
    expect(count).toHaveValue(invalid)
    expect(count).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByText('Enter a whole number from 1 to 365.')).toBeVisible()
    expect(onSave).not.toHaveBeenCalled()
  }
  await user.clear(count); await user.type(count, '18')
  await user.type(screen.getByLabelText('Package validity in days'), '135')
  await user.click(screen.getByRole('button', { name: 'Create Package', exact: true }))
  const dialog = screen.getByRole('dialog', { name: 'Create Package?' })
  expect(dialog).toHaveTextContent('18 sessions over 135 days')
  await user.click(within(dialog).getByRole('button', { name: 'Confirm', description: 'Create Package', exact: true }))
  expect(onSave.mock.calls[0][0].draft.total).toBe(18)
})

it('requires a name, reviews the correct validity and saves only after confirmation', async () => {
  const user = userEvent.setup(), onSave = vi.fn().mockResolvedValue({ id: 'new-package' }), onNavigate = vi.fn()
  show({ onSave, onNavigate })
  await user.click(screen.getByRole('button', { name: 'Create Package', exact: true }))
  expect(screen.getByRole('textbox', { name: 'Package name' })).toHaveAttribute('aria-invalid', 'true')
  expect(onSave).not.toHaveBeenCalled()
  await user.type(screen.getByRole('textbox', { name: 'Package name' }), 'New package')
  await user.type(screen.getByRole('textbox', { name: 'Package session count' }), '36')
  await user.type(screen.getByLabelText('Package validity in days'), '270')
  expect(screen.queryByText(/Clients choose their weekly frequency/)).not.toBeInTheDocument()
  expect(screen.queryByText(/270-day validity/)).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Create Package', exact: true }))
  let dialog = screen.getByRole('dialog', { name: 'Create Package?' })
  expect(dialog).toHaveTextContent('36 sessions over 270 days')
  expect(onSave).not.toHaveBeenCalled()
  await user.click(within(dialog).getByRole('button', { name: 'Cancel', exact: true }))
  expect(screen.getByRole('textbox', { name: 'Package name' })).toHaveValue('New package')
  await user.click(screen.getByRole('button', { name: 'Create Package', exact: true }))
  dialog = screen.getByRole('dialog', { name: 'Create Package?' })
  await user.click(within(dialog).getByRole('button', { name: 'Confirm', description: 'Create Package', exact: true }))
  expect(onSave).toHaveBeenCalledExactlyOnceWith({ id: undefined, expectedVersion: undefined, draft: { name: 'New package', total: 36, validityDays: 270, status: 'active' } })
  await waitFor(() => expect(onNavigate).toHaveBeenCalledExactlyOnceWith('packages', { id: 'new-package' }))
})

it('retains values after a failed edit and retries with the same optimistic version', async () => {
  const user = userEvent.setup(), onSave = vi.fn().mockRejectedValueOnce(new Error('Storage full')).mockResolvedValue({ id: 'package-12' })
  show({ selectedId: 'package-12', onSave })
  await user.click(screen.getByRole('button', { name: 'Edit Package' }))
  const name = screen.getByRole('textbox', { name: 'Package name' })
  await user.clear(name); await user.type(name, 'Changed package')
  for (let attempt = 0; attempt < 2; attempt += 1) {
    await user.click(screen.getByRole('button', { name: 'Save Package', exact: true }))
    const dialog = screen.getByRole('dialog', { name: 'Save Package?' })
    await user.click(within(dialog).getByRole('button', { name: 'Confirm', description: 'Save Package', exact: true }))
    if (!attempt) { expect(await screen.findByRole('alert')).toHaveTextContent('Storage full'); expect(name).toHaveValue('Changed package') }
  }
  expect(onSave).toHaveBeenCalledTimes(2)
  expect(onSave.mock.calls[1][0]).toMatchObject({ id: 'package-12', expectedVersion: 1, draft: { name: 'Changed package', total: 12 } })
})


it('retains the reviewed edit version across refresh and uses current terms for a lifecycle action', async () => {
  const user = userEvent.setup(), onSave = vi.fn().mockRejectedValue(new Error('Record changed'))
  const original = { ...DEFAULT_PACKAGES[0], version: 1 }
  const props = { selectedId: original.id, onSave, onNavigate: () => {} }
  const view = packages => <ActionConfirmationProvider><EditGuardProvider><PackagesPage policy={mockPolicy} {...props} packages={packages} /></EditGuardProvider></ActionConfirmationProvider>
  const { rerender } = render(view([original]))
  await user.click(screen.getByRole('button', { name: 'Edit Package', exact: true }))
  const name = screen.getByLabelText('Package name')
  await user.clear(name); await user.type(name, 'My reviewed edit')
  rerender(view([{ ...original, version: 2, name: 'Remote update', total: 24 }]))
  await user.click(screen.getByRole('button', { name: 'Save Package', exact: true }))
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirm', description: 'Save Package', exact: true }))
  expect(onSave.mock.calls[0][0]).toMatchObject({ expectedVersion: 1, draft: { name: 'My reviewed edit' } })
  await screen.findByRole('alert')
  await user.click(screen.getByRole('button', { name: 'Cancel', exact: true }))
  rerender(view([{ ...original, version: 3, name: 'Latest terms', total: 36 }]))
  await user.click(screen.getByRole('button', { name: 'Deactivate Package', exact: true }))
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirm', description: 'Deactivate Package', exact: true }))
  expect(onSave.mock.calls[1][0]).toMatchObject({ expectedVersion: 3, draft: { name: 'Latest terms', total: 36, status: 'inactive' } })
})

it('does not navigate to a fabricated saved package after an approval submission', async () => {
  const user = userEvent.setup(), onNavigate = vi.fn()
  const onSave = vi.fn().mockRejectedValue(Object.assign(new Error('Pending approval'), { code: 'APPROVAL_PENDING', status: 409 }))
  show({ onSave, onNavigate })
  await user.type(screen.getByLabelText('Package name'), 'Reviewed package')
  await user.type(screen.getByLabelText('Package session count'), '18')
  await user.type(screen.getByLabelText('Package validity in days'), '135')
  await user.click(screen.getByRole('button', { name: 'Create Package', exact: true }))
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirm', description: 'Create Package', exact: true }))
  expect(await screen.findByRole('status')).toHaveTextContent('No changes have been applied.')
  expect(screen.queryByRole('button', { name: 'Create Package', exact: true })).not.toBeInTheDocument()
  expect(onNavigate).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'View Requests' }))
  expect(onNavigate).toHaveBeenCalledExactlyOnceWith('messages')
})

it('loads a direct off-page package with its real detail scaffold', async () => {
  const readPage = vi.fn().mockResolvedValue({ items: [{ id: 'selected', version: 3, name: 'Off-page package', total: 24, validityDays: 180, status: 'active' }], currentPage: 1, pageCount: 1, total: 1 })
  show({ selectedId: 'selected', packages: [], readPage })
  expect(screen.getByText('Package details')).toBeVisible()
  expect(screen.getByText('Loading package sessions…')).toBeVisible()
  expect(await screen.findByRole('heading', { name: 'Off-page package' })).toBeVisible()
  expect(readPage).toHaveBeenCalledWith({ resource: 'packages', subject: 'selected' })
  expect(screen.getByText('24')).toBeVisible()
})

it('keeps long pasted package names visible and rejects invalid validity days', async () => {
  const user = userEvent.setup(), onSave = vi.fn()
  show({ onSave })
  const name = screen.getByLabelText('Package name')
  await user.click(name)
  await user.paste('🌟'.repeat(81))
  await user.type(screen.getByLabelText('Package session count'), '30')
  await user.type(screen.getByLabelText('Package validity in days'), '3651')
  await user.click(screen.getByRole('button', { name: 'Create Package', exact: true }))
  expect(name).toHaveValue('🌟'.repeat(81))
  expect(name).toHaveAttribute('aria-invalid', 'true')
  expect(screen.getByLabelText('Package validity in days')).toHaveAttribute('aria-invalid', 'true')
  expect(onSave).not.toHaveBeenCalled()
})
