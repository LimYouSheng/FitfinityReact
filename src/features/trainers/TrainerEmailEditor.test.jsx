import { render } from '../../test/renderWithNotifications.jsx'
import { pendingEmailState } from '../../services/apiEmailChanges.js'
import { PortalData } from '../../hooks/usePortalData.js'
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { useState } from 'react'
import { ActionConfirmationProvider } from '../../components/ActionConfirmationProvider.jsx'
import ProfileEmailEditor from '../account/ProfileEmailEditor.jsx'
import { PORTAL_FAILURE_REPORTED } from '../../components/NotificationProvider.jsx'

afterEach(cleanup)
const trainer = { id: 'trainer-id', version: 1, status: 'active', email: 'current@example.test' }
const pending = { id: 'pending-id', email: 'new@example.test', state: 'pending', signedOut: false }
function Wrapper({ trainer: current, auth, request, canCorrect = true, saveDisabled, onStaleProfile, ...options }) {
  const [editing, setEditing] = useState(false)
  return <ActionConfirmationProvider><ProfileEmailEditor {...options} saveDisabled={saveDisabled} onStaleProfile={onStaleProfile} canCorrect={canCorrect} trainer={current} auth={auth} onRequest={request} editing={editing} disabled={editing} onEdit={() => setEditing(true)} onClose={() => setEditing(false)} /></ActionConfirmationProvider>
}

async function openEmail() {
  const pencil = screen.getByRole('button', { name: 'Change Login Email' })
  await waitFor(() => expect(pencil).toBeEnabled())
  expect(screen.queryByLabelText('Email verification code')).toBeNull()
  expect(screen.queryByText(pending.email)).toBeNull()
  fireEvent.click(pencil)
}

