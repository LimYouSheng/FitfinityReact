import { cleanup, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import ClientsPage from '../features/clients/ClientsPage.jsx'
import AdminDirectory from '../features/staff/AdminDirectory.jsx'
import TrainerAssignedClients from '../features/trainers/TrainerAssignedClients.jsx'
import TrainersPage from '../features/trainers/TrainersPage.jsx'
import { PortalData } from '../hooks/usePortalData.js'
import { render } from '../test/renderWithNotifications.jsx'

afterEach(cleanup)

it.each(['Admins', 'Trainers', 'Assigned Clients', 'Clients'])('distinguishes inactive and pending rows on %s', async list => {
  const user = { id: 'owner', role: 'owner' }
  const statuses = list === 'Admins' ? ['active', 'inactive'] : ['active', 'pending', 'inactive']
  const items = statuses.map((status, index) => ({
    id: status, name: 'Row ' + index, type: 'Individual', trainerId: 'trainer', trainerType: 'Strength',
    details: { name: 'Row ' + index, email: index + '@example.test', gender: 'Other' },
    status: status === 'inactive' ? status : 'active',
    intakePending: status === 'pending', awaitingAvailability: status === 'pending',
    package: { trainerId: 'trainer', status: 'active', total: 5, used: 1 },
  }))
  const readPage = vi.fn().mockResolvedValue({ items, total: items.length, currentPage: 1, pageCount: 1 })
  const snapshot = { user, sessionGeneration: 1, capabilities: { readCaching: true, apiBackedWorkflows: true } }
  render(<PortalData value={{ snapshot, services: { readDirectoryPage: readPage } }}>
    {list === 'Admins' && <AdminDirectory records={[]} readPage={readPage} />}
    {list === 'Trainers' && <TrainersPage trainers={[]} readPage={readPage} />}
    {list === 'Assigned Clients' && <TrainerAssignedClients trainer={{ id: 'trainer' }} clients={[]} sessions={[]} weeklyFrequencies={[1]} />}
    {list === 'Clients' && <ClientsPage user={user} trainers={[]} clients={[]} readPage={readPage} />}
  </PortalData>)
  await screen.findByText('Row 0')
  expect(readPage).toHaveBeenCalledOnce()
  const badges = [...document.querySelectorAll('.compact-list-row .inline-inactive')]
  if (list === 'Clients' || list === 'Assigned Clients') {
    const pending = screen.getByText('Row 1').closest('.compact-list-row')
    expect(pending).not.toHaveClass('inactive-row')
    if (list === 'Assigned Clients') expect(pending.querySelector('.inline-inactive')).toBeNull()
    else expect(pending.querySelector('.inline-inactive')).toHaveTextContent(/^Pending$/)
  }
  if (list === 'Clients') {
    expect(badges).toHaveLength(1)
    expect(badges[0]).not.toHaveClass('neutral')
    return
  }
  const inactive = list === 'Assigned Clients' ? 'Client inactive' : 'Inactive'
  expect(badges.map(badge => badge.textContent)).toEqual(list === 'Trainers' ? ['Pending', inactive] : [inactive])
  expect(badges.at(-1)).toHaveClass('status-badge', 'neutral')
  if (list === 'Trainers') expect(badges[0]).not.toHaveClass('neutral')
})
