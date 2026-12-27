import { exerciseDetails } from './sessionSummary.js'
import { changedSessionNotice } from './reviewSession.js'
import { rejectedReview } from '../../app/rejectedReview.js'
import useOpeningReview from '../../hooks/useOpeningReview.js'
import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import { useLayoutEffect, useRef, useState } from 'react'
import ConfirmDialog from '../../components/ConfirmDialog.jsx'

/** Reopening reads the original intent from the service if the copy is still pending. */
export default function PreviousPlanDialog({ reviewChanged, available, onPreview, onCopy, onBegin, onEnd, onCopied }) {
  const opening = useOpeningReview()
  const [preview, setPreview] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const locked = useRef(false)
  useLayoutEffect(() => {
    if (!reviewChanged || !preview?.source || busy || preview.uncertain) return
    setPreview(null)
    setError(changedSessionNotice)
    onEnd?.()
  }, [reviewChanged, preview, busy, onEnd])
  const open = async () => {
    if (locked.current) return
    locked.current = true; setBusy(true); setError(''); onBegin?.()
    try { const value = await opening.read(() => onPreview()); if (value) setPreview(value); else onEnd?.() }
    catch (failure) { setError(failure.message); onEnd?.() }
    finally { locked.current = false; setBusy(false) }
  }
  const close = () => {
    if (opening.pending) return opening.cancel()
    if (locked.current) return
    setPreview(null); setError(''); onEnd?.()
  }
  const copy = async () => {
    if (locked.current) return
    locked.current = true; setBusy(true); setError('')
    try { await onCopy(preview); onCopied?.(); setPreview(null); onEnd?.() }
    catch (failure) {
      setError(failure.message)
      if (rejectedReview(failure)) {
        setPreview(null)
        onEnd?.()
        return
      }
      if (failure.commandPending) setPreview(current => ({ ...current, uncertain: true }))
      const rejected = !failure.commandPending && failure.status >= 400 && failure.status < 500
      if (rejected) setPreview(current => ({ ...current, rejected: true }))
    } finally { locked.current = false; setBusy(false) }
  }
  return <>
    {available && <button data-action-size="plan" type="button" className="text-action" disabled={busy} aria-label="Previous Plan" onClick={open}>Previous</button>}
    {!preview && error && <FailureFeedback error={error} />}
    <ConfirmDialog open={opening.pending || Boolean(preview)} title="Previous exercise plan" onCancel={close} onConfirm={copy}
      hideConfirm={!opening.pending && !preview?.source} confirmDisabled={busy || preview?.rejected}
      busyLabel={busy && !opening.pending && 'Saving'} confirmLabel="Replace Plan">
      {opening.pending ? <><p>From <LoadingIndicator label="Loading previous session…" /></p>
        <LoadingIndicator label="Loading previous exercises…" /></> : preview?.source ? <>
        {preview.source.date && <p>From {preview.source.date}</p>}
        <p>Confirm to replace this session’s exercise plan. Videos remain with their original session.</p>
        <ol>{preview.source.items.map(item => <li key={item.id}><strong>{item.name}</strong>
          <p>{exerciseDetails(item).join(' · ')}</p>
          {(item.customDetails ?? []).map(detail => <p key={detail.id}>{detail.value}</p>)}
        </li>)}</ol>
      </> : <p>No previous exercise plan is available.</p>}
      {error && <FailureFeedback error={error} />}
    </ConfirmDialog>
  </>
}
