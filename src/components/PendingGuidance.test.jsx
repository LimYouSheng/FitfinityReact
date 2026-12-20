import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { pendingIntake } from '../app/clientActivity.js'
import { ClientPendingGuidance, TrainerPendingGuidance } from './PendingGuidance.jsx'

afterEach(cleanup)

it('clears first sign-in and availability separately and hides requirements while inactive', () => {
  const trainer = { status: 'active', awaitingAvailability: true, awaitingFirstSignIn: true }
  const view = () => <TrainerPendingGuidance trainer={trainer} />
  const { rerender } = render(view())
  expect(screen.getAllByRole('listitem')).toHaveLength(2)
  trainer.awaitingAvailability = false
  rerender(view())
  expect(screen.getByText(/trainer’s first sign-in/)).toBeVisible()
  expect(screen.queryByText(/availability slot/)).toBeNull()
  trainer.status = 'inactive'
  rerender(view())
  expect(screen.queryByRole('list')).toBeNull()
  trainer.status = 'active'
  trainer.awaitingFirstSignIn = false
  rerender(view())
  expect(screen.queryByRole('list')).toBeNull()
})

it('links to outstanding requirements for each person and ignores drafts', () => {
  const assessments = Object.fromEntries(Array.from({ length: 11 }, (_, id) => [id, { status: 'filled' }]))
  const client = { requiresIntake: true, people: [
    { name: 'Amy', assessments },
    { name: 'Sam', assessments: { ...assessments, 0: { status: 'draft' } } },
  ] }
  const onSelect = vi.fn()
  const view = () => <ClientPendingGuidance intake={pendingIntake(client)} couple canAddPackage canCompleteForms onSelect={onSelect} />
  const { rerender } = render(view())
  fireEvent.click(screen.getByRole('button', { name: 'Add a package' }))
  fireEvent.click(screen.getByRole('button', { name: 'Complete 1 health form for Sam' }))
  expect(onSelect.mock.calls).toEqual([['package'], ['assessments']])
  expect(screen.queryByText(/Amy/)).toBeNull()
  client.package = { id: 'p' }
  rerender(view())
  expect(screen.queryByText('Add a package')).toBeNull()
  client.people[1].assessments = assessments
  rerender(view())
  expect(screen.queryByRole('list')).toBeNull()
})

it('does not infer counts from absent form records or link to restricted tabs', () => {
  const client = { intakePending: true, package: {}, people: [{ name: 'Amy' }] }
  render(<ClientPendingGuidance intake={pendingIntake(client)} />)
  expect(screen.getByText('Health forms are incomplete')).toBeInTheDocument()
  expect(screen.queryByRole('button')).toBeNull()
  expect(pendingIntake({ ...client, status: 'inactive' })).toBeNull()
})

it('distinguishes direct availability, submission and a pending decision', () => {
  const trainer = { status: 'active', awaitingAvailability: true, approvalNeeded: { availability: false } }
  const onSelect = vi.fn()
  const view = () => <TrainerPendingGuidance trainer={trainer} self onSelect={onSelect} />
  const { rerender } = render(view())
  fireEvent.click(screen.getByRole('button', { name: 'Save your first availability slot' }))
  expect(onSelect).toHaveBeenCalledWith('availability')
  trainer.approvalNeeded.availability = true
  rerender(view())
  expect(screen.getByRole('button', { name: /Submit your first/ })).toBeInTheDocument()
  trainer.availabilityPendingApproval = true
  rerender(view())
  expect(screen.getByText(/awaiting owner approval/)).toBeInTheDocument()
  expect(screen.queryByRole('button')).toBeNull()
  trainer.awaitingAvailability = false
  rerender(view())
  expect(screen.queryByRole('list')).toBeNull()
})
