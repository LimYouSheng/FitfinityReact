import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { PortalData } from '../../hooks/usePortalData.js'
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
