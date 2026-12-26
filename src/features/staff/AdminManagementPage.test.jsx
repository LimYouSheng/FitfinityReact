import { render } from '../../test/renderWithNotifications.jsx'
import { afterEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react'
import { ActionConfirmationProvider } from '../../components/ActionConfirmationProvider.jsx'
import { EditGuardProvider } from '../../components/EditGuardProvider.jsx'
import { ADMIN_APPROVAL_FIELDS } from '../../app/adminApprovals.js'
import AdminManagementPage from './AdminManagementPage.jsx'

afterEach(cleanup)
it('uses bounded Admin pages without first loading the complete directory', async () => {
  const getAll = vi.fn()
  const readPage = vi.fn().mockResolvedValue({ items: [{ id: 'one', role: 'admin', status: 'active', details: { name: 'Paged Admin', email: 'paged@example.test', gender: 'Other' } }], currentPage: 1, pageCount: 1, total: 1 })
  render(<AdminManagementPage services={{ staffService: { getAll } }} readPage={readPage} />)
  expect(await screen.findByText('Paged Admin')).toBeVisible()
  expect(getAll).not.toHaveBeenCalled()
  expect(readPage).toHaveBeenCalledExactlyOnceWith({ page: 1, query: '', status: 'all', gender: '' })
  fireEvent.click(screen.getByRole('button', { name: 'List filters' }))
  fireEvent.change(screen.getByRole('combobox', { name: 'Filter admins by status' }), { target: { value: 'inactive' } })
  await act(async () => {})
  expect(readPage).toHaveBeenLastCalledWith({ page: 1, query: '', status: 'inactive', gender: '' })
})
it('keeps an uncertain Admin policy save frozen until the original attempt is recovered', async () => {
  const record = { id: 'admin', role: 'admin', version: 1, status: 'active',
    details: { name: 'Test Admin', email: 'admin@example.test', phone_country_code: '+65', phone_number: '91234567', birthday: '1990-01-01', gender: 'Other' },
    approvalNeeded: Object.fromEntries(ADMIN_APPROVAL_FIELDS.map(([area]) => [area, ['exerciseLibrary', 'content'].includes(area)])),
  }
  const changed = { ...record, version: 2, dangerZone: { trainerRates: false, remuneration: true, trainerGrants: false, resetTrainerAuthenticators: true }, approvalNeeded: { ...record.approvalNeeded, content: false, trainerAssignment: true } }
  const update = vi.fn().mockRejectedValueOnce(new Error('Lost response')).mockResolvedValue(changed)
  const peekRecovery = vi.fn(() => update.mock.calls.length === 1 ? update.mock.calls[0][0] : null)
  render(<ActionConfirmationProvider><EditGuardProvider><AdminManagementPage viewerRole="owner" selectedId="admin" today="2026-10-31" services={{ peekRecovery, staffService: { getById: async () => record, update } }} /></EditGuardProvider></ActionConfirmationProvider>)
  await screen.findByRole('heading', { name: 'Test Admin', exact: true })
  fireEvent.click(screen.getByRole('button', { name: 'Permissions', exact: true }))
  expect(screen.queryByText(/Role: Admin\./)).not.toBeInTheDocument()
  const toggle = name => within(screen.getByRole('region', { name })).getByRole('button', { name })
  expect(screen.queryAllByRole('checkbox')).toHaveLength(0)
  for (const name of ['Default', 'Library & Content', 'Danger Zone']) {
    const button = toggle(name)
    expect(button).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(button)
    expect(button).toHaveAttribute('aria-expanded', 'true')
  }
  const defaults = within(screen.getByRole('region', { name: 'Default' }))
  expect(defaults.getAllByRole('heading', { level: 4 }).map(node => node.textContent)).toEqual(['Clients', 'Trainers', 'Sessions', 'Packages'])
  const boxes = screen.getAllByRole('checkbox')
  expect(boxes).toHaveLength(15)
  expect(boxes.slice(0, 11).map(box => box.labels[0].textContent)).toEqual([
    'Add and Edit Clients', 'Manage Health Forms', 'Manage Client Packages', 'Deactivate and Reactivate Clients',
    'Add and Edit Trainers', 'Change Package Trainer', 'Deactivate and Reactivate Trainers',
    'Manage Sessions and Schedules', 'Manage Package Catalogue', 'Manage Exercise Library', 'Manage Content',
  ])
  expect(boxes.map(box => box.checked)).toEqual([...Array(9).fill(true), ...Array(6).fill(false)])
  expect(screen.getAllByRole('button', { name: /^About / })).toHaveLength(15)
  fireEvent.click(screen.getByRole('button', { name: 'About Manage Sessions and Schedules' }))
  expect(screen.getByRole('tooltip')).toHaveTextContent('recordings')
  fireEvent.keyDown(document, { key: 'Escape' })
  expect(screen.queryByRole('tooltip')).toBeNull()
  const danger = within(screen.getByRole('region', { name: 'Danger Zone' }))
  expect(danger.getAllByRole('checkbox')).toHaveLength(4)
  expect(danger.getByRole('checkbox', { name: /^Manage Trainer Permissions/ })).toBeDisabled()
  expect(danger.getByText('Edit individual permissions on Trainer profiles.')).toBeVisible()
  for (const checkbox of danger.getAllByRole('checkbox')) {
    expect(checkbox).not.toBeChecked()
    expect(checkbox).toBeDisabled()
  }
  expect(within(screen.getByRole('region', { name: 'Clients', exact: true })).getAllByRole('checkbox')).toHaveLength(4)
  expect(screen.getByRole('checkbox', { name: 'Manage Content', exact: true })).not.toBeChecked()
  expect(screen.getByRole('checkbox', { name: 'Manage Exercise Library', exact: true })).not.toBeChecked()
  fireEvent.click(screen.getByRole('button', { name: 'Edit', exact: true }))
  const assignment = () => defaults.getByRole('checkbox', { name: 'Change Package Trainer' })
  fireEvent.click(assignment())
  fireEvent.click(toggle('Default'))
  expect(defaults.queryAllByRole('checkbox')).toHaveLength(0)
  fireEvent.click(danger.getByRole('checkbox', { name: /Manage Remuneration/ }))
  fireEvent.click(danger.getByRole('checkbox', { name: /Reset Trainer Authenticators/ }))
  fireEvent.click(toggle('Danger Zone'))
  expect(danger.queryAllByRole('checkbox')).toHaveLength(0)
  fireEvent.click(screen.getByRole('checkbox', { name: 'Manage Content', exact: true }))
  fireEvent.click(toggle('Danger Zone'))
  expect(danger.getByRole('checkbox', { name: /Reset Trainer Authenticators/ })).toBeChecked()
  fireEvent.click(toggle('Danger Zone'))
  fireEvent.click(screen.getByRole('button', { name: 'Save', exact: true }))
  fireEvent.click(within(await screen.findByRole('dialog', { name: 'Update permissions?' })).getByRole('button', { name: 'Confirm', description: 'Save', exact: true }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Lost response')
  expect(screen.getByRole('button', { name: 'Cancel', exact: true })).toBeEnabled()
  expect(screen.getByRole('button', { name: 'Deactivate Admin' })).toBeDisabled()
  expect(screen.getByRole('checkbox', { name: 'Manage Content', exact: true })).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: 'Overview', exact: true }))
  expect(screen.getByRole('heading', { name: 'Permissions', exact: true })).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Cancel', exact: true }))
  expect(screen.getByRole('checkbox', { name: 'Manage Content', exact: true })).not.toBeChecked()
  fireEvent.click(screen.getByRole('button', { name: 'Edit', exact: true }))
  expect(peekRecovery).toHaveBeenLastCalledWith({ resource: 'admins', id: 'admin' })
  expect(screen.getByRole('checkbox', { name: 'Manage Content', exact: true })).toBeChecked()
  expect(screen.getByRole('checkbox', { name: 'Manage Content', exact: true })).toBeDisabled()
  expect(update).toHaveBeenCalledTimes(1)
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Save' })) })
  await screen.findByRole('button', { name: 'Edit', exact: true })
  expect(screen.getByRole('checkbox', { name: 'Manage Content', exact: true })).toBeChecked()
  expect(update).toHaveBeenCalledTimes(2)
  fireEvent.click(toggle('Default'))
  expect(assignment()).not.toBeChecked()
  expect(defaults.getAllByRole('checkbox')).toHaveLength(9)
  expect(toggle('Danger Zone')).toHaveAttribute('aria-expanded', 'false')
  fireEvent.click(toggle('Danger Zone'))
  expect(danger.getByRole('checkbox', { name: /Manage Remuneration/ })).toBeChecked()
  expect(danger.getByRole('checkbox', { name: /Reset Trainer Authenticators/ })).toBeChecked()
  expect(update.mock.calls[0][0].body.dangerZone).toEqual(changed.dangerZone)
  expect(update.mock.calls[0][0].body.approvalNeeded).toEqual(changed.approvalNeeded)
  expect(update.mock.calls[1][0]).toEqual({ ...update.mock.calls[0][0], retryOnly: true })
  const deactivate = screen.getByRole('button', { name: 'Deactivate Admin', exact: true })
  expect(deactivate).toHaveClass('profile-menu-danger')
  fireEvent.click(deactivate)
  const dialog = await screen.findByRole('dialog', { name: 'Deactivate Test Admin?' })
  expect(within(dialog).getByRole('button', { name: 'Deactivate Admin', exact: true })).toHaveClass('danger-button')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel', exact: true }))
  expect(update).toHaveBeenCalledTimes(2)
})