it('captures the reviewed version and shows pending verification without claiming an email switch', async () => {
  let resolveStatus
  const auth = { pendingTrainerEmailChange: vi.fn(() => new Promise(resolve => { resolveStatus = resolve })) }
  const request = vi.fn().mockResolvedValue(pending)
  const { rerender } = render(<Wrapper trainer={trainer} auth={auth} request={request} />)
  expect(screen.getByText('current@example.test')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Change Login Email' }))
  expect(screen.getByText('Loading email change…')).toBeInTheDocument()
  expect(screen.getByText('current@example.test')).toBeVisible()
  expect(request).not.toHaveBeenCalled()
  resolveStatus(null)
  await screen.findByRole('button', { name: /^(Send code|Request approval)$/ })
  expect(screen.queryByText('New login email')).toBeNull()
  expect(screen.getByRole('button', { name: 'Cancel' })).toHaveClass('profile-email-action')
  expect(screen.getByRole('button', { name: /^(Send code|Request approval)$/ })).toHaveClass('email-verify-arrow')
  expect(screen.queryByRole('img', { name: 'Email verified' })).toBeNull()
  fireEvent.change(screen.getByLabelText('New trainer login email'), { target: { value: 'new@example.test' } })
  rerender(<Wrapper trainer={{ ...trainer, version: 2 }} auth={auth} request={request} />)
  fireEvent.click(screen.getByRole('button', { name: /^(Send code|Request approval)$/ }))
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Confirm' }))
  await waitFor(() => expect(request).toHaveBeenCalledWith({ email: 'new@example.test' }, 1))
  expect(await screen.findByText(pending.email)).toBeVisible()
  expect(screen.getByText(trainer.email)).toBeVisible()
  expect(screen.getByLabelText('Email verification code')).toBeVisible()
  expect(screen.queryByLabelText('New trainer login email')).not.toBeInTheDocument()
})

it('hides the pending request until pencil, then cancels the exact address and returns to the current email', async () => {
  const auth = { cancelEmailChange: vi.fn().mockResolvedValue({ ...pending, state: 'superseded' }), pendingTrainerEmailChange: vi.fn().mockResolvedValue(pending) }
  const request = vi.fn()
  render(<Wrapper trainer={trainer} auth={auth} request={request} />)
  await openEmail()
  await screen.findByText(pending.email)
  expect(screen.queryByRole('button', { name: 'Change Login Email' })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  await screen.findByRole('button', { name: 'Change Login Email' })
  expect(auth.cancelEmailChange).toHaveBeenCalledExactlyOnceWith({ id: pending.id })
  expect(screen.queryByText(pending.email)).toBeNull()
  expect(screen.getByText(trainer.email)).toBeVisible()
  expect(request).not.toHaveBeenCalled()
})

it('keeps status errors and their retry inside the pencil editor', async () => {
  const auth = { pendingTrainerEmailChange: vi.fn().mockRejectedValue(new Error('Status unavailable')) }
  const request = vi.fn()
  const failure = vi.fn()
  window.addEventListener(PORTAL_FAILURE_REPORTED, failure, { once: true })
  render(<Wrapper trainer={trainer} auth={auth} request={request} />)
  await openEmail()
  await waitFor(() => expect(failure).toHaveBeenCalled())
  expect(failure.mock.calls[0][0].detail.message).toBe('Status unavailable')
  expect(screen.getByText(trainer.email)).toBeVisible()
  expect(screen.getByRole('button', { name: 'Close' })).toBeEnabled()
  expect(screen.queryByText('Waiting for content…')).not.toBeInTheDocument()
  auth.pendingTrainerEmailChange.mockResolvedValue(pending)
  fireEvent.click(screen.getByRole('button', { name: 'Close' }))
  await openEmail()
  await screen.findByLabelText('Email verification code')
  expect(request).not.toHaveBeenCalled()
})


it('corrects only the reviewed pending identity and profile version after confirmation', async () => {
  const auth = { pendingTrainerEmailChange: vi.fn().mockResolvedValue(pending) }
  const request = vi.fn().mockResolvedValue({ ...pending, id: 'corrected-id', email: 'correct@example.test' })
  const { rerender } = render(<Wrapper trainer={trainer} auth={auth} request={request} />)
  await openEmail()
  fireEvent.click(await screen.findByRole('button', { name: 'Correct Pending Email' }))
  fireEvent.change(screen.getByLabelText('New trainer login email'), { target: { value: 'correct@example.test' } })
  rerender(<Wrapper trainer={{ ...trainer, version: 2 }} auth={auth} request={request} />)
  fireEvent.click(screen.getByRole('button', { name: /^(Send code|Request approval)$/ }))
  expect(request).not.toHaveBeenCalled()
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Confirm' }))
  await waitFor(() => expect(request).toHaveBeenCalledWith({ email: 'correct@example.test', supersedes: pending.id }, 1))
  expect(await screen.findByText('correct@example.test')).toBeVisible()
})

it('keeps uncertain provider actions out of the correction editor', async () => {
  const auth = { pendingTrainerEmailChange: vi.fn().mockResolvedValue({ ...pending, state: 'verifying' }) }
  const request = vi.fn()
  render(<Wrapper trainer={trainer} auth={auth} request={request} />)
  await openEmail()
  await screen.findByText('We couldn’t confirm the email change.')
  expect(screen.queryByRole('button', { name: 'Correct Pending Email' })).not.toBeInTheDocument()
  expect(request).not.toHaveBeenCalled()
})

it('freezes an uncertain correction and checks the original request without a second confirmation', async () => {
  const auth = { pendingTrainerEmailChange: vi.fn().mockResolvedValue(pending) }
  const request = vi.fn().mockRejectedValueOnce(new Error('Lost response')).mockResolvedValueOnce({ ...pending, id: 'corrected-id', email: 'correct@example.test' })
  render(<Wrapper trainer={trainer} auth={auth} request={request} />)
  await openEmail()
  fireEvent.click(await screen.findByRole('button', { name: 'Correct Pending Email' }))
  fireEvent.change(screen.getByLabelText('New trainer login email'), { target: { value: 'correct@example.test' } })
  fireEvent.click(screen.getByRole('button', { name: /^(Send code|Request approval)$/ }))
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Confirm' }))
  await screen.findByText('Lost response')
  expect(screen.queryByRole('button', { name: /Check|Retry|Resume/ })).toBeNull()
  expect(screen.getByLabelText('New trainer login email')).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: 'Send code' }))
  await screen.findByText('correct@example.test')
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(request.mock.calls).toEqual([
    [{ email: 'correct@example.test', supersedes: pending.id }, 1],
    [{ email: 'correct@example.test', supersedes: pending.id }, 1, true],
  ])
})


