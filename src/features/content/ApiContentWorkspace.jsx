import { useCreatedList, useCreationReturn } from '../../hooks/useCreationReturn.js'
import BusyLabel from '../../components/BusyLabel.jsx'
import useResourcePage from '../../hooks/useResourcePage.js'
import { contentPageQuery, contentPageKey } from '../../services/apiPortalContent.js'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import { useEffect, useState } from 'react'
import usePortalActions from '../../hooks/usePortalActions.js'
import ContentManagementPage from './ContentManagementPage.jsx'

export default function ApiContentWorkspace({ readOnly, services, readPage, revision, generation, detailId, onNavigate, onBack }) {
  const { runAction } = usePortalActions()
  const [result, setResult] = useState(null)
  const creationReturn = useCreationReturn()
  const [attempt, setAttempt] = useState(0)
  const [checking, setChecking] = useState(false)
  const recovery = readPage ? services.peekRecovery?.({ resource: 'content' }) : null
  const arrival = useCreatedList('content')
  const prepared = !detailId && arrival?.content
  const ready = prepared ? { generation, detailId, value: prepared } : result?.generation === generation && result.detailId === detailId ? result : recovery ? { generation, detailId, value: recovery } : null
  if (prepared && result?.value !== prepared) setResult({ generation, detailId, value: prepared })
  const direct = useResourcePage({ subject: detailId }, detailId, ready?.value && !ready.value.pending && readPage && detailId && detailId !== 'new' ? readPage : undefined, revision, contentPageQuery, contentPageKey)
  useEffect(() => {
    let current = true
    if (prepared) return
    services.readContent(readPage ? { recoveryOnly: true } : undefined).then(value => { if (current) setResult({ generation, detailId, value }) })
      .catch(error => { if (current) setResult({ generation, detailId, error }) })
    return () => { current = false }
  }, [services, readPage, generation, detailId, attempt, prepared])
  const retry = () => { setResult(null); setAttempt(value => value + 1) }
  if (!ready || ready.error) return <>{ready?.error && <FailureFeedback error={ready.error} onRecover={retry} reading retained />}<ContentManagementPage readOnly={readOnly} loading entries={[]} detailId={detailId} onNavigate={onNavigate} onBack={onBack} /></>
  if (ready.value.pending) return <div><FailureFeedback error="Save not confirmed. Check the original content save before making another change." />
    <button data-action-size="form" disabled={checking} onClick={async () => {
      setChecking(true)
      try { await runAction(() => services.contentService.save(ready.value.pending), { message: 'Content save confirmed.' }); retry() }
      catch { /* Original intent remains in the adapter; the action banner reports the error. */ }
      finally { setChecking(false) }
    }} aria-label={checking ? 'Checking Content' : 'Check Previous Content Save'} className="secondary-button">{checking ? <BusyLabel>Checking</BusyLabel> : "Check"}</button>
  </div>
  return <>{direct?.error && <FailureFeedback error={direct.error} onRecover={direct.retry} reading retained />}<ContentManagementPage readOnly={readOnly} loading={Boolean(direct?.pending || (direct?.error && !direct.items.length))} readPage={readPage} revision={revision} entries={direct ? direct.items : (ready.value.entries ?? [])} detailId={detailId} onNavigate={onNavigate} onBack={onBack} guardUncertain
    onSave={async options => {
      const result = await runAction(() => services.contentService.save(options), options.id ? { message: 'Content saved.' } : null)
      return options.id ? result : creationReturn.prepare('content', result)
    }} /></>
}