function adminRecord(id, name, gender = 'Female', status = 'active') {
  return { id, role: 'admin', version: 1, status,
    details: { name, email: `${id}@example.test`, phone_country_code: '+65', phone_number: '91234567', birthday: '1990-01-01', gender },
    approvalNeeded: Object.fromEntries(ADMIN_APPROVAL_FIELDS.map(([area]) => [area, false])),
  }
}

it('keeps list and profile responses bound to the selected route during click-through and Back', async () => {
  const record = adminRecord('first', 'First Admin')
  let finishDetail
  const getById = vi.fn(() => new Promise(resolve => { finishDetail = resolve }))
  const services = { staffService: { getAll: vi.fn().mockResolvedValue([record]), getById } }
  const onNavigate = vi.fn()
  const view = selectedId => <ActionConfirmationProvider><EditGuardProvider><AdminManagementPage services={services} selectedId={selectedId} onNavigate={onNavigate} today="2026-11-03" /></EditGuardProvider></ActionConfirmationProvider>
  const { rerender } = render(view())
  await screen.findByText('First Admin')
  rerender(view('first'))
  expect(screen.getByRole('heading', { name: 'General Information' })).toBeVisible()
  expect(screen.getByRole('heading', { name: 'Loading admin name…' })).toBeVisible()
  await act(async () => finishDetail(record))
  expect(screen.getByRole('heading', { name: 'First Admin' })).toBeVisible()
  expect(document.querySelector('.profile-identity-card .eyebrow')).toHaveTextContent(/^Admin$/)
  expect([...document.querySelectorAll('.profile-fields > .info-row > span:first-child')].map(el => el.textContent))
    .toEqual(['Name', 'Mobile Number', 'Email', 'Birthday', 'Gender', 'Role'])
  expect(screen.getByRole('heading', { name: 'General Information' })).toBeVisible()
  rerender(view())
  await screen.findByText('First Admin')
  expect(screen.queryByRole('heading', { name: 'General Information' })).not.toBeInTheDocument()
})

