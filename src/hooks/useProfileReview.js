import { useCallback } from 'react'
import useReviewLifetime from './useReviewLifetime.js'
import usePortalData from './usePortalData.js'

// Read only. Editors with drafts must still compare their baseline against the
// fresh result before previewing a change. Never replay a command here.
export default function useProfileReview(resource, record, revalidate) {
  const { snapshot, refresh } = usePortalData()
  const { id, version, status } = record
  const begin = useReviewLifetime(false, JSON.stringify([snapshot.sessionGeneration, snapshot.user.id, resource, id]))
  return useCallback(async review => {
    const current = begin()
    try { return await review(version) }
    catch (error) {
      if (error.code !== 'VERSION_CONFLICT' || !current()) throw error
      const next = revalidate ? await revalidate() : (await refresh())?.data?.[resource]?.find(row => row.id === id)
      if (!current() || next?.id !== id || next.status !== status || !(next.version > version)) {
        throw new Error('This action is no longer available for the current profile.', { cause: error })
      }
      try { return await review(next.version) }
      catch (retryError) {
        if (retryError.code !== 'VERSION_CONFLICT') throw retryError
        throw new Error('The profile changed again. Review the latest details before continuing.', { cause: retryError })
      }
    }
  }, [begin, version, revalidate, refresh, resource, id, status])
}