it('does not offer correction before compatible-runtime activation', async () => {
  const auth = { pendingTrainerEmailChange: vi.fn().mockResolvedValue(pending) }
  const request = vi.fn()
  render(<Wrapper trainer={trainer} auth={auth} request={request} canCorrect={false} />)
  await openEmail()
  await screen.findByText(pending.email)
  expect(screen.queryByRole('button', { name: 'Correct Pending Email' })).not.toBeInTheDocument()
  expect(request).not.toHaveBeenCalled()
})

it.each([false, true])('confirmed approval submission retires the email editor without claiming verification (lost response: %s)', async lost => {
  const auth = { pendingTrainerEmailChange: vi.fn().mockResolvedValue(null) }
  const approval = Object.assign(new Error('Submitted for Owner approval.'), { code: 'APPROVAL_PENDING', status: 409 })
  const request = vi.fn().mockRejectedValue(approval)
  if (lost) request.mockRejectedValueOnce(new Error('Lost response'))
  render(<Wrapper trainer={trainer} auth={auth} request={request} />)
  await waitFor(() => expect(screen.getByRole('button', { name: 'Change Login Email' })).toBeEnabled())
  fireEvent.click(screen.getByRole('button', { name: 'Change Login Email' }))
  fireEvent.change(screen.getByLabelText('New trainer login email'), { target: { value: 'reviewed@example.test' } })
  fireEvent.click(screen.getByRole('button', { name: /^(Send code|Request approval)$/ }))
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Confirm' }))
  if (lost) {
    await screen.findByText('Lost response')
    fireEvent.click(screen.getByRole('button', { name: 'Send code' }))
  }
  expect(await screen.findByRole('status')).toHaveTextContent('Awaiting Owner approval')
  expect(screen.queryByRole('button', { name: /^(Send code|Request approval)$/ })).not.toBeInTheDocument()
  expect(screen.queryByLabelText('Email verification code')).not.toBeInTheDocument()
  expect(screen.queryByLabelText('New trainer login email')).not.toBeInTheDocument()
  expect(request).toHaveBeenCalledTimes(lost ? 2 : 1)
})

async function confirmAddress() {
  fireEvent.click(await screen.findByRole('button', { name: 'Send code' }))
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Confirm' }))
}

it('requires a new decision at the same profile version after a pending change was cancelled elsewhere', async () => {
  const auth = { pendingTrainerEmailChange: vi.fn().mockResolvedValueOnce(pending).mockResolvedValue(null) }
  const email = 'correct@example.test'
  const request = vi.fn()
    .mockRejectedValueOnce(Object.assign(new Error('Cancelled'), { code: 'EMAIL_CHANGE_SUPERSEDED', status: 409 }))
    .mockResolvedValue({ ...pending, id: 'another-id', email })
  render(<Wrapper trainer={trainer} auth={auth} request={request} />)
  await openEmail()
  fireEvent.click(await screen.findByRole('button', { name: 'Correct Pending Email' }))
  fireEvent.change(screen.getByLabelText('New trainer login email'), { target: { value: email } })
  await confirmAddress()
  await waitFor(() => expect(auth.pendingTrainerEmailChange).toHaveBeenLastCalledWith({ id: trainer.id, fresh: true }))
  expect(await screen.findByLabelText('New trainer login email')).toHaveValue(email)
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(request).toHaveBeenCalledExactlyOnceWith({ email, supersedes: pending.id }, 1)
  await confirmAddress()
  expect(await screen.findByRole('region', { name: 'Email verification' })).toBeVisible()
  expect(request.mock.calls).toEqual([[{ email, supersedes: pending.id }, 1], [{ email }, 1]])
})