it('filters and paginates Admin records independently and opens the selected result', async () => {
  const records = Array.from({ length: 12 }, (_, i) => adminRecord(`admin${i}`, `Admin ${String(i).padStart(2, '0')}`, i % 2 ? 'Male' : 'Female', i === 11 ? 'inactive' : 'active'))
  const fullName = 'Alexandra '.repeat(12) + 'Tan'
  records[2] = adminRecord('admin2', fullName)
  const onNavigate = vi.fn()
  render(<AdminManagementPage services={{ staffService: { getAll: async () => records } }} onNavigate={onNavigate} />)
  await screen.findByRole('button', { name: 'View Admin 00' })
  const list = screen.getByLabelText('Admin list')
  expect(within(list).getAllByRole('button', { name: /^View / })).toHaveLength(10)
  fireEvent.click(screen.getByRole('button', { name: 'Next' }))
  expect(within(list).getAllByRole('button', { name: /^View / })).toHaveLength(2)
  fireEvent.click(screen.getByRole('button', { name: 'List filters' }))
  fireEvent.change(screen.getByLabelText('Filter admins by status'), { target: { value: 'inactive' } })
  expect(within(list).getAllByRole('button', { name: /^View / })).toHaveLength(1)
  fireEvent.change(screen.getByLabelText('Filter admins by gender'), { target: { value: 'Female' } })
  expect(screen.getByText('No matching admins.')).toBeVisible()
  fireEvent.change(screen.getByLabelText('Filter admins by status'), { target: { value: 'all' } })
  expect(within(list).getAllByRole('button', { name: /^View / })).toHaveLength(6)
  const search = screen.getByLabelText('Search admin')
  const fullQuery = '𠀀' + 'a'.repeat(199)
  fireEvent.change(search, { target: { value: fullQuery + 'x' } })
  expect(search).toHaveValue(fullQuery)
  fireEvent.change(search, { target: { value: 'admin2@example.test' } })
  fireEvent.click(within(screen.getByRole('listbox')).getByRole('option'))
  expect(search).toHaveValue(fullName)
  expect(within(list).getByRole('button', { name: `View ${fullName}` })).toBeVisible()
  fireEvent.change(search, { target: { value: 'admin4@example.test' } })
  fireEvent.click(within(list).getByRole('button', { name: 'View Admin 04' }))
  expect(onNavigate).toHaveBeenCalledWith('admins/admin4')
})

