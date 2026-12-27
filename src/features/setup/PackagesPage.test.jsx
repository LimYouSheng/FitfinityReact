import { CreationReturn } from '../../hooks/useCreationReturn.js'
import { render } from '../../test/renderWithNotifications.jsx'
import { mockPolicy } from '../../data/mockPolicy.js'
import { afterEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ActionConfirmationProvider } from '../../components/ActionConfirmationProvider.jsx'
import { EditGuardProvider } from '../../components/EditGuardProvider.jsx'

import { DEFAULT_PACKAGES } from '../../data/mockPackages.js'
import PackagesPage from './PackagesPage.jsx'

afterEach(cleanup)
const show = props => render(<CreationReturn value={{ reveal: (resource, result) => props.onNavigate?.(resource, result) }}><ActionConfirmationProvider><EditGuardProvider><PackagesPage policy={mockPolicy} packages={DEFAULT_PACKAGES} selectedId="new" onNavigate={() => {}} {...props} /></EditGuardProvider></ActionConfirmationProvider></CreationReturn>)

it.each([['active', 'Active', 'green'], ['inactive', 'Inactive', 'neutral']])('uses the same %s badge on the catalogue and package details', (status, label, tone) => {
  const item = { ...DEFAULT_PACKAGES[0], status }
  const list = show({ packages: [item], selectedId: null })
  expect(screen.getByText(label)).toHaveClass('status-badge', tone)
  list.unmount()
  show({ packages: [item], selectedId: item.id })
  expect(screen.getByText(label)).toHaveClass('status-badge', tone)
})

it('shows one session and one day in the list, detail and status confirmation', () => {
  const one = { ...DEFAULT_PACKAGES[0], name: 'One visit', total: 1, validityDays: 1 }
  const list = show({ packages: [one], selectedId: null })
  const caption = screen.getByText('1 session · 1 day')
  expect(caption).toBeVisible()
  expect(caption.firstChild.textContent).toBe('1')
  expect(caption.firstChild.nextSibling.textContent).toBe(' session · ')
  list.unmount()
  show({ packages: [one], selectedId: one.id })
  expect(screen.getByText('1 day')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Deactivate Package' }))
  expect(screen.getByRole('dialog')).toHaveTextContent('with 1 session over 1 day without')
})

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


it('binds the first Save to the reviewed terms and uses current terms for a later lifecycle action', async () => {
  const user = userEvent.setup(), onSave = vi.fn().mockRejectedValue({ status: 409, code: 'state_conflict', message: 'Record changed' })
  const original = { ...DEFAULT_PACKAGES[0], version: 1 }
  const props = { selectedId: original.id, onSave, onNavigate: () => {} }
  const view = packages => <ActionConfirmationProvider><EditGuardProvider><PackagesPage policy={mockPolicy} {...props} packages={packages} /></EditGuardProvider></ActionConfirmationProvider>
  const { rerender } = render(view([original]))
  await user.click(screen.getByRole('button', { name: 'Edit Package', exact: true }))
  const name = screen.getByLabelText('Package name')
  await user.clear(name); await user.type(name, 'My reviewed edit')
  rerender(view([{ ...original, version: 2, name: 'Remote update', total: 24 }]))
  await user.click(screen.getByRole('button', { name: 'Save Package', exact: true }))
  expect(screen.getByRole('dialog')).not.toHaveTextContent('Remote update')
  expect(screen.getByRole('dialog')).toHaveTextContent('My reviewed edit')
  expect(onSave).not.toHaveBeenCalled()
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirm', description: 'Save Package', exact: true }))
  expect(onSave.mock.calls[0][0]).toMatchObject({ expectedVersion: 1, draft: { name: 'My reviewed edit', total: original.total } })
  expect(await screen.findByRole('alert')).toHaveTextContent('The package changed and your edits weren’t saved')
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(name).toHaveValue('My reviewed edit')
  await user.click(screen.getByRole('button', { name: 'Cancel', exact: true }))
  rerender(view([{ ...original, version: 3, name: 'Latest terms', total: 36 }]))
  await user.click(screen.getByRole('button', { name: 'Deactivate Package', exact: true }))
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Deactivate Package', exact: true }))
  expect(onSave.mock.calls[1][0]).toMatchObject({ expectedVersion: 3, draft: { name: 'Latest terms', total: 36, status: 'inactive' } })
})

it.each([true, false])('keeps the package draft mounted and shows fresh terms before a new decision (cached %s)', async cached => {
  const previous = { ...DEFAULT_PACKAGES[0], name: 'Original terms' }
  const updated = { ...previous, name: 'Other device', version: 4, status: 'inactive', total: 60, validityDays: 365 }
  let resume
  const latest = new Promise(done => { resume = done })
  const readPage = vi.fn(async query => ({ items: [query.revalidate ? await latest : previous] }))
  const readCurrent = vi.fn(() => latest)
  const onSave = vi.fn().mockRejectedValueOnce({ status: 409, code: 'state_conflict', commandPending: false, message: 'Package changed.' })
    .mockResolvedValue({ ...updated, version: 5 })
  show({ packages: [previous], selectedId: previous.id, onSave, ...(cached ? { readPage } : { readCurrent }) })
  fireEvent.click(await screen.findByRole('button', { name: 'Edit Package' }))
  const name = screen.getByLabelText('Package name')
  fireEvent.change(name, { target: { value: 'My package' } })
  const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save Package', exact: true }))
  save()
  fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))
  if (cached) await waitFor(() => expect(readPage).toHaveBeenLastCalledWith({ resource: 'packages', subject: previous.id, revalidate: true }))
  else await waitFor(() => expect(readCurrent).toHaveBeenCalledOnce())
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(document.querySelectorAll('.saving-spinner')).toHaveLength(0)
  await act(async () => resume(updated))
  expect(screen.getByRole('alert')).toHaveTextContent('The package changed and your edits weren’t saved — review the latest details before trying again.')
  expect(screen.getByLabelText('Package name')).toBe(name)
  expect(name).toHaveValue('My package')
  expect(onSave).toHaveBeenCalledOnce()
  save()
  const dialog = screen.getByRole('dialog')
  for (const text of ['My package', 'Other device', '60', '365', 'Inactive']) expect(dialog).toHaveTextContent(text)
  fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm' }))
  await waitFor(() => expect(onSave).toHaveBeenCalledTimes(2))
  expect(onSave.mock.calls[1][0]).toEqual({ id: previous.id, expectedVersion: 4, draft: { ...onSave.mock.calls[0][0].draft, status: 'inactive' } })
})

