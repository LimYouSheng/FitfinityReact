import { render } from '../../test/renderWithNotifications.jsx'
import { afterEach, expect, it, vi } from 'vitest'
import { act, within, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import CreateAdminDialog from './CreateAdminDialog.jsx'
import { createAdminCreationState } from '../../app/adminOnboarding.js'
import { createApiPortalAdapter } from '../../services/apiPortalAdapter.js'
import { failure } from '../../test/api.js'
import { ActionConfirmationProvider } from '../../components/ActionConfirmationProvider.jsx'
import { EditGuardProvider, useEditGuard } from '../../components/EditGuardProvider.jsx'

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })
function show(onCreate, onClose = vi.fn()) {
  const onCreated = vi.fn()
  render(<ActionConfirmationProvider><EditGuardProvider><CreateAdminDialog creation={createAdminCreationState("owner")} today="2026-09-24" realAuthentication onCreate={onCreate} onClose={onClose} onCreated={onCreated} /></EditGuardProvider></ActionConfirmationProvider>)
  return onCreated
}
function fill() {
  for (const [label, value] of [['Staff name', 'New Staff'], ['Staff email', ' STAFF@EXAMPLE.TEST '], ['Staff phone number', '91234567'], ['Staff birthday', '1990-01-02'], ['Staff gender', 'Female']]) fireEvent.change(screen.getByLabelText(label, { exact: true }), { target: { value } })
}
it('checks the full pasted staff name in Unicode characters before review', () => {
  const create = vi.fn()
  show(create)
  fill()
  const name = screen.getByLabelText('Staff name')
  const review = () => fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
  fireEvent.change(name, { target: { value: '🌱'.repeat(201) } })
  review()
  expect(name).toHaveAttribute('aria-invalid', 'true')
  expect(name).toHaveValue('🌱'.repeat(201))
  expect(screen.getByText('Enter a staff name of up to 200 characters.')).toBeVisible()
  fireEvent.change(name, { target: { value: '🌱'.repeat(200) } })
  review()
  expect(screen.getByRole('button', { name: 'Create Admin' })).toBeEnabled()
  expect(create).not.toHaveBeenCalled()
})