it('opens Admin status confirmation from the menu and recovers only the reviewed version', async () => {
  const original = adminRecord('a', 'Jamie Tan')
  const disabled = { ...original, status: 'inactive', version: 2 }
  const update = vi.fn().mockRejectedValueOnce(new Error('Lost response')).mockResolvedValueOnce(disabled).mockResolvedValueOnce({ ...original, version: 3 })
  render(<ActionConfirmationProvider><EditGuardProvider><AdminManagementPage selectedId="a" services={{ staffService: { getById: async () => original, update } }} /></EditGuardProvider></ActionConfirmationProvider>)
  const press = async (name, context = screen) => fireEvent.click(await context.findByRole('button', { name, exact: true }))
  await screen.findByRole('heading', { name: 'Jamie Tan' })
  expect(screen.queryByRole('button', { name: 'Back to Admin' })).toBeNull()
  await press('Deactivate Admin')
  await press('Deactivate Admin', within(await screen.findByRole('dialog', { name: 'Deactivate Jamie Tan?' })))
  await screen.findByRole('alert')
  expect(screen.getByRole('button', { name: 'Edit' })).toBeDisabled()
  expect(screen.queryByRole('button', { name: /Check Deactivation/ })).toBeNull()
  await press('Deactivate Admin')
  await press('Reactivate Admin')
  await press('Confirm', within(await screen.findByRole('dialog', { name: 'Reactivate Jamie Tan?' })))
  await screen.findByRole('button', { name: 'Deactivate Admin' })
  expect(update.mock.calls.map(([args]) => args.body)).toEqual([
    { operation: 'deactivate', expectedVersion: 1 },
    { operation: 'deactivate', expectedVersion: 1 },
    { operation: 'reactivate', expectedVersion: 2 },
  ])
})

it('restores interrupted Admin details on the matching profile with the original version and phone', async () => {
  const record = adminRecord('a', 'Original Admin')
  const update = vi.fn().mockRejectedValueOnce(Object.assign(new Error('Lost reply'), { commandPending: true })).mockResolvedValue({ ...record, version: 2 })
  const peekRecovery = vi.fn(({ id }) => id === 'a' ? update.mock.calls[0]?.[0] : null)
  const services = { peekRecovery, staffService: { getById: async ({ id }) => id === 'a' ? record : adminRecord(id, 'Other Admin'), update } }
  const view = selectedId => <ActionConfirmationProvider><EditGuardProvider><AdminManagementPage viewerRole="owner" selectedId={selectedId} today="2026-10-31" services={services} /></EditGuardProvider></ActionConfirmationProvider>
  const { rerender } = render(view('a'))
  const press = name => fireEvent.click(screen.getByRole('button', { name, exact: true }))
  await screen.findByRole('heading', { name: 'Original Admin' })
  press('Edit')
  fireEvent.change(screen.getByLabelText('Admin phone number'), { target: { value: '98765432' } })
  press('Save')
  fireEvent.click(await screen.findByRole('button', { name: 'Confirm' }))
  await screen.findByText('Lost reply')
  press('Cancel')
  rerender(view('b'))
  await screen.findByRole('heading', { name: 'Other Admin' })
  press('Edit')
  expect(screen.getByLabelText('Admin phone number')).toHaveValue('91234567')
  expect(screen.getByLabelText('Admin phone number')).toBeEnabled()
  press('Cancel')
  record.version = 4
  rerender(view('a'))
  await screen.findByRole('heading', { name: 'Original Admin' })
  press('Edit')
  expect(screen.getByLabelText('Admin phone number')).toHaveValue('98765432')
  expect(screen.getByLabelText('Admin phone number')).toBeDisabled()
  expect(update).toHaveBeenCalledTimes(1)
  await act(async () => press('Save'))
  expect(update.mock.calls[1][0]).toEqual({ ...update.mock.calls[0][0], retryOnly: true })
  expect(update.mock.calls[1][0].body.expectedVersion).toBe(1)
})