it('shows the original package terms when a delayed lifecycle save and a newer version coexist', async () => {
  const entry = { ...DEFAULT_PACKAGES[0], name: 'New terms', version: 3, total: 60, validityDays: 365 }
  const retained = { id: entry.id, expectedVersion: 1, statusOnly: true, draft: { name: 'Original terms', total: 24, validityDays: 120, status: 'inactive' } }
  const onSave = vi.fn().mockResolvedValue({ ...entry, version: 2 })
  show({ packages: [entry], selectedId: entry.id, retained, onSave })
  fireEvent.click(screen.getByRole('button', { name: 'Deactivate Package', exact: true }))
  const dialog = screen.getByRole('dialog')
  expect(dialog).toHaveTextContent('Original terms')
  expect(dialog).toHaveTextContent('24 sessions over 120 days')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Deactivate Package' }))
  await waitFor(() => expect(onSave).toHaveBeenCalledExactlyOnceWith({ ...retained, retryOnly: true }))
})

it.each(['permission', 'status'])('does not submit a cancelled or superseded package decision after the %s changes', async change => {
  const first = DEFAULT_PACKAGES[0]
  const onSave = vi.fn()
  const node = changed => <ActionConfirmationProvider><EditGuardProvider>
    <PackagesPage selectedId={first.id} readOnly={changed && change === 'permission'} onSave={onSave} policy={mockPolicy}
      packages={[changed && change === 'status' ? { ...first, version: 2, status: 'inactive' } : first]} />
  </EditGuardProvider></ActionConfirmationProvider>
  const app = render(node(false))
  fireEvent.click(screen.getByRole('button', { name: 'Deactivate Package' }))
  const confirm = within(screen.getByRole('dialog')).getByRole('button', { name: 'Deactivate Package' })
  app.rerender(node(true))
  if (change === 'permission') {
    expect(confirm).toBeEnabled()
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }))
  }
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Deactivate Package' })).toBeNull()
  await act(async () => fireEvent.click(confirm))
  expect(onSave).not.toHaveBeenCalled()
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

