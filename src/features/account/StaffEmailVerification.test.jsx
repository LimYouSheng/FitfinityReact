import { render } from '../../test/renderWithNotifications.jsx'
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import StaffEmailVerification from './StaffEmailVerification.jsx'

const pending = { id: 'pending-id', email: 'new@example.test', state: 'pending', signedOut: false }
afterEach(cleanup)
const button = name => screen.getByRole('button', { name })
const enter = () => fireEvent.change(screen.getByLabelText('Email verification code'), { target: { value: '123456' } })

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
  expect(screen.queryByRole('button', { name: 'Verify Email' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Resend Code' })).toBeNull()
  expect(auth.sendEmailCode).not.toHaveBeenCalled()
  expect(auth.reconcileEmailChange).not.toHaveBeenCalled()
  fireEvent.click(button('Check Result'))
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

it('never sends on mount or offers a correction during an uncertain send', () => {
  const auth = { sendEmailCode: vi.fn() }
  render(<StaffEmailVerification initialChange={{ ...pending, state: 'sending' }} auth={auth} onCorrect={vi.fn()} />)
  expect(button('Check Result')).toBeEnabled()
  expect(screen.getAllByRole('button')).toHaveLength(1)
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
