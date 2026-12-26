import { cleanup, fireEvent, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import ClientsPage from '../features/clients/ClientsPage.jsx'
import ContentManagementPage from '../features/content/ContentManagementPage.jsx'
import ExerciseLibraryPage from '../features/exercises/ExerciseLibraryPage.jsx'
import MessagesPage from '../features/messages/MessagesPage.jsx'
import SessionsPage from '../features/sessions/SessionsPage.jsx'
import AdminDirectory from '../features/staff/AdminDirectory.jsx'
import TrainerAssignedClients from '../features/trainers/TrainerAssignedClients.jsx'
import TrainersPage from '../features/trainers/TrainersPage.jsx'
import { render } from '../test/renderWithNotifications.jsx'
import { ActionConfirmationProvider } from './ActionConfirmationProvider.jsx'
import { EditGuardProvider } from './EditGuardProvider.jsx'

beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const owner = { id: 'owner', role: 'owner' }

it.each([
  ['client', <ClientsPage user={owner} clients={[]} trainers={[]} />],
  ['trainer', <TrainersPage trainers={[]} />],
  ['admin', <AdminDirectory records={[]} />],
  ['assigned clients', <TrainerAssignedClients trainer={{ id: 'trainer' }} clients={[]} sessions={[]} weeklyFrequencies={[1]} />],
  ['sessions', <SessionsPage user={owner} sessions={[]} clients={[]} trainers={[]} />],
  ['exercises', <ExerciseLibraryPage user={owner} exercises={[]} categories={[]} />],
  ['content', <ContentManagementPage entries={[]} />],
  ['messages', <MessagesPage user={owner} messages={[]} />],
])('counts only a nonblank search when the %s filters close', (label, page) => {
  render(<ActionConfirmationProvider><EditGuardProvider>{page}</EditGuardProvider></ActionConfirmationProvider>)
  const empty = screen.getByText(/^No (messages|matching|exercises)/).textContent
  const toggle = screen.getByRole('button', { name: label === 'messages' ? 'Message filters' : 'List filters' })
  fireEvent.click(toggle)
  const input = () => screen.getByLabelText('Search ' + label)
  fireEvent.change(input(), { target: { value: 'New Client' } })
  fireEvent.click(toggle)
  expect(toggle).toHaveTextContent('Search')
  fireEvent.click(toggle)
  fireEvent.change(input(), { target: { value: ' ' } })
  fireEvent.click(toggle)
  expect(toggle).toHaveTextContent(/^$/)
  expect(screen.getByText(empty)).toBeVisible()
  fireEvent.click(toggle)
  expect(input()).toHaveValue(' ')
})