it('retires an obsolete email confirmation but keeps the proposal for a new decision', async () => {
  const auth = { pendingTrainerEmailChange: vi.fn().mockResolvedValue(null) }
  const request = vi.fn().mockResolvedValue(pending)
  const view = version => <Wrapper trainer={{ ...trainer, version }} auth={auth} request={request} />
  const { rerender } = render(view(1))
  await openEmail()
  const input = await screen.findByLabelText('New trainer login email')
  fireEvent.change(input, { target: { value: pending.email } })
  fireEvent.click(screen.getByRole('button', { name: 'Send code' }))
  const confirm = screen.getByRole('button', { name: 'Confirm' })
  rerender(view(2))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(input).toHaveValue(pending.email)
  fireEvent.click(confirm)
  expect(request).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Send code' }))
  fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))
  await waitFor(() => expect(request).toHaveBeenCalledExactlyOnceWith({ email: pending.email }, 2))
})

it('blocks double submission during a profile recheck and accepts one decision when access returns', async () => {
  const auth = { pendingTrainerEmailChange: vi.fn().mockResolvedValue(null) }
  let finish
  const request = vi.fn(() => new Promise(resolve => { finish = resolve }))
  const view = disabled => <Wrapper trainer={trainer} auth={auth} request={request} saveDisabled={disabled} />
  const { rerender } = render(view(false))
  await openEmail()
  fireEvent.change(await screen.findByLabelText('New trainer login email'), { target: { value: pending.email } })
  fireEvent.click(screen.getByRole('button', { name: 'Send code' }))
  rerender(view(true))
  const confirm = within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirm' })
  expect(confirm).toBeDisabled()
  fireEvent.click(confirm)
  expect(request).not.toHaveBeenCalled()
  rerender(view(false))
  expect(confirm).toBeEnabled()
  fireEvent.click(confirm)
  fireEvent.click(confirm)
  expect(request).toHaveBeenCalledExactlyOnceWith({ email: pending.email }, 1)
  expect(confirm).toBeDisabled()
  rerender(view(true))
  finish(pending)
  await screen.findByLabelText('Email verification code')
  rerender(view(false))
  expect(screen.getByText(pending.email)).toBeVisible()
  expect(request).toHaveBeenCalledTimes(1)
})

it('recovers one superseded pending read without a second tap or a code send', async () => {
  const auth = { pendingTrainerEmailChange: vi.fn().mockRejectedValueOnce(Object.assign(new Error('Changed'), { code: 'READ_SUPERSEDED' })).mockResolvedValue(pending) }
  const request = vi.fn()
  render(<Wrapper trainer={trainer} auth={auth} request={request} />)
  await openEmail()
  await screen.findByLabelText('Email verification code')
  expect(auth.pendingTrainerEmailChange).toHaveBeenCalledTimes(2)
  expect(auth.pendingTrainerEmailChange).toHaveBeenLastCalledWith({ id: trainer.id, fresh: true })
  expect(request).not.toHaveBeenCalled()
})

it('reads the other editor’s pending change after a race without sending another code', async () => {
  const auth = { pendingTrainerEmailChange: vi.fn().mockResolvedValueOnce(null).mockResolvedValue(pending) }
  const request = vi.fn().mockRejectedValue(Object.assign(new Error('Pending'), { status: 409, code: 'EMAIL_CHANGE_PENDING' }))
  render(<Wrapper trainer={trainer} auth={auth} request={request} />)
  await openEmail()
  fireEvent.change(await screen.findByLabelText('New trainer login email'), { target: { value: 'mine@example.test' } })
  await confirmAddress()
  expect(await screen.findByText(pending.email)).toBeVisible()
  expect(screen.getByLabelText('Email verification code')).toBeVisible()
  expect(request).toHaveBeenCalledTimes(1)
})