it.each(['details', 'approvals'])('blocks another %s save when the fresh Admin profile is inactive', async operation => {
  const record = { id: 'admin', role: 'admin', version: 1, status: 'active',
    details: { name: 'Test Admin', email: 'admin@example.test', phone_country_code: '+65', phone_number: '91234567', birthday: '1990-01-01', gender: 'Other' },
    approvalNeeded: Object.fromEntries(ADMIN_APPROVAL_FIELDS.map(([area]) => [area, false])),
  }
  const getById = vi.fn().mockResolvedValueOnce(record).mockResolvedValue({ ...record, version: 2, status: 'inactive' })
  const update = vi.fn().mockRejectedValue({ code: 'state_conflict', status: 409, message: 'Admin changed.' })
  render(<ActionConfirmationProvider><EditGuardProvider><AdminManagementPage viewerRole="owner" selectedId="admin" today="2026-10-31"
    services={{ staffService: { getById, update } }} /></EditGuardProvider></ActionConfirmationProvider>)
  const click = name => fireEvent.click(screen.getByRole('button', { name, exact: true }))
  await screen.findByRole('heading', { name: record.details.name })
  if (operation === 'approvals') click('Permissions')
  click('Edit')
  if (operation === 'details') fireEvent.change(screen.getByLabelText('Admin name'), { target: { value: 'My draft' } })
  click('Save')
  click('Confirm')
  await screen.findByRole('alert')
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
  if (operation === 'details') expect(screen.getByLabelText('Admin name')).toHaveValue('My draft')
  click('Cancel')
  expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull()
  expect(update).toHaveBeenCalledOnce()
})

it.each(['details', 'approvals'])('checks the newer Admin profile before the next %s decision', async operation => {
  const record = { id: 'admin', role: 'admin', version: 1, status: 'active',
    details: { name: 'Test Admin', email: 'admin@example.test', phone_country_code: '+65', phone_number: '91234567', birthday: '1990-01-01', gender: 'Other' },
    approvalNeeded: Object.fromEntries(ADMIN_APPROVAL_FIELDS.map(([area]) => [area, false])),
  }
  const current = { ...record, version: 3, details: { ...record.details, name: 'Other admin' } }
  const update = vi.fn().mockRejectedValueOnce({ status: 409, code: 'state_conflict', message: 'Review changes.' }).mockResolvedValue({ ...current, version: 4 })
  const getById = vi.fn().mockResolvedValueOnce(record).mockResolvedValue(current)
  render(<ActionConfirmationProvider><EditGuardProvider><AdminManagementPage viewerRole="owner" selectedId="admin" today="2026-10-31"
    services={{ staffService: { getById, update } }} /></EditGuardProvider></ActionConfirmationProvider>)
  const click = name => fireEvent.click(screen.getByRole('button', { name, exact: true }))
  await screen.findByRole('heading', { name: record.details.name })
  if (operation === 'approvals') click('Permissions')
  click('Edit')
  if (operation === 'approvals') {
    click('Library & Content')
    fireEvent.click(screen.getByRole('checkbox', { name: 'Manage Content' }))
  } else fireEvent.change(screen.getByLabelText('Admin name'), { target: { value: 'Draft name' } })
  click('Save')
  click('Confirm')
  await screen.findByRole('alert')
  expect(getById).toHaveBeenLastCalledWith({ id: 'admin', fresh: true })
  expect(update).toHaveBeenCalledOnce()
  click('Save')
  expect(screen.getByRole('dialog')).toHaveTextContent(operation === 'approvals' ? 'Manage Content' : current.details.name)
  await act(async () => click('Confirm'))
  expect(update.mock.calls[1][0].body).toEqual({ ...update.mock.calls[0][0].body, expectedVersion: 3 })
})
