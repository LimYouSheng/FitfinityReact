import { render } from '../../test/renderWithNotifications.jsx'
import { afterEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ActionConfirmationProvider } from '../../components/ActionConfirmationProvider.jsx'
import RequestReview from './RequestReview.jsx'
afterEach(cleanup)
const message = {id:'r1', status:'pending', request:{type:'session_time',sessionId:'s1',previous:{date:'2026-09-05',from:'10:00',to:'11:00'},next:{date:'2026-09-06',from:'12:00',to:'13:00'}}}
function show(onResolve) {
  return render(<ActionConfirmationProvider><RequestReview message={message} trainers={[]} sessions={[]} onResolve={onResolve} /></ActionConfirmationProvider>)
}
it('shows both schedules and applies only after explicit confirmation', async () => {
  const user = userEvent.setup(), resolve = vi.fn().mockResolvedValue(undefined)
  show(resolve)
  expect(screen.getByText(/Sunday, .*12:00–13:00/)).toBeVisible()
  await user.click(screen.getByRole('button',{name:'Approve Request'}))
  expect(resolve).not.toHaveBeenCalled()
  expect(document.querySelector('.saving-spinner')).toBeNull()
  await user.click(within(screen.getByRole('dialog')).getByRole('button',{name:'Confirm', description: 'Approve Request'}))
  expect(resolve).toHaveBeenCalledExactlyOnceWith('r1','approved')
})
it('shows a service failure and permits rejection afterward', async () => {
  const user = userEvent.setup(), resolve = vi.fn().mockRejectedValue(new Error('The session changed.'))
  show(resolve)
  await user.click(screen.getByRole('button',{name:'Approve Request'}))
  await user.click(within(screen.getByRole('dialog')).getByRole('button',{name:'Confirm', description: 'Approve Request'}))
  expect(await screen.findByRole('alert')).toHaveTextContent('The session changed.')
  expect(screen.getByRole('button',{name:'Reject Request'})).toBeEnabled()
})

it('shows the proposal to its requester and cancels only after confirmation, preserving a dismissed review', async () => {
  const user = userEvent.setup(), cancel = vi.fn().mockResolvedValue(undefined)
  render(<ActionConfirmationProvider><RequestReview message={{ ...message, id: 'receipt', requestId: 'r1' }} trainers={[]} sessions={[]} onCancel={cancel} /></ActionConfirmationProvider>)
  expect(screen.queryByRole('button', { name: 'Approve Request' })).not.toBeInTheDocument()
  expect(screen.getByLabelText('Requested')).toHaveTextContent('12:00–13:00')
  await user.click(screen.getByRole('button', { name: 'Cancel Request' }))
  expect(cancel).not.toHaveBeenCalled()
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel', exact: true }))
  expect(cancel).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'Cancel Request' }))
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirm', description: 'Cancel Request' }))
  expect(cancel).toHaveBeenCalledExactlyOnceWith('r1')
})

it('coalesces cancellation clicks, keeps service failures retryable and removes the action after settlement', async () => {
  let finish
  const cancel = vi.fn().mockRejectedValueOnce(new Error('Request already approved.')).mockImplementation(() => new Promise(resolve => { finish = resolve }))
  const view = render(<ActionConfirmationProvider><RequestReview message={message} trainers={[]} sessions={[]} onCancel={cancel} /></ActionConfirmationProvider>)
  await userEvent.click(screen.getByRole('button', { name: 'Cancel Request' }))
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirm', description: 'Cancel Request' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('already approved')
  fireEvent.click(screen.getByRole('button', { name: 'Cancel Request' }))
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirm', description: 'Cancel Request' }))
  await act(async () => {})
  fireEvent.click(screen.getByRole('button', { name: 'Cancel Request' }))
  expect(cancel).toHaveBeenCalledTimes(2)
  await act(async () => finish())
  view.rerender(<ActionConfirmationProvider><RequestReview message={{ ...message, status: 'cancelled' }} trainers={[]} sessions={[]} onCancel={cancel} /></ActionConfirmationProvider>)
  expect(screen.queryByRole('button', { name: 'Cancel Request' })).not.toBeInTheDocument()
})

it('API unknown cancellation offers explicit checking without another confirmation and retires a confirmed action', async () => {
  const cancel = vi.fn().mockRejectedValueOnce(Object.assign(new Error('Response interrupted'), { code: 'NETWORK_ERROR' })).mockResolvedValue({ status: 'cancelled' })
  render(<ActionConfirmationProvider><RequestReview message={{ ...message, requestVersion: 1 }} trainers={[]} sessions={[]} onCancel={cancel} /></ActionConfirmationProvider>)
  await userEvent.click(screen.getByRole('button', { name: 'Cancel Request' }))
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirm', description: 'Cancel Request' }))
  await screen.findByText('Response interrupted')
  expect(screen.queryByRole('button', { name: /Check|Retry|Resume/ })).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: 'Cancel Request' }))
  expect(cancel).toHaveBeenCalledTimes(2)
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Cancel Request' })).not.toBeInTheDocument()
})

