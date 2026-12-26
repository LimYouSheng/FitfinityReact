import AppShell from '../../components/AppShell.jsx'
import { render } from '../../test/renderWithNotifications.jsx'
import { afterEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import OwnerProfilePage from './OwnerProfilePage.jsx'
import { ActionConfirmationProvider } from '../../components/ActionConfirmationProvider.jsx'
import { EditGuardProvider } from '../../components/EditGuardProvider.jsx'

const record = { id: 'owner', version: 1, name: 'Owner Original', email: 'owner@example.test', phone_country_code: '+65', phone_number: '91234567', birthday: '1990-01-02', gender: 'Other' }
afterEach(() => { cleanup(); vi.unstubAllGlobals() })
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
  expect(await screen.findByRole('alert')).toHaveTextContent(/^Enter the staff name\.$/)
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
  fireEvent.change(screen.getByLabelText('Owner name'), { target: { value: 'Updated Owner' } })
  await userEvent.click(screen.getByRole('button', { name: 'Save', exact: true }))
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirm', description: 'Save Changes' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Connection lost')
  expect(screen.getByLabelText('Owner name')).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Cancel', exact: true })).toBeDisabled()
  expect(screen.queryByRole('button', { name: /Check|Retry|Resume/ })).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(await screen.findByRole('button', { name: 'Edit', exact: true })).toBeVisible()
  expect(save.mock.calls[1][0]).toEqual({ ...save.mock.calls[0][0], retryOnly: true })
})

const button = name => screen.findByRole('button', { name })
const click = async name => userEvent.click(await button(name))
function profile(services) {
  return render(<ActionConfirmationProvider><EditGuardProvider>
    <OwnerProfilePage user={{ id: record.id, role: 'owner' }} services={services} today="2026-11-27" onSaved={vi.fn()} />
  </EditGuardProvider></ActionConfirmationProvider>)
}

