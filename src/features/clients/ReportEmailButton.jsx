import { useContext, useRef, useState } from 'react'
import { PortalData } from '../../hooks/usePortalData.js'
import { useNotifications } from '../../components/NotificationProvider.jsx'
import BusyLabel from '../../components/BusyLabel.jsx'
import ConfirmDialog from '../../components/ConfirmDialog.jsx'
import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import useOpeningReview from '../../hooks/useOpeningReview.js'
import useReviewLifetime from '../../hooks/useReviewLifetime.js'

export default function ReportEmailButton({ clientId, purchaseId, disabled }) {
  const portal = useContext(PortalData)
  const services = portal?.services
  return services?.sendReportEmail ? <ReportEmailAction key={`${portal.snapshot?.sessionGeneration}:${clientId}:${purchaseId}`} services={services} clientId={clientId} purchaseId={purchaseId} disabled={disabled} /> : null
}

/** Reading recipients never requests approval, records a share or queues mail. */
function ReportEmailAction({ services, clientId, purchaseId, disabled }) {
  const { notify } = useNotifications()
  const opening = useOpeningReview(disabled, services)
  const begin = useReviewLifetime(disabled, services)
  const [draft, setDraft] = useState(null)
  const [busy, setBusy] = useState(false)
  const [recovery, setRecovery] = useState(null)
  const lock = useRef(false)
  const selection = { kind: 'progress', targetId: clientId, purchaseId, includeSummary: true, videoIds: [] }
  const report = error => {
    const waiting = error.code === 'APPROVAL_PENDING'
    notify({ tone: waiting ? 'info' : 'error', message: waiting
      ? 'Waiting for Owner approval. Check again after the report is approved.' : error.message })
  }
  const open = async () => {
    if (recovery) return submit()
    const current = begin()
    try {
      const reviewed = await opening.read(() => services.reviewReportEmail(selection))
      if (current() && reviewed) setDraft({ reviewed, current })
    } catch (error) {
      if (!current()) return
      if (error.code === 'REPORT_APPROVAL_REQUIRED') setDraft({ approval: true, current })
      else {
        if (error.code === 'SAVE_UNCERTAIN') setRecovery('email')
        report(error)
      }
    }
  }
  const submit = async () => {
    if (lock.current || disabled || (!recovery && !draft?.current())) return
    const current = begin()
    const approval = draft?.approval || recovery === 'approval'
    lock.current = true; setBusy(true)
    try {
      if (approval) {
        await (recovery ? services.retryReportSharing(selection) : services.prepareReportSharing(selection))
      } else if (recovery) {
        await (recovery === 'retry' ? services.retryReportEmail(selection) : services.recoverReportEmail(selection))
      } else await services.sendReportEmail({ ...selection, expected: draft.reviewed.expected })
      if (current()) {
        setRecovery(null)
        notify({ message: approval ? 'Approval checked. Open Email Report to review the recipients.' : 'Progress report email queued. Delivery is not yet confirmed.' })
      }
    } catch (error) {
      if (current()) {
        if (error.code === 'SAVE_UNCERTAIN' || !(error.status >= 400 && error.status < 500)) {
          setRecovery(approval ? 'approval' : recovery ? 'retry' : 'email')
        }
        report(error)
      }
    } finally {
      lock.current = false; setBusy(false); setDraft(null)
    }
  }
  const label = 'Email Report'
  return <>
    <button data-action-size="report" type="button" className="secondary-button strength-progress-share" aria-label={label} title={label} disabled={opening.pending || busy || disabled || Boolean(draft)} onClick={open}>
      {opening.pending || busy ? <BusyLabel>Preparing</BusyLabel> : <><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 5h18v14H3zM3 5l9 7 9-7" /></svg>
      <span>{recovery ? 'Check Request' : label}</span></>}
    </button>
    <ConfirmDialog open={opening.pending || Boolean(draft)} title={draft?.approval ? 'Request Owner approval?' : 'Email progress report?'}
      confirmLabel={draft?.approval ? 'Send Request' : 'Send Email'} busyLabel={busy && (draft?.approval ? 'Submitting' : 'Sending')}
      confirmDisabled={!draft || disabled} onCancel={() => { opening.cancel(); setDraft(null) }} onConfirm={submit}>
      {draft?.approval ? <p>Owner approval is required before reviewing recipients. This request will not send an email.</p>
        : <p>Send a plain-text progress report to {draft ? draft.reviewed.recipients.map(p => `${p.name} (${p.email})`).join(', ') : <LoadingIndicator label="Loading recipients…" />}? No private trainer comments or video files are included.</p>}
    </ConfirmDialog>
  </>
}
