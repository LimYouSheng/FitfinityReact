import BusyLabel from '../../components/BusyLabel.jsx'
import { useEffect, useRef, useState } from 'react'
import { payReady } from '../../app/remuneration.js'
import { useActionConfirmation } from '../../components/ActionConfirmationProvider.jsx'
import { useNotifications } from '../../components/NotificationProvider.jsx'
import FailureFeedback from '../../components/FailureFeedback.jsx'

function BatchReview({ rows, money }) {
  return <div className="review-pay">
    <div><span>Trainer</span><span>Sessions</span><span>Amount</span></div>
    {rows.map(row => <div key={row.trainerId}><span>{row.trainerName}</span><span>{row.sessions}</span><span>{money(row.amountCents)}</span></div>)}
    <div><strong>Total</strong><strong>{rows.reduce((sum, row) => sum + row.sessions, 0)}</strong><strong>{money(rows.reduce((sum, row) => sum + row.amountCents, 0))}</strong></div>
    <p>Each trainer will be notified. Payment is handled separately.</p>
  </div>
}

/** Hydrate only the reviewed cycle, and only when the Owner asks to approve it. */
async function review(cycle, rows, readDetail, signal) {
  const reviews = {}
  for (const row of rows) {
    if (signal.aborted) return null
    const detail = readDetail ? await readDetail({ cycle, trainerId: row.trainerId, fresh: true }) : row
    if (!detail.revision || !payReady(detail) || detail.status === 'Approved' || ['trainerId', 'trainerName', 'sessions', 'totalSessions', 'minutes', 'amountCents'].some(key => row[key] !== detail[key])) {
      return null
    }
    reviews[row.trainerId] = { revision: detail.revision }
  }
  return { cycle, reviews }
}

export default function ApproveAll({ onStale, view, label, money, hidden, onApproveAll, readDetail, recovery }) {
  const { notify } = useNotifications()
  const lock = useRef(false)
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(null)
  const [failure, setFailure] = useState(null)
  const [attempt, setPending] = useState()
  const pending = attempt === undefined ? recovery : attempt
  const rows = view.trainers.filter(row => row.status !== 'Approved')
  const eligible = rows.length > 0 && view.trainers.every(payReady)
  const reviewing = useRef(null)
  const revision = JSON.stringify([eligible, rows.map(row => [
    row.trainerId, row.trainerName, row.status, row.sessions, row.totalSessions, row.minutes, row.amountCents, row.revision,
  ])])
  const identity = JSON.stringify([hidden, view.key, label, revision])
  const confirm = useActionConfirmation(identity, false, {
    revision, message: 'Review the updated pay details before approving.',
  })
  // Let the confirmation retire a changed review before aborting any
  // outstanding preparation. An approval already sent owns its receipt.
  useEffect(() => () => reviewing.current?.abort(), [identity])
  const commit = async intent => {
    try {
      setBusy(true)
      await onApproveAll(pending ? { ...intent, retryOnly: true } : intent)
      setPending(null)
      setSaved(intent.reviews)
    } catch (error) {
      setPending(readDetail && (error.commandPending ?? (!error.status || error.status >= 500)) ? intent : null)
      throw error
    }
  }
  async function approve() {
    if (lock.current) return
    if (hidden && !pending) {
      notify({ tone: 'info', message: 'Show amounts to review the total before approving.' })
      return
    }
    lock.current = true
    setFailure(null)
    const controller = new AbortController()
    try {
      if (pending) return await commit(pending)
      reviewing.current = controller
      let intent
      await confirm({
        title: 'Approve all remuneration?', message: `Approve the following payments for ${label}?`, confirmLabel: 'Approve All', busyLabel: 'Approving',
        detail: <BatchReview rows={rows} money={money} />,
        signal: controller.signal,
        prepare: async () => {
          intent = await review(view.key, rows, readDetail, controller.signal)
          if (controller.signal.aborted) return false
          if (!intent) {
            notify({ tone: 'info', message: 'Review the updated pay details before approving.' })
            await onStale?.()
          }
          return Boolean(intent)
        },
      }, () => {
        reviewing.current = null
        return commit(intent)
      })
    } catch (error) { setFailure(error) }
    finally {
      if (reviewing.current === controller) controller.abort()
      reviewing.current = null
      lock.current = false
      setBusy(false)
    }
  }
  if (!pending && rows.every(row => saved?.[row.trainerId])) return null
  return <>
    {failure && <FailureFeedback error={failure} />}
    <div className="remuneration-actions"><button className="primary-button" data-action-size="remuneration" type="button" disabled={busy || (!pending && !eligible)} onClick={approve}>
      {busy ? <BusyLabel>Approve All</BusyLabel> : 'Approve All'}
    </button></div>
  </>
}
