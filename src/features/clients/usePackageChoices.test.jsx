import { act, cleanup, fireEvent, renderHook, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { ActionConfirmationProvider } from '../../components/ActionConfirmationProvider.jsx'
import { EditGuardProvider } from '../../components/EditGuardProvider.jsx'
import { seed } from '../../data/seed.js'
import { PortalData } from '../../hooks/usePortalData.js'
import { render } from '../../test/renderWithNotifications.jsx'
import RenewPackageDialog from './RenewPackageDialog.jsx'
import usePackageChoices from './usePackageChoices.js'

const first = { id: 'first', name: 'First', version: 1, status: 'active' }
const selected = { id: 'selected', name: 'Exact selected package', version: 4, status: 'inactive' }
afterEach(cleanup)
it('keeps an off-page selected template separate from each bounded search page', async () => {
  const readCataloguePage = vi.fn(async query => query.subject
    ? { items: [selected], currentPage: 1, pageCount: 1, total: 1 }
    : { items: [{ ...first, id: `page-${query.page}`, name: `Page ${query.page}` }], currentPage: query.page, pageCount: 2, total: 11 })
  const wrapper = ({ children }) => <PortalData value={{ snapshot: { capabilities: { readCaching: true }, user: { id: 'owner', role: 'owner' }, sessionGeneration: 0 }, services: { readCataloguePage } }}>{children}</PortalData>
  const { result } = renderHook(() => usePackageChoices(selected.id, []), { wrapper })
  await waitFor(() => expect(result.current.items.map(row => row.id)).toEqual(['page-1', 'selected']))
  expect(result.current.items[1]).toEqual(selected)
  act(() => result.current.remote.setPage(2))
  await waitFor(() => expect(result.current.items.map(row => row.id)).toEqual(['page-2', 'selected']))
  expect(readCataloguePage).toHaveBeenCalledWith({ resource: 'packages', page: 2, query: '', status: 'active', category: '', selection: true })
  expect(readCataloguePage.mock.calls.filter(([query]) => query.subject)).toHaveLength(1)
})
it('uses the first authorized option as the default only when no package is already selected', async () => {
  const readCataloguePage = vi.fn(async () => ({ items: [first], currentPage: 1, pageCount: 1, total: 1 }))
  const wrapper = ({ children }) => <PortalData value={{ snapshot: { capabilities: { readCaching: true } }, services: { readCataloguePage } }}>{children}</PortalData>
  const { result } = renderHook(() => usePackageChoices('', []), { wrapper })
  await waitFor(() => expect(result.current.defaultId).toBe('first'))
  expect(readCataloguePage).toHaveBeenCalledExactlyOnceWith({ resource: 'packages', page: 1, query: '', status: 'active', category: '', selection: true })
})

it.each(['active', 'inactive', 'none'])('uses the reviewed renewal template without defaulting to a different purchase (%s)', async status => {
  const current = status === 'none' ? null : { ...seed.clients[0].package, templateId: selected.id, sessionsPerWeek: 1 }
  const client = { ...seed.clients[0], package: current }
  const review = vi.fn().mockResolvedValue({
    ...client, version: 2, minimumStartDate: '2026-10-05', expected: 'a'.repeat(64), clientPreferences: [],
    fixedWeeklySchedule: current ? [{ id: 'Monday', day: 'Monday', from: '10:00', to: '11:00' }] : [],
  })
  const offered = { ...first, total: 12, validityDays: 90 }
  let rejectCatalogue
  const unavailable = status === 'none' && new Promise((_, reject) => { rejectCatalogue = reject })
  const readCataloguePage = vi.fn(async query => {
    if (rejectCatalogue) return unavailable
    return query.subject
      ? { items: [{ ...selected, status, total: 24, validityDays: 180 }], currentPage: 1, pageCount: 1, total: 1 }
      : { items: [offered], currentPage: 1, pageCount: 2, total: 11 }
  })
  const snapshot = { capabilities: { readCaching: true }, user: { id: 'owner', role: 'owner' } }
  const save = vi.fn()
  render(<PortalData value={{ snapshot, services: { readCataloguePage } }}>
    <ActionConfirmationProvider><EditGuardProvider>
      <RenewPackageDialog client={client} trainers={seed.trainers} sessions={[]} packages={[offered]}
        policy={seed.settings} today="2026-09-09" onSave={save} onClose={vi.fn()} renewalWorkflow={{ review }} />
    </EditGuardProvider></ActionConfirmationProvider>
  </PortalData>)
  const next = () => screen.getByRole('button', { name: 'Continue to Client Availability' })
  if (unavailable) {
    await waitFor(() => expect(screen.getByLabelText('Available from')).toHaveValue('05/10/2026'))
    await act(async () => { rejectCatalogue(new Error('Catalogue temporarily unavailable')) })
    expect(screen.getByLabelText('PT Package')).toBeDisabled()
    expect(next()).toBeDisabled()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    const attempts = readCataloguePage.mock.calls.length
    rejectCatalogue = null
    await act(async () => { window.dispatchEvent(new Event('online')) })
    expect(readCataloguePage).toHaveBeenCalledTimes(attempts + 1)
  }
  await waitFor(() => expect(next()).toBeEnabled())
  const field = screen.getByLabelText('PT Package')
  expect(field).toHaveValue(current ? selected.id : '')
  expect(readCataloguePage.mock.calls.some(([query]) => query.subject === selected.id)).toBe(Boolean(current))
  if (status !== 'active') {
    fireEvent.click(next())
    expect(field).toHaveAccessibleDescription('Choose an active PT package.')
    expect(screen.getByRole('alert')).toHaveTextContent('Choose an active PT package.')
    fireEvent.change(field, { target: { value: first.id } })
    expect(field).toHaveValue(first.id)
  }
  expect(save).not.toHaveBeenCalled()
})
