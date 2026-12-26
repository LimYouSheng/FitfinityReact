import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { ActionConfirmationProvider } from '../components/ActionConfirmationProvider.jsx'
import { EditGuardProvider } from '../components/EditGuardProvider.jsx'
import { useNotifications } from '../components/NotificationProvider.jsx'
import { seed } from '../data/seed.js'
import ApiTrainerProfileEntry from '../features/trainers/ApiTrainerProfileEntry.jsx'
import AdminManagementPage from '../features/staff/AdminManagementPage.jsx'
import TrainerProfileRoute from '../features/trainers/TrainerProfileRoute.jsx'
import useAppNavigation from '../hooks/useAppNavigation.js'
import { ConfirmationChecking } from '../hooks/useDialogReturn.js'
import { PortalData } from '../hooks/usePortalData.js'
import { render } from './renderWithNotifications.jsx'

afterEach(() => {
  cleanup()
  history.replaceState(null, '', '/')
  vi.restoreAllMocks()
})

// Exercise the same route exit and notification owner used by PortalWorkspace.
function Workspace({ trainer }) {
  const { clear } = useNotifications()
  const { path, navigate } = useAppNavigation('owner', clear)
  if (path === `trainers/${trainer.id}`) return <TrainerProfileRoute ownerMode trainer={trainer} navigate={navigate} />
  return <button onClick={() => navigate('dashboard')}>{path}</button>
}

it.each([
  ['Deactivate Trainer', 'trainers', 'Trainer deactivated.'],
])('keeps the %s result through the directory redirect only', async (action, directory, message) => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  const trainer = { ...seed.trainers[0], version: 1, status: 'active' }
  history.replaceState(null, '', `/#/${directory}/${trainer.id}`)
  const snapshot = {
    user: { id: 'owner', role: 'owner' }, sessionGeneration: 0, policy: seed.settings,
    data: { trainers: [trainer], clients: [], sessions: [] },
    capabilities: { apiBackedWorkflows: true, trainerDeactivationWrites: true },
  }
  const save = vi.fn().mockResolvedValue({ id: trainer.id, version: 2 })
  const services = {
    trainerService: { deactivate: save },
    reviewTrainerDeactivation: async () => ({ reviewed: { ...trainer, sessions: [] }, replacements: {} }),
  }
  const refresh = vi.fn().mockResolvedValue(snapshot)
  render(<PortalData value={{ snapshot, services, refresh, today: '2026-10-13' }}><ActionConfirmationProvider><EditGuardProvider>
    <Workspace trainer={trainer} />
  </EditGuardProvider></ActionConfirmationProvider></PortalData>)
  fireEvent.click(screen.getByRole('button', { name: action }))
  const review = within(await screen.findByRole('dialog'))
  const confirm = review.getByRole('button', { name: action })
  await waitFor(() => expect(confirm).toBeEnabled())
  fireEvent.click(confirm)
  const destination = await screen.findByRole('button', { name: directory })
  expect(save).toHaveBeenCalledOnce()
  expect(refresh).toHaveBeenCalledOnce()
  expect(screen.getByRole('status')).toHaveTextContent(message)
  fireEvent.click(destination)
  await screen.findByRole('button', { name: 'dashboard' })
  expect(screen.queryByRole('status')).toBeNull()
})

it.each(['Admin', 'Trainer'])('waits for the first %s status before showing the matching action', async kind => {
  const record = {
    Admin: { id: 'admin', role: 'admin', details: { name: 'Manager', email: 'admin@example.test' }, approvalNeeded: {} },
    Trainer: seed.trainers[0],
  }[kind]
  const inactive = { ...record, version: 2, status: 'inactive' }
  const detail = Promise.withResolvers()
  const next = Promise.withResolvers()
  const read = vi.fn().mockReturnValueOnce(detail.promise).mockReturnValue(next.promise)
  const services = {
    readDirectoryPage: read, staffService: { getById: read }, trainerService: {},
    previewTrainerReactivation: vi.fn(),
  }
  const snapshot = {
    user: { id: 'owner', role: 'owner' }, sessionGeneration: 0, policy: seed.settings,
    data: { trainers: [], clients: [], sessions: [] },
    capabilities: { readCaching: true, apiBackedWorkflows: true,
      trainerDeactivationWrites: true, trainerReactivationWrites: true },
  }
  const page = serverAt => <PortalData value={{ snapshot: { ...snapshot, serverAt }, services, today: '2026-10-13' }}>
    <ActionConfirmationProvider><EditGuardProvider><ConfirmationChecking value={serverAt === 'second'}>
      {kind === 'Admin' && <AdminManagementPage services={services} viewerRole="owner" selectedId={record.id} readRevision={serverAt} />}
      {kind === 'Trainer' && <ApiTrainerProfileEntry subject={record.id} ownerMode />}
    </ConfirmationChecking></EditGuardProvider></ActionConfirmationProvider>
  </PortalData>
  const view = render(page('first'))
  const menu = () => within(document.querySelector('.profile-tabs'))
  expect(menu().getByText('Overview')).toBeInTheDocument()
  expect(menu().queryByText(/^(De|Re)activate /)).toBeNull()
  const result = kind === 'Admin' ? inactive : {
    items: [inactive], scope: { authority: 'a'.repeat(64) }, directory: { data: { trainers: seed.trainers } },
  }
  await act(async () => detail.resolve(result))
  const action = menu().getByText(`Reactivate ${kind}`)
  await act(async () => view.rerender(page('second')))
  expect(read).toHaveBeenCalledTimes(2)
  expect(action).toBeInTheDocument()
  await act(async () => next.resolve(result))
  expect(menu().getByText(`Reactivate ${kind}`)).toBeEnabled()
})