it.each([['approved', 'Approve Request', 'Check Approval', 'Reject Request'], ['rejected', 'Reject Request', 'Check Rejection', 'Approve Request']])('retains an uncertain %s decision and its reviewed version', async (decision, label, check, opposite) => {
  const resolve = vi.fn().mockRejectedValueOnce(new Error('Response interrupted')).mockResolvedValue({ status: decision })
  const view = render(<ActionConfirmationProvider><RequestReview message={{ ...message, requestVersion: 1 }} trainers={[]} sessions={[]} onResolve={resolve} /></ActionConfirmationProvider>)
  await userEvent.click(screen.getByRole('button', { name: label }))
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirm', description: label }))
  expect(await screen.findByRole('button', { name: opposite })).toBeDisabled()
  view.rerender(<ActionConfirmationProvider><RequestReview message={{ ...message, requestVersion: 2 }} trainers={[]} sessions={[]} onResolve={resolve} /></ActionConfirmationProvider>)
  expect(screen.queryByRole('button', { name: check })).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: label }))
  expect(resolve.mock.calls).toEqual([['r1', decision, 1], ['r1', decision, 1]])
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: opposite })).not.toBeInTheDocument()
})

it('explains that individual schedule corrections also move when a weekly change is approved', () => {
  const original = { id: 'slot', day: 'Monday', from: '10:00', to: '11:00' }
  const request = { type: 'fixed_weekly_schedule', oldSlots: [original], newSlots: [{ ...original, day: 'Tuesday' }] }
  render(<ActionConfirmationProvider><RequestReview message={{ ...message, request }} trainers={[]} sessions={[]} onResolve={vi.fn()} /></ActionConfirmationProvider>)
  expect(screen.getByText(/including individually rescheduled sessions/)).toBeVisible()
})

it.each([['Approve Request', 'approved'], ['Cancel Request', 'cancelled']])('checks only the original submission after an interrupted %s', async (label, decision) => {
  const submitted = Object.assign(new Error('We couldn’t confirm this change.'), { commandPending: true })
  const submit = vi.fn().mockRejectedValueOnce(submitted).mockResolvedValue({ status: decision })
  const action = decision === 'cancelled' ? { onCancel: submit } : { onResolve: submit }
  render(<ActionConfirmationProvider><RequestReview message={{ ...message, requestId: 'request-1', requestVersion: 1 }}
    trainers={[]} sessions={[]} {...action} /></ActionConfirmationProvider>)
  const button = screen.getByRole('button', { name: label })
  fireEvent.click(button)
  const dialog = await screen.findByRole('dialog')
  await act(async () => fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm' })))
  expect(screen.getByRole('alert')).toHaveTextContent(submitted.message)
  await act(async () => fireEvent.click(button))
  expect(submit.mock.calls[1]).toEqual([...submit.mock.calls[0], { retryOnly: true }])
  expect(screen.queryByRole('dialog')).toBeNull()
})

it.each(['approve', 'cancel'])('withdraws the %s confirmation when the request closes in another view', async kind => {
  const action = vi.fn()
  const row = { ...message, requestVersion: 1, requestId: 'proposal' }
  const showRow = item => <ActionConfirmationProvider><RequestReview message={item} trainers={[]} sessions={[]}
    onResolve={kind === 'approve' ? action : undefined} onCancel={kind === 'cancel' ? action : undefined} /></ActionConfirmationProvider>
  const view = render(showRow(row))
  fireEvent.click(screen.getByRole('button', { name: kind === 'approve' ? 'Approve Request' : 'Cancel Request' }))
  expect(await screen.findByRole('button', { name: 'Confirm' })).toBeVisible()
  view.rerender(showRow({ ...row, version: 7, read: true }))
  expect(screen.getByRole('button', { name: 'Confirm' })).toBeVisible()
  expect(screen.queryByRole('alert')).toBeNull()
  view.rerender(showRow({ ...row, requestVersion: 2, status: kind === 'approve' ? 'cancelled' : 'approved' }))
  expect(screen.getByRole('alert')).toHaveTextContent('The request changed before you confirmed your decision.')
  expect(screen.queryByRole('button', { name: 'Confirm' })).toBeNull()
  expect(action).not.toHaveBeenCalled()
})