it.each([['active', 'Deactivate Package'], ['inactive', 'Reactivate Package']])('loads an off-page %s package without guessing its status action', async (status, action) => {
  const readPage = vi.fn().mockResolvedValue({ items: [{ id: 'selected', version: 3, name: 'Off-page package', total: 24, validityDays: 180, status }], currentPage: 1, pageCount: 1, total: 1 })
  const { container } = show({ selectedId: 'selected', packages: [], readPage })
  expect(screen.getByText('Package details')).toBeVisible()
  expect(container.querySelector('.package-terms .action-icon')).toHaveAttribute('aria-hidden', 'true')
  expect(screen.getByText('Loading package sessions…')).toBeVisible()
  expect(screen.queryByRole('button', { name: /^(Deactivate|Reactivate) Package$/ })).toBeNull()
  expect(await screen.findByRole('heading', { name: 'Off-page package' })).toBeVisible()
  expect(screen.getByRole('button', { name: action })).toBeEnabled()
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

it('pauses the package decision while refreshing the selected template and retires it on a changed version', async () => {
  const item = DEFAULT_PACKAGES[0], check = Promise.withResolvers(), onSave = vi.fn()
  const readPage = vi.fn().mockResolvedValueOnce({ items: [item] }).mockReturnValueOnce(check.promise)
  const view = revision => <ActionConfirmationProvider><EditGuardProvider>
    <PackagesPage policy={mockPolicy} selectedId={item.id} readPage={readPage} revision={revision} onSave={onSave} />
  </EditGuardProvider></ActionConfirmationProvider>
  const { rerender } = render(view(1))
  fireEvent.click(await screen.findByRole('button', { name: 'Edit Package' }))
  fireEvent.change(screen.getByLabelText('Package name'), { target: { value: 'Longer package' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save Package' }))
  const confirm = await screen.findByRole('button', { name: 'Confirm' })
  rerender(view(2))
  expect(confirm).toBeDisabled()
  expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' })).toBeEnabled()
  await act(async () => check.resolve({ items: [{ ...item, name: 'Other device', version: 88 }] }))
  expect(screen.getByRole('alert')).toHaveTextContent('The package changed and your edits weren’t saved')
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByLabelText('Package name')).toHaveValue('Longer package')
  expect(onSave).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Save Package' }))
  expect(screen.getByRole('dialog')).toHaveTextContent('Other device')
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }))
  expect(onSave).not.toHaveBeenCalled()
})

it('uses the latest checked package terms for a status change after a conflict', async () => {
  const item = DEFAULT_PACKAGES[0]
  const previous = { ...item, version: 2, name: 'Earlier terms', total: 24, validityDays: 90 }
  const current = { ...item, version: 3, name: 'Current terms', total: 36, validityDays: 120 }
  const readPage = vi.fn().mockResolvedValueOnce({ items: [item] }).mockResolvedValueOnce({ items: [previous] }).mockResolvedValue({ items: [current] })
  const onSave = vi.fn().mockRejectedValueOnce({ status: 409, code: 'state_conflict' }).mockResolvedValue({ ...current, status: 'inactive', version: 4 })
  const view = revision => <ActionConfirmationProvider><EditGuardProvider>
    <PackagesPage policy={mockPolicy} selectedId={item.id} onNavigate={() => {}} readPage={readPage} revision={revision} onSave={onSave} />
  </EditGuardProvider></ActionConfirmationProvider>
  const { rerender } = render(view(1))
  await screen.findByRole('heading', { name: item.name })
  fireEvent.click(screen.getByRole('button', { name: 'Deactivate Package' }))
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Deactivate Package' }))
  await screen.findByRole('heading', { name: previous.name })
  rerender(view(2))
  await screen.findByRole('heading', { name: current.name })
  fireEvent.click(screen.getByRole('button', { name: 'Deactivate Package' }))
  const review = screen.getByRole('dialog')
  expect(review).toHaveTextContent('“Current terms” with 36 sessions over 120 days')
  expect(within(review).getAllByRole('term').map(term => term.textContent)).toEqual(['Status'])
  expect(onSave).toHaveBeenCalledOnce()
  fireEvent.click(within(review).getByRole('button', { name: 'Deactivate Package' }))
  await waitFor(() => expect(onSave).toHaveBeenLastCalledWith({
    id: item.id, expectedVersion: 3, statusOnly: true, draft: { name: current.name, total: 36, validityDays: 120, status: 'inactive' },
  }))
})

it.each(['new', 'edit'])('protects only changed fields in a %s package and skips unchanged Save on Enter', mode => {
  const onSave = vi.fn(), item = DEFAULT_PACKAGES[0]
  show({ selectedId: mode === 'new' ? 'new' : item.id, onSave })
  if (mode === 'edit') fireEvent.click(screen.getByRole('button', { name: 'Edit Package' }))
  const guarded = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }))
  const count = screen.getByLabelText('Package session count')
  const initial = count.value
  const save = screen.getByRole('button', { name: mode === 'edit' ? 'Save Package' : 'Create Package' })
  expect(guarded()).toBe(false)
  if (mode === 'edit') expect(save).toBeDisabled()
  fireEvent.change(count, { target: { value: '18' } })
  expect(guarded()).toBe(true)
  expect(save).toBeEnabled()
  fireEvent.change(count, { target: { value: initial } })
  expect(guarded()).toBe(false)
  if (mode === 'edit') {
    expect(save).toBeDisabled()
    fireEvent.submit(count.form)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(onSave).not.toHaveBeenCalled()
  } else expect(save).toBeEnabled()
})

it('focuses the first invalid package field and clears each corrected error individually', () => {
  show()
  const create = screen.getByRole('button', { name: 'Create Package' })
  const name = screen.getByLabelText('Package name')
  const count = screen.getByLabelText('Package session count')
  fireEvent.click(create)
  expect(name).toHaveFocus()
  fireEvent.change(name, { target: { value: 'Valid name' } })
  expect(name).toHaveAttribute('aria-invalid', 'false')
  expect(count).toHaveAttribute('aria-invalid', 'true')
  fireEvent.click(create)
  expect(count).toHaveFocus()
  fireEvent.change(count, { target: { value: '0' } })
  expect(count).toHaveAttribute('aria-invalid', 'true')
  fireEvent.change(count, { target: { value: '20' } })
  expect(count).toHaveAttribute('aria-invalid', 'false')
  fireEvent.click(create)
  expect(screen.getByLabelText('Package validity in days')).toHaveFocus()
})
