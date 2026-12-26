import BusyLabel from '../../components/BusyLabel.jsx'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import { useContext, useEffect, useEffectEvent, useRef, useState } from 'react'
import { PortalData } from '../../hooks/usePortalData.js'
import { useActionConfirmation } from '../../components/ActionConfirmationProvider.jsx'
import { formatTimestamp } from '../../utils/date.js'

export default function MessageUndo({ message, timeZone, onUndo, statusOnly = false }) {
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
  const pending = !statusOnly && !done && !submitted && portal?.services?.peekRecovery?.({ resource: 'messageUndo', id: message.id })?.pendingId === message.id
  const undone = done || undo.status === 'undone'
  const expired = undo.status === 'expired' || !Number.isFinite(expiresAt) || now >= expiresAt
  const withdrawal = undone ? 'This change has already been undone.'
    : expired ? 'Undo expired after 24 hours.'
    : undo.status === 'blocked' ? 'This Undo is no longer available.'
    : 'Review the new deadline before confirming Undo.'
  const confirm = useActionConfirmation(JSON.stringify([
    message.id, undo.id, undo.status, undo.expiresAt, expired, Boolean(onUndo), pending,
  ]), false, {
    revision: JSON.stringify([undo.status, undo.expiresAt, expired]),
    message: onUndo && withdrawal,
  })
  // A refreshed, settled message has no Undo action. Only its own unresolved
  // private receipt may still need a read. receiptOnly forbids a write.
  const reconcile = useEffectEvent(async () => {
    if (!onUndo || locked.current) return
    locked.current = true
    try {
      await onUndo(message.id, { receiptOnly: true })
      if (mounted.current) setDone(true)
    } catch (failure) {
      if (mounted.current) setError(failure.message || 'We couldn’t confirm the Undo.')
    } finally { locked.current = false }
  })
  useEffect(() => {
    if (pending && (undone || expired || undo.status === 'blocked')) void reconcile()
  }, [pending, undone, expired, undo.status, message.id])
  const perform = async event => {
    event.stopPropagation()
    if (locked.current || submitted || undone || expired || undo.status === 'blocked') return
    locked.current = true; setError('')
    try {
      await confirm({ busyLabel: 'Undoing', title: 'Undo session change?', confirmLabel: 'Undo Change',
        message: `Undo “${message.title}”${undo.count > 1 ? ` for all ${undo.count} affected sessions` : ''}? The original history will remain.${undo.notice ? ` ${undo.notice}` : ''}` }, async () => {
        if (!mounted.current) return
        if (Date.now() >= expiresAt) { setNow(Date.now()); throw new Error('Undo expired after 24 hours.') }
        setBusy(true)
        await onUndo(message.id, ...(pending ? [{ retryOnly: true }] : []))
        if (mounted.current) setDone(true)
      })
    } catch (failure) {
      if (mounted.current) {
        if (failure.code === 'APPROVAL_PENDING') setSubmitted(true)
        else setError(failure.message || 'We couldn’t undo this change.')
      }
    }
    finally { locked.current = false; if (mounted.current) setBusy(false) }
  }
  if (statusOnly) return undone ? <span role="status" className="status-badge neutral">Undone</span> : expired ? <span role="status" className="status-badge neutral">Undo expired</span> : null
  return <div className="message-undo-action">
    {undone ? <strong role="status">Undone</strong> : submitted ? <span role="status">Undo submitted for Owner approval. The original change remains.</span> : expired ? <span>Undo expired</span> : <>
      <span>Until {formatTimestamp(undo.expiresAt, timeZone)}</span>
      <button data-action-size="message" type="button" className="primary-button small" aria-label={`Undo ${message.title}`} disabled={busy || undo.status === 'blocked' || !onUndo} onClick={perform}>{busy ? <BusyLabel>Undo</BusyLabel> : 'Undo'}</button>
      {undo.reason && <span>{undo.reason}</span>}
    </>}
    {error && <FailureFeedback error={error} />}
  </div>
}
