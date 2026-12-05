import { act, cleanup, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { render } from '../../test/renderWithNotifications.jsx'
import { PortalData } from '../../hooks/usePortalData.js'
import { ActionConfirmationProvider } from '../../components/ActionConfirmationProvider.jsx'
import { EditGuardProvider } from '../../components/EditGuardProvider.jsx'
import ApiTrainerProfileEntry from './ApiTrainerProfileEntry.jsx'
import { seed } from '../../data/seed.js'

afterEach(cleanup)

it('serves the real trainer field structure before a cold direct profile resolves', async () => {
  const trainer = { ...seed.trainers[0], version: 7 }
  let resolve
  const readDirectoryPage = vi.fn(() => new Promise(done => { resolve = done }))
  const snapshot = { user: { id: 'owner', role: 'owner' }, sessionGeneration: 0, policy: seed.settings,
    data: { trainers: [], clients: [], sessions: [] }, capabilities: { readCaching: true, apiBackedWorkflows: true, trainerPersonalWrites: true, trainerRateWrites: true, trainerApprovalWrites: true } }
  render(<PortalData value={{ snapshot, services: { readDirectoryPage, trainerService: {} }, refresh: vi.fn() }}><ActionConfirmationProvider><EditGuardProvider><ApiTrainerProfileEntry subject={trainer.id} ownerMode navigate={vi.fn()} openClient={vi.fn()} /></EditGuardProvider></ActionConfirmationProvider></PortalData>)
  expect(screen.getByRole('heading', { name: 'General Information' })).toBeVisible()
  expect(document.querySelectorAll('.profile-info-grid .info-row')).toHaveLength(8)
  expect(document.querySelectorAll('.profile-info-grid .resource-loading-bar')).toHaveLength(8)
  expect(document.querySelectorAll('.profile-card-statuses .green,.profile-card-statuses .amber')).toHaveLength(0)
  for (const button of screen.getAllByRole('button', { name: 'Edit', exact: true })) expect(button).toBeDisabled()
  await act(async () => resolve({ items: [trainer], scope: { authority: 'a'.repeat(64), personalWrite: true, rates: true, ownAvailability: false }, directory: { data: { trainers: [trainer] } } }))
  expect(screen.getByRole('heading', { name: trainer.name })).toBeVisible()
  expect(document.querySelectorAll('.profile-info-grid .info-row')).toHaveLength(8)
  expect(document.querySelectorAll('.profile-info-grid .resource-loading-bar')).toHaveLength(0)
  expect(readDirectoryPage).toHaveBeenCalledExactlyOnceWith({ resource: 'trainers', subject: trainer.id })
})

it.each([true, false])('seeds the first self-profile render only with current grant evidence: %s', matches => {
  const trainer = { ...seed.trainers[0], version: 7 }
  const authority = 'a'.repeat(64)
  const readDirectoryPage = vi.fn(() => new Promise(() => {}))
  const snapshot = { user: { id: 'self', role: 'trainer', trainerId: trainer.id, selfProfileAuthority: matches ? authority : 'b'.repeat(64) }, sessionGeneration: 0, policy: seed.settings,
    data: { trainers: [], clients: [], sessions: [] }, capabilities: { readCaching: true, apiBackedWorkflows: true },
    accountReads: { trainerProfile: { items: [trainer], validatedAt: Date.now(), scope: { authority, personalWrite: true, rates: true, ownAvailability: true } } } }
  render(<PortalData value={{ snapshot, services: { readDirectoryPage, trainerService: {} }, refresh: vi.fn() }}><ActionConfirmationProvider><EditGuardProvider><ApiTrainerProfileEntry subject={trainer.id} navigate={vi.fn()} openClient={vi.fn()} /></EditGuardProvider></ActionConfirmationProvider></PortalData>)
  expect(document.querySelectorAll('.profile-info-grid .resource-loading-bar')).toHaveLength(matches ? 0 : 8)
  if (matches) expect(screen.getByRole('heading', { name: trainer.name })).toBeVisible()
})
