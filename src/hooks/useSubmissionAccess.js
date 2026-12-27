import { useCallback, useContext, useState } from 'react'
import { PortalData } from './usePortalData.js'

// Presentation only. Keep the original, disabled editor behind its confirmation
// while a submitted change settles. The caller still enforces read access.
export function actionAvailable(allowed, submitting) {
  return Boolean(allowed || submitting)
}

export default function useSubmissionAccess(allowed, target) {
  const snapshot = useContext(PortalData)?.snapshot
  const scope = JSON.stringify([snapshot?.sessionGeneration, snapshot?.user?.id, snapshot?.user?.role, target])
  const [submission, setSubmission] = useState(null)
  if (submission !== null && submission !== scope) setSubmission(null)
  const onSubmitting = useCallback(active => {
    setSubmission(previous => active ? scope : previous === scope ? null : previous)
  }, [scope])
  // Call at dispatch, never during the preview. A permission change during
  // the preview must still cancel it without issuing a command.
  const submit = useCallback(async action => {
    onSubmitting(true)
    try { return await action() }
    finally { onSubmitting(false) }
  }, [onSubmitting])
  return { available: actionAvailable(allowed, submission === scope), onSubmitting, submit }
}
