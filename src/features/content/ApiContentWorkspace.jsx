import FailureFeedback from '../../components/FailureFeedback.jsx'
import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import { useEffect, useState } from 'react'
import usePortalActions from '../../hooks/usePortalActions.js'
import ContentManagementPage from './ContentManagementPage.jsx'

export default function ApiContentWorkspace({ services, generation, detailId, onNavigate, onBack }) {
  const { runAction } = usePortalActions()
  const [result, setResult] = useState(null)
  const [attempt, setAttempt] = useState(0)
  const [checking, setChecking] = useState(false)
  useEffect(() => {
    let current = true
    services.readContent().then(value => { if (current) setResult({ generation, detailId, value }) })
      .catch(error => { if (current) setResult({ generation, detailId, error }) })
    return () => { current = false }
  }, [services, generation, detailId, attempt])
  const retry = () => { setResult(null); setAttempt(value => value + 1) }
  const ready = result?.generation === generation && result.detailId === detailId ? result : null
  if (!ready) return <LoadingIndicator label="Loading content…" />
  if (ready.error) return <FailureFeedback error={ready.error} onRecover={() => retry()} reading />
  if (ready.value.pending) return <div><FailureFeedback error="Save not confirmed. Check the original content save before making another change." />
    <button data-action-size="form" disabled={checking} onClick={async () => {
      setChecking(true)
      try { await runAction(() => services.contentService.save(ready.value.pending), { message: 'Content save confirmed.' }); retry() }
      catch { /* Original intent remains in the adapter; the action banner reports the error. */ }
      finally { setChecking(false) }
    }} aria-label={checking ? 'Checking Content…' : 'Check Previous Content Save'} className="secondary-button">{checking ? 'Checking' : "Check"}</button>
  </div>
  return <ContentManagementPage entries={ready.value.entries} detailId={detailId} onNavigate={onNavigate} onBack={onBack} guardUncertain
    onSave={options => runAction(() => services.contentService.save(options), { message: 'Content saved.' })} />
}
