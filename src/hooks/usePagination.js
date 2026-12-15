import { useCallback, useEffect, useMemo } from 'react'
import { paginate } from '../app/pagination.js'
import usePageState from './usePageState.js'

export default function usePagination(items, resetKey = '', stateKey = 'pagination', remote = null) {
  const [saved, setSaved] = usePageState(stateKey, () => ({ resetKey, page: 1 }))
  const page = remote ? remote.requestedPage : saved.resetKey === resetKey ? saved.page : 1
  const remoteSetPage = remote?.setPage
  const setPage = useCallback(next => remoteSetPage ? remoteSetPage(next) : setSaved({ resetKey, page: typeof next === 'function' ? next(page) : next }), [resetKey, page, setSaved, remoteSetPage])

  useEffect(() => {
    if (!remoteSetPage && saved.resetKey !== resetKey) setSaved({ resetKey, page: 1 })
  }, [resetKey, saved.resetKey, setSaved, remoteSetPage])

  const result = useMemo(() => remote ? { items: remote.items, currentPage: remote.currentPage ?? page, pageCount: remote.pageCount ?? Math.max(1, page), pending: remote.pending } : paginate(items, page), [items, page, remote])

  useEffect(() => {
    if (!result.pending && page !== result.currentPage) setPage(result.currentPage)
  }, [page, result.currentPage, result.pending, setPage])

  return { ...result, total: remote ? remote.total : items.length, setPage }
}
