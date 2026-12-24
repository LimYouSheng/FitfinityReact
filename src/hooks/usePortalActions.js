import { readAfterSave } from '../services/readAfterSave.js'
import useReviewLifetime from './useReviewLifetime.js'
import { useCallback } from 'react'
import usePortalData from './usePortalData.js'
import { useNotifications } from '../components/NotificationProvider.jsx'

// A committed write stays successful if only the follow-up refresh fails.
// PortalDataProvider retains the retry banner so callers never repeat the write.
export default function usePortalActions() {
  const { refresh } = usePortalData()
  const { runAction } = useNotifications()
  const reload = useCallback(() => refresh().catch(() => null), [refresh])
  const begin = useReviewLifetime(false, refresh)
  const refreshConfirmed = useCallback(() => readAfterSave(() => refresh(), begin()).catch(() => null), [refresh, begin])
  return { runAction, reload, refreshConfirmed }
}