it.each([false, true])('refreshes a rejected profile version and keeps the draft for a fresh decision (status interrupted %s)', async interrupted => {
  const auth = { pendingTrainerEmailChange: vi.fn().mockResolvedValue(null) }
  const request = vi.fn().mockRejectedValueOnce(Object.assign(new Error('Review'), { status: 409, code: 'state_conflict' })).mockResolvedValue(pending)
  const refresh = vi.fn()
  const view = version => <Wrapper trainer={{ ...trainer, version }} auth={auth} request={request} onStaleProfile={refresh} />
  const { rerender } = render(view(1))
  await openEmail()
  fireEvent.change(await screen.findByLabelText('New trainer login email'), { target: { value: pending.email } })
  if (interrupted) {
    const failure = Object.assign(new Error('Unavailable'), { status: 503 })
    auth.pendingTrainerEmailChange.mockRejectedValueOnce(failure).mockRejectedValueOnce(failure)
  }
  await confirmAddress()
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1))
  if (!interrupted) {
    // A stale projection still has the rejected version. Send can only refresh that read.
    await waitFor(() => expect(screen.getByRole('button', { name: 'Send code' })).toBeEnabled())
    fireEvent.click(screen.getByRole('button', { name: 'Send code' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(2))
  }
  rerender(view(2))
  if (interrupted) {
    await waitFor(() => expect(auth.pendingTrainerEmailChange).toHaveBeenCalledTimes(3))
    expect(screen.getByLabelText('New trainer login email')).toHaveValue(pending.email)
    expect(screen.getByRole('button', { name: 'Send code' })).toBeDisabled()
    expect(await screen.findByRole('alert')).toHaveTextContent('couldn’t be loaded')
    await act(async () => window.dispatchEvent(new Event('online')))
    expect(auth.pendingTrainerEmailChange).toHaveBeenCalledTimes(4)
  }
  expect(await screen.findByLabelText('New trainer login email')).toHaveValue(pending.email)
  await waitFor(() => expect(screen.getByRole('button', { name: 'Send code' })).toBeEnabled())
  expect(request).toHaveBeenCalledTimes(1)
  await confirmAddress()
  const verification = await screen.findByRole('region', { name: 'Email verification' })
  expect(within(verification).getByText(pending.email)).toBeVisible()
  expect(request.mock.calls).toEqual([[{ email: pending.email }, 1], [{ email: pending.email }, 2]])
})

