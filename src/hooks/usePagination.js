import { useCallback, useLayoutEffect, useMemo } from 'react'
import { useAnnounceRow } from './useCreationReturn.js'
import { LIST_PAGE_SIZE, paginate } from '../app/pagination.js'
import usePageState from './usePageState.js'

export default function usePagination(items, resetKey = '', stateKey = 'pagination', remote = null, created = null, loading = false, linkedId) {
  const [saved, setSaved] = usePageState(stateKey, () => ({ resetKey, page: 1 }))
  // Locate a linked row once, then keep manual page changes within that link.
  const locateId = created?.id ?? (saved.linkedId !== linkedId ? linkedId : null)
  const index = locateId && !remote ? items.findIndex(row => row.id === locateId) : -1
  const selected = saved.resetKey === resetKey ? saved.page : 1
  const page = remote ? remote.requestedPage : index >= 0 ? Math.floor(index / LIST_PAGE_SIZE) + 1 : selected
  const remoteSetPage = remote?.setPage
  const setPage = useCallback(next => remoteSetPage ? remoteSetPage(next) : setSaved({
    resetKey, page: typeof next === 'function' ? next(page) : next, ...(linkedId && { linkedId }),
  }), [resetKey, page, setSaved, remoteSetPage, linkedId])

  useLayoutEffect(() => {
    if (!remoteSetPage && page !== selected) setPage(page)
    else if (!remoteSetPage && saved.resetKey !== resetKey) setSaved({ resetKey, page: 1 })
  }, [resetKey, saved.resetKey, setSaved, remoteSetPage, page, selected, setPage])

  const result = useMemo(() => remote ? { items: remote.items, currentPage: remote.currentPage ?? page, pageCount: remote.pageCount ?? Math.max(1, page), pending: remote.pending } : paginate(items, page), [items, page, remote])

  useLayoutEffect(() => {
    if (!loading && !result.pending && page !== result.currentPage) setPage(result.currentPage)
  }, [loading, page, result.currentPage, result.pending, setPage])

  useAnnounceRow(created, Boolean(created && result.items.some(row => row.id === created.id)), !created?.missing && !remote?.error && (loading || result.pending))
  return { ...result, total: remote ? remote.total : items.length, setPage }
}
