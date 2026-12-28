import { render } from '../../test/renderWithNotifications.jsx'
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import StaffEmailVerification from './StaffEmailVerification.jsx'
import { createConfiguredPortalServices } from '../../services/defaultPortalServices.js'
import { failure, jsonResponse, sessionInfo } from '../../test/api.js'
import { directoryId } from '../../test/directory.js'

const pending = { id: 'pending-id', email: 'new@example.test', state: 'pending', signedOut: false }
afterEach(cleanup)
const button = name => screen.getByRole('button', { name })
const enter = () => fireEvent.change(screen.getByLabelText('Email verification code'), { target: { value: '123456' } })

it.each([['Verify Email', 'verify'], ['Resend Code', 'send']])('keeps the code editable when the %s account check failed before dispatch', async (action, path) => {
  const change = { ...pending, id: directoryId(70) }
  const posts = []
  let offline = false
  const fetchImpl = vi.fn(async (url, { method }) => {
    if (url.endsWith('/me')) return offline ? failure('unavailable', 503) : jsonResponse(sessionInfo())
    if (url.endsWith('/auth/email-change')) return jsonResponse({ change })
    if (method === 'POST') { posts.push(url.split('/').pop()); return jsonResponse(change) }
    throw new Error('Unexpected email request')
  })
  const { auth } = createConfiguredPortalServices({ mode: 'api', baseUrl: 'https://api.example', fetchImpl }).forSession(0)
  const initial = await auth.pendingEmailChange()
  render(<StaffEmailVerification auth={auth} initialChange={initial} onCancel={vi.fn()} />)
  enter()
  offline = true
  fireEvent.click(button(action))
  await screen.findByRole('alert')
  expect(posts).toEqual([])
  expect(button('Cancel')).toBeEnabled()
  expect(screen.getByLabelText('Email verification code')).toBeEnabled()
  expect(screen.getByLabelText('Email verification code')).toHaveValue('123456')
  offline = false
  fireEvent.click(button(action))
  await waitFor(() => expect(posts).toEqual([path]))
})

it('checks a lost verification once without repeating the write', async () => {
  const auth = {
    verifyEmailChange: vi.fn().mockRejectedValue(Object.assign(new Error('Connection interrupted'), { status: 503 })),
    reconcileEmailChange: vi.fn().mockResolvedValue({ ...pending, state: 'completed', signedOut: true }),
    sendEmailCode: vi.fn(),
  }
  const completed = vi.fn()
  render(<StaffEmailVerification auth={auth} initialChange={pending} onCompleted={completed} />)
  enter()
  fireEvent.click(button('Verify Email'))
  expect(button('Verifying').querySelector('.saving-spinner')).toBeVisible()
  await screen.findByText('Connection interrupted')
  expect(button('Verify Email')).toBeEnabled()
  expect(button('Resend Code')).toBeDisabled()
  expect(screen.getByLabelText('Email verification code')).toHaveValue('123456')
  expect(screen.getByLabelText('Email verification code')).toBeDisabled()
  expect(screen.queryByRole('button', { name: /Check|Retry|Resume/ })).toBeNull()
  expect(auth.sendEmailCode).not.toHaveBeenCalled()
  expect(auth.reconcileEmailChange).not.toHaveBeenCalled()
  fireEvent.click(button('Verify Email'))
  expect(auth.reconcileEmailChange).toHaveBeenCalledExactlyOnceWith({ id: pending.id })
  await waitFor(() => expect(completed).toHaveBeenCalledExactlyOnceWith({ ...pending, state: 'completed', signedOut: true }))
  expect(auth.verifyEmailChange).toHaveBeenCalledExactlyOnceWith({ id: pending.id, code: '123456' })
})