it('keeps an overlong login address editable without offering to send a truncated address', async () => {
  const request = vi.fn()
  const auth = { pendingTrainerEmailChange: vi.fn().mockResolvedValue(null) }
  render(<Wrapper trainer={trainer} auth={auth} request={request} />)
  await openEmail()
  const input = screen.getByLabelText('New trainer login email')
  expect(input).not.toHaveAttribute('maxlength')
  fireEvent.change(input, { target: { value: 'new@bad..example.test' } })
  fireEvent.click(screen.getByRole('button', { name: 'Send code' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Enter a valid email address.')
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(request).not.toHaveBeenCalled()
  const email = 'a'.repeat(309) + '@example.test'
  fireEvent.change(input, { target: { value: email } })
  fireEvent.click(screen.getByRole('button', { name: 'Send code' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Enter a valid email address.')
  expect(input).toHaveValue(email)
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(request).not.toHaveBeenCalled()
})

it.each(['Owner', 'Admin', 'trainer'])('retains the %s email decision when a checked reservation follows a recovered read', async role => {
  const first = Promise.withResolvers()
  const auth = { pendingEmailChange: vi.fn().mockReturnValueOnce(first.promise)
    .mockRejectedValueOnce({ status: 503 }).mockResolvedValueOnce(null) }
  const request = vi.fn()
  const view = (cachedChange, saveDisabled = false) => <Wrapper trainer={trainer} auth={auth} request={request}
    self accountRole={role === 'trainer' ? undefined : role} cachedChange={cachedChange} saveDisabled={saveDisabled} />
  const { rerender } = render(view())
  await act(async () => first.reject({ status: 503 }))
  await openEmail()
  const input = await screen.findByLabelText(`New ${role} login email`)
  fireEvent.change(input, { target: { value: 'proposed@example.test' } })
  fireEvent.click(screen.getByRole('button', { name: 'Send code' }))
  const dialog = screen.getByRole('dialog')
  const confirm = within(dialog).getByRole('button', { name: 'Confirm' })
  rerender(view(undefined, true))
  expect(confirm).toBeDisabled()
  expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeEnabled()
  await act(async () => rerender(view(null)))
  expect(screen.getByRole('dialog')).toBe(dialog)
  expect(confirm).toBeEnabled()
  expect(input).toHaveValue('proposed@example.test')
  expect(auth.pendingEmailChange).toHaveBeenCalledTimes(3)
  expect(auth.pendingEmailChange).toHaveBeenLastCalledWith({ fresh: true })
  await act(async () => rerender(view(pending)))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByRole('alert')).toHaveTextContent('The profile changed')
  expect(auth.pendingEmailChange).toHaveBeenCalledTimes(3)
  expect(request).not.toHaveBeenCalled()
})

it.each(['Admin', 'Trainer'])('applies a newly published pending change for the %s while an older status read is held', async accountRole => {
  const held = Promise.withResolvers()
  const auth = { pendingEmailChange: vi.fn(() => held.promise) }
  const request = vi.fn()
  const node = cachedChange => <Wrapper trainer={trainer} auth={auth} request={request} self accountRole={accountRole} cachedChange={cachedChange} />
  const { rerender } = render(node(undefined))
  await openEmail()
  expect(screen.getByText('Loading email change…')).toBeVisible()
  rerender(node(pending))
  expect(screen.getByLabelText('Email verification code')).toBeEnabled()
  await act(async () => held.resolve(null))
  expect(screen.getByText(pending.email)).toBeVisible()
  expect(request).not.toHaveBeenCalled()
})

it('uses the new cached Admin reservation after an earlier empty result', async () => {
  const auth = { pendingEmailChange: vi.fn() }
  const node = cachedChange => <Wrapper trainer={trainer} auth={auth} self accountRole="Admin" cachedChange={cachedChange} />
  const { rerender } = render(node(null))
  rerender(node({ ...pending, state: 'requested' }))
  await openEmail()
  expect(screen.getByText(pending.email)).toBeVisible()
  expect(screen.queryByLabelText('Email verification code')).toBeNull()
  rerender(node(pending))
  const code = screen.getByLabelText('Email verification code')
  expect(code).toBeEnabled()
  fireEvent.change(code, { target: { value: '112233' } })
  rerender(node({ ...pending }))
  expect(screen.getByLabelText('Email verification code')).toHaveValue('112233')
  expect(auth.pendingEmailChange).not.toHaveBeenCalled()
})

it.each(['completed', 'superseded'])('retires a recovered %s reservation without another Send form or code', async state => {
  const auth = { pendingTrainerEmailChange: vi.fn().mockResolvedValue(null), sendEmailCode: vi.fn() }
  const request = vi.fn().mockRejectedValueOnce({ message: 'Interrupted', commandPending: true }).mockResolvedValueOnce({ ...pending, state })
  const onCompleted = vi.fn(), onStaleProfile = vi.fn()
  render(<Wrapper trainer={trainer} auth={auth} request={request} onCompleted={onCompleted} onStaleProfile={onStaleProfile} />)
  await openEmail()
  fireEvent.change(await screen.findByLabelText('New trainer login email'), { target: { value: pending.email } })
  await confirmAddress()
  await screen.findByText('Interrupted')
  fireEvent.click(screen.getByRole('button', { name: 'Send code' }))
  expect(await screen.findByRole('button', { name: 'Change Login Email' })).toBeEnabled()
  expect(screen.queryByRole('button', { name: 'Send code' })).toBeNull()
  expect(auth.sendEmailCode).not.toHaveBeenCalled()
  if (state === 'completed') {
    expect(onCompleted).toHaveBeenCalledOnce()
    expect(screen.getByText(pending.email)).toBeVisible()
  } else {
    expect(onStaleProfile).toHaveBeenCalledOnce()
    // Closing the editor renders the pencil before the status effect reads again.
    await waitFor(() => expect(auth.pendingTrainerEmailChange).toHaveBeenLastCalledWith({ id: trainer.id, fresh: true }))
    expect(auth.pendingTrainerEmailChange).toHaveBeenCalledTimes(2)
  }
})

it('restores the interrupted address and version on re-entry without invoking a new request', async () => {
  const auth = { pendingTrainerEmailChange: vi.fn().mockResolvedValue(null) }
  const request = vi.fn().mockResolvedValue(pending)
  const peekRecovery = ({ resource, id }) => resource === 'trainerEmail' && id === trainer.id
    ? { id, email: pending.email, expectedVersion: 1 } : null
  render(<PortalData value={{ services: { peekRecovery } }}>
    <Wrapper trainer={{ ...trainer, version: 2 }} auth={auth} request={request} />
  </PortalData>)
  await openEmail()
  const field = await screen.findByLabelText('New trainer login email')
  expect(field).toHaveValue(pending.email)
  expect(field).toBeDisabled()
  expect(request).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Send code' }))
  expect(request).toHaveBeenCalledExactlyOnceWith({ email: pending.email }, 1, true)
  expect(await screen.findByLabelText('Email verification code')).toBeVisible()
})

it('advances a published reservation from requested through sending to code entry without another send', async () => {
  const auth = { pendingEmailChange: vi.fn(), sendEmailCode: vi.fn() }
  const node = state => <Wrapper trainer={trainer} auth={auth} self accountRole="Admin"
    cachedChange={pendingEmailState({ change: { ...pending, id: '00000000-0000-4000-8000-000000000081', state } })} />
  const { rerender } = render(node('requested'))
  await openEmail()
  rerender(node('sending'))
  expect(screen.queryByLabelText('Email verification code')).toBeNull()
  rerender(node('pending'))
  expect(screen.getByLabelText('Email verification code')).toBeEnabled()
  expect(auth.sendEmailCode).not.toHaveBeenCalled()
  expect(auth.pendingEmailChange).not.toHaveBeenCalled()
})

it.each(['replaced', 'verifying', 'sending'])('retires a correction when the pending request is %s elsewhere', async state => {
  const auth = { cancelEmailChange: vi.fn() }
  const request = vi.fn()
  const view = change => <Wrapper trainer={trainer} auth={auth} request={request} cachedChange={change} />
  const { rerender } = render(view(pending))
  await openEmail()
  fireEvent.click(screen.getByRole('button', { name: 'Correct Pending Email' }))
  fireEvent.change(screen.getByLabelText('New trainer login email'), { target: { value: 'draft@example.test' } })
  const latest = state === 'replaced' ? { ...pending, id: 'another-id', email: 'other@example.test' } : { ...pending, state }
  rerender(view(latest))
  expect(screen.queryByLabelText('New trainer login email')).toBeNull()
  expect(screen.getByText(latest.email)).toBeVisible()
  if (state === 'verifying') expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled()
  expect(request).not.toHaveBeenCalled()
  expect(auth.cancelEmailChange).not.toHaveBeenCalled()
})

it('lets the Admin close an email draft after a permission change supersedes an unfinished read', async () => {
  const held = Promise.withResolvers()
  const auth = { pendingTrainerEmailChange: vi.fn().mockResolvedValueOnce(null).mockReturnValue(held.promise) }
  const view = (recheckId, editable) => <PortalData value={{ recheckId }}>
    <Wrapper trainer={trainer} auth={auth} editable={editable} />
  </PortalData>
  const { rerender } = render(view(0, true))
  await openEmail()
  const input = await screen.findByLabelText('New trainer login email')
  fireEvent.change(input, { target: { value: 'proposal@example.test' } })
  fireEvent.click(screen.getByRole('button', { name: 'Send code' }))
  rerender(view(1, true))
  expect(screen.getByRole('button', { name: 'Confirm' })).toBeDisabled()
  rerender(view(2, false))
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }))
  await act(async () => held.resolve(pending))
  expect(screen.getByLabelText('New trainer login email')).toHaveValue('proposal@example.test')
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(screen.queryByLabelText('New trainer login email')).toBeNull()
  expect(screen.queryByText(pending.email)).toBeNull()
})
