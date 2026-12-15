import { useState } from 'react'
import { currentSessionSignoffs } from '../../app/sessionSignoffs.js'
import ConfirmDialog from '../../components/ConfirmDialog.jsx'
import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import Panel from '../../components/Panel.jsx'
import { SignaturePreview } from '../../components/SignaturePad.jsx'
import StatusBadge from '../../components/StatusBadge.jsx'
import { formatTimestamp } from '../../utils/date.js'

function signingHint(session, error) {
  if (!session.date || !session.from || session.scheduleState === 'open') return error
  const date = new Date(session.date + 'T' + session.from)
  if (!Number.isFinite(date.getTime())) return error
  const day = date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
  const time = date.toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true })
  return 'Signing opens ' + day + ' at ' + time.replace(/^0/, '')
}

function timestamp(entry, zone) {
  return formatTimestamp(entry.recordedAt, zone).replace(', 0', ', ').replace(/GMT\+8$/, 'SGT')
}

// Completion changes the content version. Show the evidence at completion even after
// a notes edit, and keep the original trainer time when a no-show is corrected.
function evidence(session) {
  const history = session.signoffHistory ?? []
  const ack = session.acknowledgement
  if (!ack) {
    const current = history.some(row => row.content) ? currentSessionSignoffs(session) : history
    return { client: current.findLast(row => row.kind === 'client') }
  }
  const lastReversal = session.acknowledgementReversals?.at(-1)?.at
  const noShow = ack.method === 'late_no_show' ? ack : session.acknowledgementHistory?.findLast(row =>
    row.method === 'late_no_show' && (!lastReversal || Date.parse(row.recordedAt) > Date.parse(lastReversal)))
  const trainer = history.findLast(row => row.kind === 'trainer' && Date.parse(row.recordedAt) <= Date.parse((noShow ?? ack).recordedAt))
  const client = ack.method === 'signature' && (history.findLast(row => row.kind === 'client' &&
    Date.parse(row.recordedAt) <= Date.parse(ack.recordedAt) && row.signerName === ack.signerName &&
    JSON.stringify(row.signature) === JSON.stringify(ack.signature)) ?? ack)
  return { trainer, client, noShow }
}

export default function SessionAcknowledgement({ session, client, trainer, timeZone, loading, canSign, assignedTrainer, signingError, busy, beginSigning }) {
  const [view, setView] = useState(null)
  const saved = evidence(session)
  const correction = session.acknowledgement?.method === 'late_no_show'
  const [day, time] = view ? timestamp(view.entry, timeZone).split(', ') : []
  return <>
    <Panel className="top-gap session-acknowledgement-panel signoff-ack">
      <div className="section-head"><h2>Acknowledgement</h2></div>
      {['client', 'trainer'].map(kind => {
        const entry = saved[kind]
        const isClient = kind === 'client'
        const role = isClient ? 'Client' : 'Trainer'
        const person = isClient ? client : trainer
        const correct = isClient && correction && saved.trainer?.signature
        const locked = !isClient && !assignedTrainer
        return <div className="signoff-row" key={kind}>
          <div className="signoff-person"><span>{role}</span>
            <strong>{loading ? <LoadingIndicator label={'Loading ' + kind + ' signature…'} /> : entry?.signerName || person?.name || '—'}</strong>
          </div>
          {entry?.signature ? <>
            <time dateTime={entry.recordedAt}>{timestamp(entry, timeZone).split(', ')[1]?.replace(/ [^ ]+$/, '')}</time>
            <button type="button" className="secondary-button signoff-eye" aria-label={'View ' + role + ' Signature'} onClick={() => setView({ entry, role, kind })}>
              <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M2 12Q12 -3 22 12Q12 27 2 12Z"/><circle cx="12" cy="12" r="3.1"/></svg>
              <span className="exercise-video-saved-badge" aria-hidden="true">✓</span>
            </button>
          </> : (loading || (canSign && (!session.acknowledgement || correct))) &&
            <button type="button" className="secondary-button" aria-label={correct ? 'Correct' : role + ' Sign'}
              title={locked ? 'Only the assigned trainer can sign' : signingError || undefined}
              disabled={Boolean(loading || busy || signingError || locked)} onClick={() => beginSigning(kind)}>{correct ? 'Correct' : 'Sign'}</button>}
        </div>
      })}
      {canSign && correction && !saved.trainer?.signature && <div className="signoff-hint">Original trainer signature unavailable.</div>}
      {canSign && signingError && <div className="signoff-hint">
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" width="16" height="16" stroke="currentColor" strokeWidth="2"><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 018 0v3M12 14v3"/></svg>
        {signingHint(session, signingError)}
      </div>}
      {session.acknowledgementReversals?.map(({ operationId, acknowledgement, at }) =>
        <div className="signoff-row" key={operationId}>Reversed · {formatTimestamp(at, timeZone)}
          {acknowledgement?.signature && <button type="button" className="text-action" aria-label="View recorded signature"
            onClick={() => setView({ entry: acknowledgement, kind: 'client', role: 'Client' })}>View Signature</button>}
        </div>)}
    </Panel>
    <ConfirmDialog open={Boolean(view)} className="signoff-view" title="View Signature" hideConfirm cancelLabel="" onCancel={() => setView(null)}>
      {view && <>
        <div className="signoff-identity">
          <div className="signoff-person"><span>{view.role}</span><strong>{view.entry.signerName}</strong></div>
          <time dateTime={view.entry.recordedAt}>{day}<br/>{time}</time>
        </div>
        <SignaturePreview strokes={view.entry.signature} label={'Saved ' + view.kind + ' signature'} />
        {view.kind === 'trainer' && saved.noShow && (correction
          ? <div className="signoff-reason">Reason <StatusBadge tone="amber">No-show</StatusBadge></div>
          : <div className="signoff-facts"><span>Original reason</span><StatusBadge tone="amber">No-show</StatusBadge>
            <span>Corrected</span><time dateTime={session.acknowledgement.recordedAt}>{timestamp(session.acknowledgement, timeZone)}</time></div>)}
        {view.kind === 'trainer' && (saved.noShow ?? session.acknowledgement)?.note && <p>{(saved.noShow ?? session.acknowledgement).note}</p>}
      </>}
    </ConfirmDialog>
  </>
}