it('protects the draft as soon as the edited field is committed, before deferred effects can run', async () => {
  function GuardStatus() {
    const { activeEdit } = useEditGuard()
    return <output aria-label="Active edit">{activeEdit ?? 'none'}</output>
  }
  render(<ActionConfirmationProvider><EditGuardProvider>
    <CreateAdminDialog creation={createAdminCreationState("owner")} today="2026-09-24" onCreate={vi.fn()} onClose={vi.fn()} />
    <GuardStatus />
  </EditGuardProvider></ActionConfirmationProvider>)
  const field = screen.getByLabelText('Staff name')
  const status = screen.getByLabelText('Active edit')
  // Native input and a DOM observer retain the browser's commit boundary.
  // RTL's act wrapper would flush passive effects and hide this timing gap.
  const previousActEnvironment = globalThis.IS_REACT_ACT_ENVIRONMENT
  globalThis.IS_REACT_ACT_ENVIRONMENT = false
  let observer
  try {
    const atCommit = new Promise(resolve => {
      observer = new MutationObserver(() => {
        if (field.getAttribute('value') !== 'Unsaved staff') return
        observer.disconnect()
        resolve(status.textContent)
      })
      observer.observe(field, { attributes: true, attributeFilter: ['value'] })
    })
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, 'Unsaved staff')
    field.dispatchEvent(new Event('input', { bubbles: true }))
    expect(await atCommit).toBe('New Admin')
  } finally {
    observer?.disconnect()
    globalThis.IS_REACT_ACT_ENVIRONMENT = previousActEnvironment
  }
})
it('requires the five personal details, defaults to +65 and omits every trainer-specific input', async () => {
  const create = vi.fn()
  show(create)
  expect(screen.getByLabelText('Staff phone country code')).toHaveValue('+65')
  for (const label of ['Trainer type', 'Qualifications', 'Public profile', 'Peak rate', 'Off-peak rate']) expect(screen.queryByLabelText(label)).not.toBeInTheDocument()
  await submitAdmin()
  await waitFor(() => expect(screen.getByLabelText('Staff name')).toHaveAttribute('aria-invalid', 'true'))
  expect(create).not.toHaveBeenCalled()
})
it('submits normalized details once and reports the requested email without exposing credentials', async () => {
  let finish
  const create = vi.fn(() => new Promise(resolve => { finish = resolve }))
  const created = show(create); fill()
  await submitAdmin()
  fireEvent.submit(screen.getByLabelText('Staff name').closest('form'))
  expect(create).toHaveBeenCalledTimes(1)
  expect(create.mock.calls[0][0]).toEqual({ name: 'New Staff', email: 'staff@example.test', phone_country_code: '+65', phone_number: '91234567', birthday: '1990-01-02', gender: 'Female' })
  expect(screen.getByLabelText('Staff name')).toBeDisabled()
  // The parent callback runs in a layout effect. Flush the confirmation's
  // settlement too before inspecting the committed result of this reply.
  await act(async () => {
    finish({ id: crypto.randomUUID(), name: 'New Staff', email: 'staff@example.test', role: 'admin', invitation: 'sent' })
  })
  expect(created).toHaveBeenCalledTimes(1)
  expect(created).toHaveBeenCalledWith(expect.objectContaining({ invitation: 'sent' }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.queryByLabelText('Staff name')).not.toBeInTheDocument()
})
it('retains the exact key and frozen details after an interrupted response', async () => {
  const create = vi.fn().mockRejectedValueOnce(new Error('Connection interrupted')).mockResolvedValueOnce({ name: 'New Staff', email: 'staff@example.test', invitation: 'unknown' })
  const created = show(create); fill()
  await submitAdmin()
  await screen.findByText('Connection interrupted')
  expect(screen.getByLabelText('Staff email')).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Edit General Information' })).toBeDisabled()
  expect(screen.queryByRole('button', { name: /Check|Retry|Resume/ })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Create Admin' }))
  await waitFor(() => expect(created).toHaveBeenCalledWith(expect.objectContaining({ invitation: 'unknown' })))
  expect(create.mock.calls[1]).toEqual(create.mock.calls[0])
})
it('allows correction of a duplicate email rejected before creation', async () => {
  const create = vi.fn().mockRejectedValue(Object.assign(new Error('Email already exists'), { code: 'STAFF_EMAIL_EXISTS' }))
  show(create); fill()
  await submitAdmin()
  await screen.findByText('Email already exists')
  expect(screen.getByLabelText('Staff email')).not.toBeDisabled()
})
it('creates a valid request ID when HTTP preview has getRandomValues but no randomUUID', async () => {
  const browserCrypto = globalThis.crypto
  vi.stubGlobal('crypto', { getRandomValues: browserCrypto.getRandomValues.bind(browserCrypto) })
  const create = vi.fn().mockResolvedValue({ name: 'New Staff', email: 'staff@example.test', invitation: 'demo' })
  const created = show(create); fill()
  await submitAdmin()
  await waitFor(() => expect(created).toHaveBeenCalledWith(expect.objectContaining({ invitation: 'demo' })))
  expect(create).toHaveBeenCalledTimes(1)
  expect(create.mock.calls[0][1]).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  expect(screen.queryByRole('button', { name: 'Creating' })).not.toBeInTheDocument()
})
it('recovers from a local ID-generation failure without sending a request or freezing the form', async () => {
  const browserCrypto = globalThis.crypto
  const random = vi.fn().mockImplementationOnce(() => { throw new Error('Secure random source unavailable. Try again.') }).mockImplementation(browserCrypto.getRandomValues.bind(browserCrypto))
  vi.stubGlobal('crypto', { getRandomValues: random })
  const create = vi.fn().mockResolvedValue({ name: 'New Staff', email: 'staff@example.test', invitation: 'demo' })
  const created = show(create); fill()
  await submitAdmin()
  await screen.findByRole('alert')
  expect(create).not.toHaveBeenCalled()
  expect(screen.getByLabelText('Staff email')).not.toBeDisabled()
  expect(screen.getByLabelText('Staff name')).toHaveValue('New Staff')
  expect(screen.getByRole('button', { name: 'Continue' })).toBeEnabled()
  await submitAdmin()
  await waitFor(() => expect(created).toHaveBeenCalledWith(expect.objectContaining({ invitation: 'demo' })))
  expect(create).toHaveBeenCalledTimes(1)
})

async function submitAdmin() {
  const next = screen.queryByRole('button', { name: 'Continue' })
  if (next) fireEvent.click(next)
  const invite = screen.queryByRole('button', { name: 'Create Admin' })
  if (invite) {
    fireEvent.click(invite)
    const dialog = screen.queryByRole('dialog', { name: /^Create .+\?$/ })
    if (dialog) await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm', description: 'Create Admin' })) })
  }
}

it('does not submit a late confirmation after the Admin workflow has been reset', async () => {
  const creation = createAdminCreationState('owner')
  const onCreate = vi.fn()
  render(<ActionConfirmationProvider><EditGuardProvider><CreateAdminDialog creation={creation} today="2026-09-24" realAuthentication onCreate={onCreate} /></EditGuardProvider></ActionConfirmationProvider>)
  fill()
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
  fireEvent.click(screen.getByRole('button', { name: 'Create Admin' }))
  const confirm = await screen.findByRole('button', { name: 'Confirm', description: 'Create Admin' })
  await act(async () => creation.reset())
  expect(screen.queryByRole('button', { name: 'Confirm', description: 'Create Admin' })).toBeNull()
  await act(async () => fireEvent.click(confirm))
  expect(onCreate).not.toHaveBeenCalled()
  expect(creation.getSnapshot()).toMatchObject({ submitted: false, requestKey: null, draft: { email: '' } })
  expect(screen.getByRole('button', { name: 'Continue' })).toBeEnabled()
})

it('keeps a never-submitted Admin invitation editable when verifying the sign-in fails', async () => {
  const fetchImpl = vi.fn(async () => failure('service_unavailable', 503))
  const adapter = createApiPortalAdapter({ fetchImpl })
  show((body, requestKey) => adapter.invoke({ service: 'staffService', operation: 'createAdmin', input: { body, requestKey } }))
  fill()
  await submitAdmin()
  await screen.findByRole('alert')
  expect(fetchImpl).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/\/me$/), expect.objectContaining({ method: 'GET' }))
  expect(screen.getByLabelText('Staff name')).toBeEnabled()
  expect(screen.getByLabelText('Staff name')).toHaveValue('New Staff')
})

