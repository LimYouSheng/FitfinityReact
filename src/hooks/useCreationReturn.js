import { readAfterSave } from '../services/readAfterSave.js'
import useReviewLifetime from './useReviewLifetime.js'
import { createContext, useCallback, useContext, useLayoutEffect, useRef, useState } from 'react'
import { useNotifications } from '../components/NotificationProvider.jsx'

export const CreationReturn = createContext(null)
export const useCreationReturn = () => useContext(CreationReturn)

const labels = {
  clients: 'Client created.', trainers: 'Trainer created.', admins: 'Admin created.',
  packages: 'Package created.', exercises: 'Exercise created.', content: 'Content created.',
  purchase: 'Package added.',
}

// Keep the original form busy until the authorized destination has loaded.
// Paged lists retain only the locator. Legacy Admin lists have a separate read.
export function useCreationDestination({ path, navigate }, services, cached, refresh) {
  const [destination, setDestination] = useState(null)
  const prepared = useRef(null)
  const begin = useReviewLifetime(false, path)
  const { notify } = useNotifications()
  useLayoutEffect(() => {
    if (destination && destination.path !== path) setDestination(null)
  }, [path, destination])
  const prepare = async (resource, record) => {
    const id = record.id
    const result = { resource, id }
    const current = begin()
    const read = operation => readAfterSave(() => operation(), current)
    try {
      if (cached) {
        if (resource === 'content') result.content = await read(() => services.readContent({ recoveryOnly: true, id }))
        const query = { locate: id }
        const page = await read(() => resource === 'admins' ? services.readAdminPage(query)
          : resource === 'content' ? services.readContentPage(query)
          : resource === 'clients' || resource === 'trainers' ? services.readDirectoryPage({ ...query, resource })
          : services.readCataloguePage({ ...query, resource, status: resource === 'exercises' ? 'active' : '' }))
        if (page.items.some(item => item.id === id)) result.page = page.currentPage
        else result.missing = true
      } else if (resource === 'admins') {
        // The portal refresh does not include Admin accounts. The list read
        // must still finish even if the unrelated portal snapshot failed.
        await refresh().catch(() => null)
        result.admins = await read(() => services.staffService.getAll())
      } else if (resource === 'content' && services.readContent) {
        result.content = await read(() => services.readContent({ id }))
      } else await read(refresh)
    } catch {
      // The write has committed. A failed read must never offer to submit it again.
      result.missing = true
    }
    prepared.current = result
    return record
  }
  const reveal = (resource, record) => {
    const id = record.id
    const match = prepared.current
    const target = resource === 'purchase' ? path : resource
    const notice = record.invitation === 'unknown' || (resource === 'admins' && !['sent', 'demo'].includes(record.invitation))
      ? { tone: 'warning', message: 'Account created. Invitation delivery could not be confirmed.' }
      : { message: labels[resource] }
    const receipt = match?.resource === resource && match.id === id ? match : { resource, id }
    prepared.current = null
    setDestination({ ...receipt, path: target, notice })
    if (path !== target) void navigate(target, { replace: true })
  }
  const complete = useCallback((receipt, found) => {
    const notice = found || receipt.notice.tone === 'warning' ? receipt.notice
      : { tone: 'warning', message: labels[receipt.resource] + ' The list is temporarily unavailable.' }
    notify({ ...notice, createdId: found ? receipt.id : undefined })
    setDestination(current => current === receipt ? null : current)
  }, [notify])
  return { prepare, reveal, destination: destination?.path === path ? destination : null, complete }
}

export function useCreatedList(resource) {
  const value = useCreationReturn()
  return value?.destination?.resource === resource ? value.destination : null
}

export function useAnnounceRow(receipt, found, pending) {
  const { complete } = useCreationReturn() ?? {}
  const delivered = useRef(null)
  useLayoutEffect(() => {
    if (!receipt || pending || delivered.current === receipt) return
    delivered.current = receipt
    complete(receipt, found)
  }, [receipt, found, pending, complete])
}
