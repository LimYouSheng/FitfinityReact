import BusyLabel from '../../components/BusyLabel.jsx'
import { useRef, useState } from 'react'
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
async function review(cycle, rows, readDetail) {
  const reviews = {}
  for (const row of rows) {
    const detail = row.revision ? row : await readDetail({ cycle, trainerId: row.trainerId })
    if (!payReady(detail) || detail.status === 'Approved' || ['trainerId', 'trainerName', 'sessions', 'minutes', 'amountCents'].some(key => row[key] !== detail[key])) {
      return null
    }
    reviews[row.trainerId] = { revision: detail.revision }
  }
  return { cycle, reviews }
}

export default function ApproveAll({ onStale, view, label, money, hidden, onApproveAll, readDetail }) {
  const confirm = useActionConfirmation()
  const { notify } = useNotifications()
  const lock = useRef(false)
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)
  const [failure, setFailure] = useState(null)
  const [pending, setPending] = useState(null)
  const rows = view.trainers.filter(row => row.status !== 'Approved')
  const eligible = rows.length > 0 && view.trainers.every(payReady)
  const commit = async intent => {
    try {
      setBusy(true)
      await onApproveAll(intent)
      setPending(null)
      setSaved(true)
    } catch (error) {
      setPending(readDetail && (!error.status || error.status >= 500) ? intent : null)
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
    setBusy(true)
    setFailure(null)
    try {
      if (pending) return await commit(pending)
      const intent = await review(view.key, rows, readDetail)
      if (!intent) {
        await onStale?.()
        notify({ tone: 'info', message: 'Pay details changed. Check the new totals before approving.' })
        return
      }
      setBusy(false)
      await confirm({
        title: 'Approve all remuneration?', message: `Approve the following payments for ${label}?`, confirmLabel: 'Approve All', busyLabel: 'Approving',
        detail: <BatchReview rows={rows} money={money} />,
      }, () => commit(intent))
    } catch (error) { setFailure(error) }
    finally { lock.current = false; setBusy(false) }
  }
  if (saved || (!rows.length && !pending)) return null
  return <>
    {failure && <FailureFeedback error={failure} />}
    <div className="remuneration-actions"><button className="primary-button" data-action-size="remuneration" type="button" disabled={busy || (!pending && !eligible)} onClick={approve}>
      {busy ? <BusyLabel>{pending ? 'Check approval' : 'Approve All'}</BusyLabel> : pending ? 'Check approval' : 'Approve All'}
    </button></div>
  </>
}
