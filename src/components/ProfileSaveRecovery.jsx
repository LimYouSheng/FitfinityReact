import FailureFeedback from './FailureFeedback.jsx'
import { useCallback, useEffect, useState } from 'react'
import { useActionConfirmation } from './ActionConfirmationProvider.jsx'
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
  const confirm = useActionConfirmation()
  const [state, setState] = useState(null)
  const [checking, setChecking] = useState(false)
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
      if (!current) return
      setState({ generation, ...result })
    }).catch(error => { if (current) setState({ generation, pending: [], error: error.message }) })
    return () => { current = false }
  }, [services, generation, serverAt, retry, onRecovered, editing])
  if (editing || !state || state.generation !== generation) return null
  return <>
    {state.error && <FailureFeedback error={state.error} reading />}
    {state.pending.map(({ kind, label, error }) => <section key={kind}>
      <FailureFeedback error={`Save not confirmed. Use Save ${label} to check and complete the original request.`} />
      {error && <FailureFeedback error={error} />}
      <button data-action-size="form" type="button" disabled={checking} onClick={async () => {
        await confirm({ busyLabel: 'Checking', title: `Save ${label.toLowerCase()}?`, message: 'Check the original receipt, then retry only the original values if no completed receipt exists. Later edits will not be sent.', confirmLabel: 'Save' }, async () => {
          setChecking(true)
          try { const saved = await services.resumeProfileSave({ kind }); setRetry(value => value + 1); if (saved) await onRecovered() }
          catch (error) { const result = await services.recoverProfileSaves({}); setState({ generation, ...result, error: error.message }) }
          finally { setChecking(false) }
        })
      }} className="secondary-button" aria-label={`Save ${label}`}>Save</button>
    </section>)}
  </>
}
