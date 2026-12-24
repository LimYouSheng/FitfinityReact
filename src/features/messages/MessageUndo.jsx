import BusyLabel from '../../components/BusyLabel.jsx'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import { useContext, useEffect, useRef, useState } from 'react'
import { PortalData } from '../../hooks/usePortalData.js'
import { useActionConfirmation } from '../../components/ActionConfirmationProvider.jsx'
import { formatTimestamp } from '../../utils/date.js'

export default function MessageUndo({ message, timeZone, onUndo, statusOnly = false }) {
  const confirm = useActionConfirmation()
  const [now, setNow] = useState(Date.now)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const [error, setError] = useState('')
  const locked = useRef(false), mounted = useRef(false)
  const undo = message.undo
  const expiresAt = Date.parse(undo.expiresAt)
  useEffect(() => {
    mounted.current = true
    const update = () => setNow(Date.now())
    const timer = setTimeout(update, Math.max(0, Math.min(2147483647, expiresAt - Date.now())))
    window.addEventListener('focus', update)
    return () => { mounted.current = false; clearTimeout(timer); window.removeEventListener('focus', update) }
  }, [expiresAt])
  const portal = useContext(PortalData)
  const check = !statusOnly && !done && !submitted && portal?.services?.peekRecovery?.({ resource: 'messageUndo' })?.pendingId === message.id
  const undone = done || undo.status === 'undone'
  const expired = undo.status === 'expired' || !Number.isFinite(expiresAt) || now >= expiresAt
  const perform = async event => {
    event.stopPropagation()
    if (locked.current || submitted || (!check && (undone || expired))) return
    locked.current = true; setBusy(check); setError('')
    try {
      if (check) {
        await onUndo(message.id, true)
        if (mounted.current) setDone(true)
        return
      }
      await confirm({ busyLabel: 'Undoing', title: 'Undo session change?', confirmLabel: 'Undo Change',
        message: `Undo “${message.title}”${undo.count > 1 ? ` for all ${undo.count} affected sessions` : ''}? The original history will remain.${undo.notice ? ` ${undo.notice}` : ''}` }, async () => {
        if (!mounted.current) return
        if (Date.now() >= expiresAt) { setNow(Date.now()); throw new Error('Undo expired. The 24-hour window has ended.') }
        setBusy(true)
        await onUndo(message.id)
        if (mounted.current) setDone(true)
      })
    } catch (failure) {
      if (mounted.current) {
        if (failure.code === 'APPROVAL_PENDING') setSubmitted(true)
        else setError(failure.message || 'Could not undo the change. Try again.')
      }
    }
    finally { locked.current = false; if (mounted.current) setBusy(false) }
  }
  if (statusOnly) return undone ? <span role="status" className="status-badge neutral">Undone</span> : expired ? <span role="status" className="status-badge neutral">Undo expired</span> : null
  return <div className="message-undo-action">
    {check ? <button data-action-size="message" type="button" className="primary-button small" disabled={busy || !onUndo} onClick={perform}>{busy ? <BusyLabel>Checking</BusyLabel> : 'Check Undo'}</button>
      : undone ? <strong role="status">Undone</strong> : submitted ? <span role="status">Undo submitted for Owner approval. The original change remains.</span> : expired ? <span>Undo expired</span> : <>
      <span>Until {formatTimestamp(undo.expiresAt, timeZone)}</span>
      <button data-action-size="message" type="button" className="primary-button small" aria-label={`Undo ${message.title}`} disabled={busy || undo.status === 'blocked' || !onUndo} onClick={perform}>{busy ? <BusyLabel>Please wait</BusyLabel> : 'Undo'}</button>
      {undo.reason && <span>{undo.reason}</span>}
    </>}
    {error && <FailureFeedback error={error} />}
  </div>
}