it('unlocks an intact Admin draft after a definitive invitation limit and reviews a new request', async () => {
  const create = vi.fn()
    .mockRejectedValueOnce({ code: 'INVITATION_LIMIT', status: 429, message: 'Invitation limit reached.' })
    .mockResolvedValueOnce({ name: 'Updated Staff', email: 'staff@example.test', invitation: 'sent' })
  const created = show(create)
  fill()
  await submitAdmin()
  expect(await screen.findByRole('alert')).toHaveTextContent('Invitation limit reached.')
  const name = screen.getByLabelText('Staff name')
  expect(name).toBeEnabled()
  expect(name).toHaveValue('New Staff')
  fireEvent.change(name, { target: { value: 'Updated Staff' } })
  await submitAdmin()
  expect(created).toHaveBeenCalledOnce()
  expect(create.mock.calls[1][0].name).toBe('Updated Staff')
  expect(create.mock.calls[1][1]).not.toBe(create.mock.calls[0][1])
})

it('rejects an empty domain label before showing Admin review', async () => {
  const create = vi.fn()
  show(create)
  fill()
  fireEvent.change(screen.getByLabelText('Staff email'), { target: { value: 'new@staff..example.test' } })
  await submitAdmin()
  expect(screen.getByLabelText('Staff email')).toHaveAttribute('aria-invalid', 'true')
  expect(create).not.toHaveBeenCalled()
})
