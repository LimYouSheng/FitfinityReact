import { useCallback, useEffect, useState } from 'react'
import { PORTAL_ACTION_FAILED } from './NotificationProvider.jsx'
import { useEditGuard } from './EditGuardProvider.jsx'
import { PORTAL_NAVIGATION } from '../hooks/usePortalData.js'
import usePortalData from '../hooks/usePortalData.js'
import usePortalActions from '../hooks/usePortalActions.js'

/** Recovery lives above routes; Cancel never abandons an already-sent command. */
export default function ProfileSaveRecovery() {
  const { snapshot, services } = usePortalData()
  const { activeEdit } = useEditGuard()
  const { reload, runAction } = usePortalActions()
  const recovered = useCallback(() => runAction(reload, { message: 'Previous save confirmed.' }), [reload, runAction])
  return <ProfileSaveRecoveryPanel editing={Boolean(activeEdit)} services={services} generation={snapshot.sessionGeneration} serverAt={snapshot.serverAt} onRecovered={recovered} />
}

export function ProfileSaveRecoveryPanel({ services, generation, serverAt, onRecovered, editing = false }) {
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    const failed = () => setRetry(value => value + 1)
    window.addEventListener(PORTAL_ACTION_FAILED, failed)
    window.addEventListener(PORTAL_NAVIGATION, failed)
    return () => { window.removeEventListener(PORTAL_ACTION_FAILED, failed); window.removeEventListener(PORTAL_NAVIGATION, failed) }
  }, [])
  useEffect(() => {
    // The original editor must consume its own successful retry. Clearing its
    // creation command in the background could turn a later Save into a new create.
    if (editing || !services.recoverProfileSaves) return
    let current = true
    services.recoverProfileSaves({}).then(result => {
      if (current && result.recovered) return onRecovered()
    }).catch(() => { /* Keep the original intent through a failed background read. */ })
    return () => { current = false }
  }, [services, generation, serverAt, retry, onRecovered, editing])
  return null
}
