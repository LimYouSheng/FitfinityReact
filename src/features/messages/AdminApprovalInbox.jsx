import FailureFeedback from '../../components/FailureFeedback.jsx'
import RecordRow from '../../components/RecordRow.jsx'
import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import AdminProposalReview, { reviewableOperation } from './AdminProposalReview.jsx'
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import Panel from '../../components/Panel.jsx'
import PaginationControls from '../../components/PaginationControls.jsx'
import usePagination from '../../hooks/usePagination.js'
import usePageState from '../../hooks/usePageState.js'
import useReadRetention from '../../hooks/useReadRetention.js'
import { approvalKey } from '../../services/apiPortalApprovals.js'
import { useActionConfirmation } from '../../components/ActionConfirmationProvider.jsx'
import { contentErrors } from '../../app/content.js'
import { ADMIN_APPROVAL_FIELDS } from '../../app/adminApprovals.js'

export default function AdminApprovalInbox({ services, user }) {
  const [page, setPage] = usePageState('messages.adminApprovalsPage', () => 1)
  const retained = services.peekRead?.({ key: approvalKey({ page }) })
  const recovery = services.peekRecovery?.({ resource: 'approvals' })
  const [items, setItems] = useState(() => retained?.value.items ?? null)
  const [pageInfo, setPageInfo] = useState(() => retained ? { ...retained.value, requestedPage: page } : null)
  const forceRead = useRef(false)
  useReadRetention([approvalKey({ page })])
  const [selected, setSelected] = useState(null)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const [busy, setBusy] = useState(false)
  const [attempt, setAttempt] = useState(() => recovery?.pending ?? null)
  const confirm = useActionConfirmation()
  const load = useEffectEvent(() => {
    const force = forceRead.current
    forceRead.current = false
    return services.readAdminRequests({ page, force })
  })
  useEffect(() => {
    let current = true
    load().then(value => {
      if (!current) return
      setItems(value.items); setPageInfo({ ...value, requestedPage: page }); setAttempt(value.pending); setError('')
      setSelected(previous => value.pending ? value.selected ?? value.items.find(item => item.id === value.pending.id) ?? null
        : previous && value.items.some(item => item.id === previous.id && item.version === previous.version) ? previous : null)
    }).catch(failure => { if (current) setError(failure.message) })
    return () => { current = false }
  }, [revision, page])
  const visiblePage = pageInfo?.requestedPage === page ? pageInfo : retained ? { ...retained.value, requestedPage: page } : pageInfo
  const visibleItems = pageInfo?.requestedPage === page ? items : retained?.value.items ?? null
  const pagination = usePagination(visibleItems ?? [], user.id, 'messages.adminApprovalsLocalPage', visiblePage?.pageCount ? { ...visiblePage, items: visiblePage.requestedPage === page ? visibleItems ?? [] : [], pending: visiblePage.requestedPage !== page, requestedPage: page, setPage } : null)
  const accept = result => {
    setItems(rows => (rows ?? []).map(row => row.id === result.id ? result : row))
    setSelected(result); setAttempt(null); setError('')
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
  return <Panel>
    <div className="section-heading"><h2>Approval decisions</h2><button data-action-size="message" type="button" className="text-action" disabled={busy || Boolean(attempt)} onClick={() => { forceRead.current = true; setRevision(value => value + 1) }} aria-label="Refresh Requests">Refresh</button></div>
    {error && <FailureFeedback error={error} />}
    {!visibleItems && <div className="info-list"><div className="info-row"><span><LoadingIndicator label="Loading requesting staff, area and status…" /></span><button data-action-size="message" className="text-action" disabled>Review</button></div></div>}
    {visibleItems?.length === 0 && <p className="empty">No Admin requests.</p>}
    {!selected && <>
      <div className="info-list">{pagination.items.map(item => <RecordRow className="info-row" key={item.id} onOpen={() => setSelected(item)}>
        <span>{item.actorName} · {ADMIN_APPROVAL_FIELDS.find(([area]) => area === item.area)?.[1]} · {item.status}</span>
        <button data-action-size="message" type="button" className="text-action" onClick={() => setSelected(item)}>Review</button>
      </RecordRow>)}</div><PaginationControls {...pagination} onPage={pagination.setPage} />
    </>}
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
      <button data-action-size="message" type="button" className="text-action" disabled={busy || Boolean(attempt)} onClick={() => setSelected(null)} aria-label="Back to Requests">Back</button>
    </div>}
  </Panel>
}
