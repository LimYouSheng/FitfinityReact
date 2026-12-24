import { useEffect, useRef } from 'react'
import { useEditGuard } from '../components/EditGuardProvider.jsx'
import usePortalData from './usePortalData.js'

/** Replace an open cover route only after the server withdraws that grant.
 * A mistyped link, a transient outage or a different login cannot redirect. */
export default function useReturnAfterCoverLoss(subject, granted, error, navigate) {
  const { snapshot } = usePortalData()
  const { activeEdit } = useEditGuard()
  const scope = JSON.stringify([snapshot.user.id, snapshot.sessionGeneration, subject])
  const opened = useRef(null)
  const denied = Boolean(error?.resourceDenied || error?.code === 'forbidden' || error?.status === 404)
  const trainer = snapshot.user.role === 'trainer'
  useEffect(() => {
    if (!trainer || opened.current !== scope) opened.current = null
    if (trainer && granted && !denied) opened.current = scope
    // Unmount the revoked editor first so normal navigation cannot raise a
    // Leave prompt for a draft this Trainer is no longer allowed to submit.
    if (denied && opened.current === scope && !activeEdit) {
      opened.current = null
      void navigate('sessions', { replace: true })
    }
  }, [scope, trainer, granted, denied, activeEdit, navigate])
  return denied
}