it('holds a rejected Owner login email until the fresh profile arrives, then requires a new confirmation', async () => {
  let finish
  const getProfile = vi.fn().mockResolvedValueOnce(record).mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  const email = 'proposed@example.test'
  const requestOwnerEmailChange = vi.fn().mockRejectedValueOnce({ code: 'state_conflict', status: 409 })
    .mockResolvedValueOnce({ id: 'pending', email, state: 'pending' })
  const auth = { requestOwnerEmailChange, pendingEmailChange: vi.fn().mockResolvedValue(null) }
  render(<ActionConfirmationProvider><EditGuardProvider>
    <OwnerProfilePage user={{ id: record.id, role: 'owner' }} services={{ ownerService: { getProfile } }}
      today="2026-11-27" emailAuth={auth} onSaved={vi.fn()} />
  </EditGuardProvider></ActionConfirmationProvider>)
  await click('Change Login Email')
  const field = await screen.findByLabelText('New Owner login email')
  fireEvent.change(field, { target: { value: email } })
  await click('Send code')
  await click('Confirm')
  await waitFor(() => expect(getProfile).toHaveBeenLastCalledWith({ fresh: true }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByRole('button', { name: 'Send code' })).toBeDisabled()
  expect(screen.getByLabelText('New Owner login email')).toHaveValue(email)
  expect(requestOwnerEmailChange).toHaveBeenCalledExactlyOnceWith({ email, expectedVersion: 1 })
  await act(async () => finish({ ...record, version: 2, email: 'latest@example.test' }))
  expect(await screen.findByText('latest@example.test')).toBeVisible()
  await click('Send code')
  expect(requestOwnerEmailChange).toHaveBeenCalledOnce()
  await click('Confirm')
  await screen.findByLabelText('Email verification code')
  expect(requestOwnerEmailChange).toHaveBeenLastCalledWith({ email, expectedVersion: 2 })
})

it('preserves an interrupted Owner contact draft when returning and checks only its original command', async () => {
  const { id, version, ...details } = record
  const pending = { id, expectedVersion: version, details: { ...details, name: 'Reviewed name' } }
  const saveProfile = vi.fn().mockResolvedValue({ ...record, ...pending.details, version: 2 })
  profile({ ownerService: { getProfile: vi.fn().mockResolvedValue(record), saveProfile },
    peekRecovery: ({ resource }) => resource === 'ownerProfile' ? pending : null })
  await click('Edit')
  expect(screen.getByLabelText('Owner name')).toHaveValue('Reviewed name')
  expect(screen.getByLabelText('Owner name')).toBeDisabled()
  expect(saveProfile).not.toHaveBeenCalled()
  await click('Save')
  expect(saveProfile).toHaveBeenCalledExactlyOnceWith({ ...pending, retryOnly: true })
  expect(await screen.findByRole('heading', { name: 'Reviewed name' })).toBeVisible()
})

it.each(['state_conflict', 'STALE_DEMO_RECORD'])('requires a new review of a concurrent Owner change and keeps the typed name (%s)', async code => {
  const newer = { ...record, version: 4, name: 'Other device' }
  const getProfile = vi.fn().mockResolvedValueOnce(record).mockResolvedValue(newer)
  const saveProfile = vi.fn().mockRejectedValueOnce({ status: 409, code, message: 'Review changes.' })
    .mockImplementation(async input => ({ ...newer, ...input.details, version: 5 }))
  profile({ ownerService: { getProfile, saveProfile } })
  await click('Edit')
  await userEvent.type(screen.getByLabelText('Owner name'), ' draft')
  await click('Save')
  await click('Confirm')
  await screen.findByRole('heading', { name: newer.name })
  expect(screen.getByRole('alert')).toHaveTextContent('The Owner profile changed and your edits weren’t saved — review the latest details before trying again.')
  expect(getProfile).toHaveBeenLastCalledWith({ fresh: true })
  expect(screen.getByLabelText('Owner name')).toHaveValue('Owner Original draft')
  await click('Save')
  expect(screen.getByRole('dialog')).toHaveTextContent(newer.name)
  expect(saveProfile).toHaveBeenCalledOnce()
  await click('Confirm')
  expect(saveProfile.mock.calls[1][0]).toMatchObject({ expectedVersion: 4, details: { name: 'Owner Original draft' } })
})

it('keeps the draft editable after a failed session check explicitly reports no submitted write', async () => {
  const saveProfile = vi.fn().mockRejectedValue(Object.assign(new Error('Unable to verify your login.'), { status: 503, commandPending: false }))
  profile({ ownerService: { getProfile: vi.fn().mockResolvedValue(record), saveProfile } })
  await click('Edit')
  await userEvent.type(screen.getByLabelText('Owner name'), ' draft')
  await click('Save')
  await click('Confirm')
  expect(await screen.findByRole('alert')).toHaveTextContent('Unable to verify your login.')
  expect(screen.getByLabelText('Owner name')).toBeEnabled()
  expect(screen.getByLabelText('Owner name')).toHaveValue('Owner Original draft')
  await click('Save')
  expect(screen.getByRole('button', { name: 'Confirm' })).toBeEnabled()
  expect(saveProfile).toHaveBeenCalledOnce()
})

it.each([false, true])('uses the checked Owner profile after recovering a failed initial read (changed %s)', async changed => {
  const first = Promise.withResolvers()
  const getProfile = vi.fn().mockReturnValueOnce(first.promise).mockResolvedValue(record)
  const saveProfile = vi.fn().mockResolvedValue({ ...record, name: 'My edit', version: 3 })
  const services = { ownerService: { getProfile, saveProfile } }
  const view = profile => <ActionConfirmationProvider><EditGuardProvider>
    <OwnerProfilePage user={{ id: record.id, role: 'owner' }} cachedProfile={profile} services={services} today="2026-11-27" onSaved={vi.fn()} />
  </EditGuardProvider></ActionConfirmationProvider>
  const { rerender } = render(view())
  await act(async () => first.reject(new Error('Connection lost')))
  expect(screen.getByRole('button', { name: 'Edit' })).toBeDisabled()
  await act(async () => window.dispatchEvent(new Event('online')))
  expect(getProfile).toHaveBeenLastCalledWith({ fresh: true })
  await click('Edit')
  fireEvent.change(screen.getByLabelText('Owner name'), { target: { value: 'My edit' } })
  await click('Save')
  const dialog = screen.getByRole('dialog')
  await act(async () => rerender(view(changed ? { ...record, name: 'New name', version: 2 } : record)))
  expect(getProfile).toHaveBeenCalledTimes(2)
  expect(screen.getByLabelText('Owner name')).toHaveValue('My edit')
  if (changed) {
    expect(dialog).not.toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('The Owner profile changed')
    await click('Save')
    expect(screen.getByRole('dialog')).toHaveTextContent('Saved New name')
    expect(screen.getByRole('dialog')).toHaveTextContent('Your draft My edit')
  } else {
    expect(screen.getByRole('dialog')).toBe(dialog)
    expect(screen.queryByRole('alert')).toBeNull()
  }
  expect(saveProfile).not.toHaveBeenCalled()
  await click('Confirm')
  expect(saveProfile).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ expectedVersion: changed ? 2 : 1 }))
})

