import { useNotifications } from '../../components/NotificationProvider.jsx'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import AdminProposalReview, { reviewableOperation } from './AdminProposalReview.jsx'
import { useEffect, useEffectEvent, useState } from 'react'
import useReadRetention from '../../hooks/useReadRetention.js'
import { approvalKey } from '../../services/apiPortalApprovals.js'
import { useActionConfirmation } from '../../components/ActionConfirmationProvider.jsx'
import { contentErrors } from '../../app/content.js'

export default function AdminApprovalInbox({ services, user, subject }) {
  const { notify } = useNotifications()
  const key = approvalKey({ subject })
  useReadRetention([key])
  const [selected, setSelected] = useState(() => services.peekRead?.({ key })?.value.items.find(item => item.id === subject))
  const [readFailed, setReadFailed] = useState(false)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const [busy, setBusy] = useState(false)
  const [attempt, setAttempt] = useState(null)
  const confirm = useActionConfirmation()
  const load = useEffectEvent(() => services.readAdminRequests({ subject, force: revision > 0 }))
  useEffect(() => {
    let current = true
    load().then(value => {
      if (!current) return
      const row = value.items.find(item => item.id === subject)
      if (!row) throw new Error('This request is unavailable.')
      if (value.pending && value.pending.id !== subject) throw new Error('Check the previous decision before reviewing this request.')
      setReadFailed(false)
      setSelected(row)
      setAttempt(value.pending)
      setError('')
    }).catch(failure => { if (current) { setSelected(null); setReadFailed(true); setError(failure.message) } })
    return () => { current = false }
  }, [revision, subject])
  const accept = result => {
    if (result.id !== subject) throw new Error('This decision refers to a different request.')
    setSelected(result); setAttempt(null); setError('')
    if (['approved', 'rejected', 'cancelled'].includes(result.status)) {
      notify({ tone: result.status === 'rejected' ? 'warning' : 'success', message: 'Request ' + result.status + '.' })
    }
  }
  const decide = async decision => {
    if (busy || !selected) return
    const input = attempt ?? { id: selected.id, expectedVersion: selected.version, decision }
    const label = { approved: 'Approve', rejected: 'Reject', cancelled: 'Cancel Request' }[input.decision]
    const commit = async () => {
      setBusy(true); setError(''); setAttempt(input)
      try { accept(await services.decideAdminRequest(input)) }
      catch (failure) {
        setError(failure.message)
        if (failure.status >= 400 && failure.status < 500) setAttempt(null)
      } finally { setBusy(false) }
    }
    if (attempt) await commit()
    else await confirm({ busyLabel: 'Saving', title: `${label}?`, message: input.decision === 'approved' ? 'Apply the exact reviewed change if the record and permissions are still current.' : 'The proposed change will not be applied.', confirmLabel: label }, commit)
  }
  const check = async () => {
    if (busy) return
    setBusy(true); setError('')
    try {
      const result = await services.recoverAdminDecision()
      if (result) accept(result.result)
      else setError('The original decision is not confirmed yet. You can check again or retry the same decision.')
    } catch (failure) { setError(failure.message) }
    finally { setBusy(false) }
  }
  const draft = selected?.body?.body?.draft
  const contentReview = selected?.operation === 'content.save' && draft &&
    ['title', 'key', 'body', 'status'].every(key => typeof draft[key] === 'string') && !Object.keys(contentErrors(draft)).length
  const packageReview = selected?.operation === 'package.save' && draft && typeof draft.name === 'string' &&
    draft.name.trim().length > 0 && draft.name.length <= 80 && Number.isInteger(draft.total) && draft.total >= 1 && draft.total <= 365 && ['active', 'inactive'].includes(draft.status)
  const domainReview = reviewableOperation(selected)
  const reviewable = contentReview || packageReview || domainReview
  return <>
    {error && <FailureFeedback error={error} onRecover={() => setRevision(value => value + 1)} reading={readFailed} />}
    {!selected && !error && <LoadingIndicator label="Loading request…" />}
    {selected && <div className="stack-gap">
      <p>{selected.actorName} · {selected.status}</p>
      {(contentReview || packageReview) && <p>{selected.body.body.id ? `Update record ${selected.body.body.id} · reviewed version ${selected.body.body.expectedVersion}` : 'Create a new record'}</p>}
      {contentReview ? <article className="content-preview"><h3>{draft.title}</h3><p>{draft.key} · {draft.status}</p><p>{draft.body}</p></article>
        : packageReview ? <article><h3>{draft.name}</h3><p>{draft.total} sessions{draft.validityDays !== undefined ? ` · ${draft.validityDays} days` : ''} · {draft.status}</p><p>Existing purchased terms remain unchanged.</p></article>
        : domainReview ? <AdminProposalReview proposal={selected} services={services} />
        : <p>This request cannot be fully reviewed in this version. Approval is unavailable.</p>}
      {selected.status === 'pending' && (attempt ? <div className="section-actions">
        <button data-action-size="recovery" type="button" disabled={busy} onClick={check} aria-label="Check Original Decision" className="secondary-button">Check Decision</button>
        <button data-action-size="message" type="button" disabled={busy} onClick={() => decide(attempt.decision)} aria-label={attempt.decision === 'approved' ? 'Approve' : attempt.decision === 'rejected' ? 'Reject' : 'Cancel Request'} className="secondary-button">{attempt.decision === 'approved' ? 'Approve' : attempt.decision === 'rejected' ? 'Reject' : 'Cancel Request'}</button>
      </div> : <div className="section-actions">
        {user.role === 'owner' && <><button data-action-size="message" type="button" className="primary-button" disabled={busy || !reviewable} onClick={() => decide('approved')}>Approve</button><button data-action-size="message" type="button" className="secondary-button" disabled={busy} onClick={() => decide('rejected')}>Reject</button></>}
        {user.role === 'admin' && selected.actorId === user.id && <button data-action-size="message" type="button" disabled={busy} onClick={() => decide('cancelled')} className="secondary-button">Cancel Request</button>}
      </div>)}
    </div>}
  </>
}
