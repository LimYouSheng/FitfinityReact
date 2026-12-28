import { quantity } from '../../utils/count.js'
import BusyLabel from '../../components/BusyLabel.jsx'
import { useNotifications } from '../../components/NotificationProvider.jsx'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import AdminProposalReview, { reviewableOperation } from './AdminProposalReview.jsx'
import { useCallback, useEffect, useEffectEvent, useState } from 'react'
import useReadRetention from '../../hooks/useReadRetention.js'
import { approvalKey } from '../../services/apiPortalApprovals.js'
import { useActionConfirmation } from '../../components/ActionConfirmationProvider.jsx'
import { contentErrors } from '../../app/content.js'

export default function AdminApprovalInbox({ services, user, subject }) {
  const { notify } = useNotifications()
  const key = approvalKey({ subject })
  const expiredOn = useReadRetention([key])
  const [selected, setSelected] = useState(() => services.peekRead?.({ key })?.value.items.find(item => item.id === subject))
  const [readFailed, setReadFailed] = useState(false)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const [busy, setBusy] = useState(false)
  const [attempt, setAttempt] = useState(null)
  const confirm = useActionConfirmation(JSON.stringify([
    user.id, user.role, subject, selected?.version, selected?.status, attempt?.decision,
  ]), false, {
    revision: JSON.stringify([selected?.version, selected?.status]),
    message: selected && 'The request changed before you confirmed your decision.',
  })
  const display = useCallback(value => {
    const row = value.items.find(item => item.id === subject)
    if (!row) throw new Error('This request is unavailable.')
    setReadFailed(false)
    setSelected(row)
    setAttempt(value.pending?.id === subject && value.pending.expectedVersion === row.version && row.status === 'pending' ? value.pending : null)
    setError('')
  }, [subject])
  const unavailable = failure => {
    setSelected(null)
    setReadFailed(true)
    setError(failure.message)
  }
  const load = useEffectEvent(() => services.readAdminRequests({ subject, force: revision > 0 }))
  useEffect(() => {
    let current = true
    load().then(value => { if (current) display(value) })
      .catch(failure => { if (current) unavailable(failure) })
    return () => { current = false }
  }, [revision, display, expiredOn])
  const accept = result => {
    if (result.id !== subject) throw new Error('This decision refers to a different request.')
    setSelected(result); setAttempt(null); setError('')
    if (['approved', 'rejected', 'cancelled'].includes(result.status)) {
      notify({ tone: result.status === 'rejected' ? 'warning' : 'success', message: 'Request ' + result.status + '.' })
    }
  }
  const decide = async decision => {
    if (busy || !selected || (attempt && attempt.decision !== decision)) return
    const input = attempt ? { ...attempt, retryOnly: true } : { id: selected.id, expectedVersion: selected.version, decision }
    const label = { approved: 'Approve', rejected: 'Reject', cancelled: 'Cancel Request' }[input.decision]
    const commit = async () => {
      setBusy(true); setError(''); setAttempt(input)
      try { accept(await services.decideAdminRequest(input)) }
      catch (failure) {
        if (failure.commandPending === false || (!failure.commandPending && failure.status >= 400 && failure.status < 500)) {
          setAttempt(null)
          if (['state_conflict', 'SAVE_SETTLED'].includes(failure.code)) {
            try { display(await services.readAdminRequests({ subject, force: true })) }
            catch (readError) { unavailable(readError); return }
          }
        }
        setError(failure.message)
      } finally { setBusy(false) }
    }
    if (attempt) await commit()
    else await confirm({ busyLabel: 'Saving', title: `${label}?`, message: input.decision === 'approved' ? 'Apply the exact reviewed change if the record and permissions are still current.' : 'The proposed change will not be applied.', confirmLabel: label }, commit)
  }
  const decisionButton = (decision, label, disabled = false) => (
    <button data-action-size="message" type="button" className={decision === 'approved' ? 'primary-button' : 'secondary-button'}
      disabled={disabled || busy || Boolean(attempt && attempt.decision !== decision)} onClick={() => decide(decision)}>
      {busy && attempt?.decision === decision ? <BusyLabel>{label}</BusyLabel> : label}
    </button>
  )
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
        : packageReview ? <article><h3>{draft.name}</h3><p>{quantity(draft.total, 'session')}{draft.validityDays !== undefined ? ` · ${quantity(draft.validityDays, 'day')}` : ''} · {draft.status}</p><p>Existing purchased terms remain unchanged.</p></article>
        : domainReview ? <AdminProposalReview proposal={selected} services={services} />
        : <p>This request cannot be fully reviewed in this version. Approval is unavailable.</p>}
      {selected.status === 'pending' && <div className="section-actions">
        {user.role === 'owner' && <>
          {decisionButton('approved', 'Approve', !reviewable)}
          {decisionButton('rejected', 'Reject')}
        </>}
        {user.role === 'admin' && selected.actorId === user.id && decisionButton('cancelled', 'Cancel Request')}
      </div>}
    </div>}
  </>
}