it('reviews the changed Owner details on the next Save after an interrupted decision', async () => {
  const latest = { ...record, name: 'Owner on iPad', version: 2 }
  const saveProfile = vi.fn().mockResolvedValue({ ...latest, name: 'My edit', version: 3 })
  const services = { ownerService: { saveProfile } }
  const view = profile => <ActionConfirmationProvider><EditGuardProvider>
    <OwnerProfilePage user={{ id: record.id, role: 'owner' }} cachedProfile={profile} services={services} today="2026-11-27" onSaved={vi.fn()} />
  </EditGuardProvider></ActionConfirmationProvider>
  const { rerender } = render(view(record))
  fireEvent.click(screen.getByRole('button', { name: 'Edit', exact: true }))
  fireEvent.change(screen.getByLabelText('Owner name'), { target: { value: 'My edit' } })
  const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save', exact: true }))
  save()
  expect(screen.getByRole('dialog')).toBeVisible()
  rerender(view(latest))
  expect(screen.getByRole('alert')).toHaveTextContent('The Owner profile changed and your edits weren’t saved')
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByLabelText('Owner name')).toHaveValue('My edit')
  save()
  expect(screen.getByRole('dialog')).toHaveTextContent('Owner on iPad')
  expect(saveProfile).not.toHaveBeenCalled()
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Confirm' })))
  expect(saveProfile).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ expectedVersion: 2 }))
})

it('only guards an Owner edit with user changes and ignores an unchanged keyboard submission', async () => {
  const save = vi.fn()
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
  const owner = { id: record.id, role: 'owner', name: record.name }
  render(<ActionConfirmationProvider><EditGuardProvider>
    <AppShell user={owner} userId={owner.id} users={[owner]} messages={[]} route="owner-profile">
      <button type="button">Outside editor</button>
      <OwnerProfilePage user={owner} cachedProfile={record} today="2026-11-27"
        services={{ ownerService: { saveProfile: save } }} onSaved={vi.fn()} />
    </AppShell>
  </EditGuardProvider></ActionConfirmationProvider>)
  const outside = screen.getByRole('button', { name: 'Outside editor' })
  const main = screen.getByRole('main')
  await click('Edit')
  expect(main).toHaveClass('edit-active')
  expect(outside).toHaveAttribute('inert')
  const guarded = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }))
  const phone = screen.getByLabelText('Owner phone number')
  const initial = phone.value
  const submit = screen.getByRole('button', { name: 'Save' })
  expect(submit).toBeDisabled()
  expect(guarded()).toBe(false)
  fireEvent.change(phone, { target: { value: '92223333' } })
  expect(submit).toBeEnabled()
  expect(guarded()).toBe(true)
  fireEvent.change(phone, { target: { value: initial } })
  expect(submit).toBeDisabled()
  expect(guarded()).toBe(false)
  fireEvent.submit(phone.form)
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(save).not.toHaveBeenCalled()
  expect(main).toHaveClass('edit-active')
  expect(outside).toHaveAttribute('inert')
  await click('Cancel')
  expect(main).not.toHaveClass('edit-active')
  expect(outside).not.toHaveAttribute('inert')
  expect(guarded()).toBe(false)
})