it('does not let an expired code verify and clears it on resend', async () => {
  const auth = {
    verifyEmailChange: vi.fn().mockRejectedValue(Object.assign(new Error('Code expired.'), { status: 422, code: 'EMAIL_CODE_EXPIRED' })),
    sendEmailCode: vi.fn().mockResolvedValue(pending),
  }
  render(<StaffEmailVerification initialChange={pending} auth={auth} />)
  enter()
  fireEvent.click(button('Verify Email'))
  await screen.findByText('Verification code expired. Request a new code.')
  expect(button('Verify Email')).toBeDisabled()
  fireEvent.click(button('Resend Code'))
  await screen.findByText('New verification code sent.')
  expect(screen.getByLabelText('Email verification code')).toHaveValue('')
  expect(auth.sendEmailCode).toHaveBeenCalledExactlyOnceWith({ id: pending.id })
})

it('uses Resend Code to reconcile an uncertain send without a second delivery or correction', async () => {
  const auth = { sendEmailCode: vi.fn(), reconcileEmailChange: vi.fn().mockResolvedValue(pending) }
  render(<StaffEmailVerification initialChange={{ ...pending, state: 'sending' }} auth={auth} onCorrect={vi.fn()} />)
  expect(button('Resend Code')).toBeEnabled()
  const verification = within(screen.getByRole('region', { name: 'Email verification' }))
  expect(verification.getAllByRole('button')).toEqual([button('Resend Code')])
  expect(screen.getByRole('alert')).toHaveTextContent('We couldn’t confirm the email change.')
  expect(auth.reconcileEmailChange).not.toHaveBeenCalled()
  fireEvent.click(button('Resend Code'))
  expect(await screen.findByLabelText('Email verification code')).toBeEnabled()
  expect(auth.reconcileEmailChange).toHaveBeenCalledExactlyOnceWith({ id: pending.id })
  expect(auth.sendEmailCode).not.toHaveBeenCalled()
})

it('retires an old code and requests a fresh profile when superseded', async () => {
  const onReplaced = vi.fn()
  const auth = { verifyEmailChange: vi.fn().mockRejectedValue(Object.assign(new Error('Replaced'), { status: 409, code: 'EMAIL_CHANGE_SUPERSEDED' })) }
  render(<StaffEmailVerification initialChange={pending} auth={auth} onReplaced={onReplaced} />)
  enter()
  fireEvent.click(button('Verify Email'))
  await waitFor(() => expect(onReplaced).toHaveBeenCalledTimes(1))
  expect(screen.getByLabelText('Email verification code')).toHaveValue('')
  expect(auth.verifyEmailChange).toHaveBeenCalledTimes(1)
})

it('keeps code actions out of the approval waiting state', () => {
  render(<StaffEmailVerification awaitingApproval initialChange={pending} currentEmail="original@example.test" onCorrect={vi.fn()} />)
  expect(screen.getByText('Awaiting Owner approval')).toBeVisible()
  expect(screen.queryAllByRole('button')).toHaveLength(0)
  expect(screen.queryByRole('textbox')).toBeNull()
})

it.each(['verifying', 'sending'])('applies a remote %s transition to the open request without starting another operation', async state => {
  const auth = { reconcileEmailChange: vi.fn().mockResolvedValue(pending), verifyEmailChange: vi.fn(), sendEmailCode: vi.fn() }
  const cancel = vi.fn()
  const view = change => <StaffEmailVerification initialChange={change} auth={auth} onCancel={cancel} onCorrect={vi.fn()} />
  const { rerender } = render(view(pending))
  enter()
  rerender(view({ ...pending, state }))
  expect(screen.queryByRole('button', { name: 'Correct Pending Email' })).toBeNull()
  if (state === 'verifying') {
    expect(button('Cancel')).toBeDisabled()
    expect(button('Resend Code')).toBeDisabled()
    fireEvent.click(button('Cancel'))
  }
  expect(auth.reconcileEmailChange).not.toHaveBeenCalled()
  fireEvent.click(button(state === 'verifying' ? 'Verify Email' : 'Resend Code'))
  await waitFor(() => expect(button('Verify Email')).toBeEnabled())
  expect(auth.reconcileEmailChange).toHaveBeenCalledExactlyOnceWith({ id: pending.id })
  expect(auth.verifyEmailChange).not.toHaveBeenCalled()
  expect(auth.sendEmailCode).not.toHaveBeenCalled()
  expect(cancel).not.toHaveBeenCalled()
  expect(button('Cancel')).toBeEnabled()
})
