import { useEffect, useRef } from 'react'
import { useEditGuard } from '../components/EditGuardProvider.jsx'
import usePortalData from './usePortalData.js'

/** Return to the permitted parent only after the server withdraws a previously opened view.
 * A mistyped link, a transient outage or a different login cannot redirect. */
export default function useReturnAfterCoverLoss(subject, granted, error, navigate, parent) {
  const { snapshot } = usePortalData()
  const { activeEdit } = useEditGuard()
  const scope = JSON.stringify([snapshot.user.id, snapshot.user.role, snapshot.sessionGeneration, subject])
  const opened = useRef(null)
  const denied = Boolean(error?.resourceDenied || error?.code === 'forbidden' || error?.status === 403 || error?.status === 404)
  const trainer = snapshot.user.role === 'trainer'
  useEffect(() => {
    if (opened.current?.scope !== scope) opened.current = null
    const destination = trainer && granted ? 'sessions' : parent
    if (destination && !denied) opened.current = { scope, destination }
    // Unmount the revoked editor first so normal navigation cannot raise a
    // Leave prompt for a draft this user is no longer allowed to view.
    if (denied && opened.current?.scope === scope && !activeEdit) {
      const route = opened.current.destination
      opened.current = null
      void navigate?.(route, { replace: true })
    }
  }, [scope, trainer, granted, parent, denied, activeEdit, navigate])
  return denied
}
