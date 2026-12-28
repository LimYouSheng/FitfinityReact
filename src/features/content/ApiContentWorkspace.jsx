import { useCreatedList, useCreationReturn } from '../../hooks/useCreationReturn.js'
import useResourcePage from '../../hooks/useResourcePage.js'
import { contentPageQuery, contentPageKey } from '../../services/apiPortalContent.js'
import { ConfirmationCheckScope } from '../../components/ConfirmDialog.jsx'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import { useEffect, useState } from 'react'
import usePortalActions from '../../hooks/usePortalActions.js'
import ContentManagementPage from './ContentManagementPage.jsx'

export default function ApiContentWorkspace({ readOnly, services, readPage, revision, generation, detailId, onNavigate, onBack }) {
  const { runAction, reload } = usePortalActions()
  const [result, setResult] = useState(null)
  const creationReturn = useCreationReturn()
  const [attempt, setAttempt] = useState(0)
  const recovery = readPage && detailId ? services.peekRecovery?.({ resource: 'content', id: detailId }) : null
  const arrival = useCreatedList('content')
  const prepared = !detailId && arrival?.content
  const ready = prepared ? { generation, detailId, value: prepared } : result?.generation === generation && result.detailId === detailId ? result : recovery ? { generation, detailId, value: recovery } : null
  if (prepared && result?.value !== prepared) setResult({ generation, detailId, value: prepared })
  const direct = useResourcePage({ subject: detailId }, detailId, ready?.value && readPage && detailId && detailId !== 'new' ? readPage : undefined, revision, contentPageQuery, contentPageKey, 0, true)
  useEffect(() => {
    let current = true
    if (prepared) return
    // A list has no command of its own. An omitted scope would reconcile every editor.
    services.readContent({ ...(readPage && { recoveryOnly: true }), id: detailId ?? null }).then(value => { if (current) setResult({ generation, detailId, value }) })
      .catch(error => { if (current) setResult({ generation, detailId, error }) })
    return () => { current = false }
  }, [services, readPage, generation, detailId, attempt, prepared])
  const retry = () => { setResult(null); setAttempt(value => value + 1) }
  if (!ready || ready.error) return <>{ready?.error && <FailureFeedback error={ready.error} onRecover={retry} reading retained />}<ContentManagementPage readOnly={readOnly} loading entries={[]} detailId={detailId} onNavigate={onNavigate} onBack={onBack} /></>
  return <ConfirmationCheckScope pending={direct?.authorityPending}>{direct?.error && <FailureFeedback error={direct.error} onRecover={direct.retry} reading retained />}<ContentManagementPage readOnly={readOnly} loading={Boolean(direct?.pending || (direct?.error && !direct.items.length))} readPage={readPage} revision={revision} entries={direct ? direct.items : (ready.value.entries ?? [])} detailId={detailId} onNavigate={onNavigate} onBack={onBack} guardUncertain
    receipt={ready.value.receipt} retained={ready.value.pending ?? ready.value.receipt?.input}
    readCurrent={direct?.revalidateProfile ?? (async () => {
      const value = await services.readContent({ id: detailId })
      setResult({ generation, detailId, value })
      return value.entries.find(entry => entry.id === detailId)
    })}
    onSave={async options => {
      try {
        const result = await runAction(() => services.contentService.save(options), options.id ? { message: 'Content saved.' } : null, { inlineReview: Boolean(options.id) })
        return options.id ? result : creationReturn.prepare('content', result)
      } catch (failure) {
        if (failure.status === 403 && failure.code === 'forbidden') void reload()
        throw failure
      }
    }} /></ConfirmationCheckScope>
}
