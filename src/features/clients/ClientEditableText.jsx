import { useCheckedClient, useClientConfirmation } from './useClientDecision.js'
import ConflictReview from '../../components/ConflictReview.jsx'
import BusyLabel from '../../components/BusyLabel.jsx'
import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import useReviewLifetime from '../../hooks/useReviewLifetime.js'
import { validClientNote } from '../../app/clientOnboarding.js'
import { useContext, useEffect, useId, useRef, useState } from 'react'
import { PortalData } from '../../hooks/usePortalData.js'
import Panel from '../../components/Panel.jsx'

export default function ClientEditableText({ onDirtyChange, title, conflict, field, value, editable, loading = false, saveDisabled = false, multiline = false, editing, editDisabled, onBeginEdit, onEndEdit, onSave, version, onSaved, recoveryKey, pendingNote }) {
  const recovery = useContext(PortalData)?.draftRecovery
  const [uncertain, setUncertain] = useState(false)
  const checked = useCheckedClient()
  const confirmAction = useClientConfirmation(recoveryKey, uncertain ? null : checked?.version, editing, loading || saveDisabled, conflict?.onRetired)
  const beginReview = useReviewLifetime(!editing, recoveryKey)
  const [initial, setInitial] = useState(value)
  const [draft, setDraft] = useState(value)
  const changed = uncertain || draft !== initial
  useEffect(() => {
    if (!editing) return
    onDirtyChange?.(changed)
    return () => onDirtyChange?.(false)
  }, [editing, changed, onDirtyChange])

  const errorId = useId()
  const invalid = editing && !validClientNote(draft)
  const reviewed = useRef(null)
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)
  useEffect(() => {
    if (!saved || editing) return
    setSaved(false)
    onSaved?.()
  }, [saved, editing, onSaved])

  useEffect(() => { if (!editable) recovery?.remove(recoveryKey) }, [editable, recovery, recoveryKey])
  const changeDraft = event => {
    setDraft(event.target.value)
    if (recoveryKey) recovery?.set(recoveryKey, { draft: event.target.value, initial, reviewed: reviewed.current })
  }
  const begin = () => {
    conflict?.reset()
    const retained = recoveryKey && recovery?.get(recoveryKey)
    const pending = pendingNote?.()
    reviewed.current = pending ? { expectedVersion: pending.expectedVersion } : retained?.reviewed ?? { expectedVersion: version }
    setUncertain(Boolean(pending))
    setInitial(retained?.initial ?? value)
    setDraft(pending?.draft ?? retained?.draft ?? value)
    onBeginEdit()
  }
  const save = async () => {
    if (!changed || invalid || busy || loading || saveDisabled || !editable || conflict?.needsRead()) return
    const isCurrent = beginReview()
    const versionToCheck = conflict?.latest?.version ?? reviewed.current.expectedVersion
    const needsComparison = !uncertain && conflict?.canCompare && checked?.version > versionToCheck
    const latest = needsComparison ? await conflict.refresh(versionToCheck) : conflict?.latest
    if (!isCurrent() || (needsComparison && !(latest?.version >= checked.version))) return
    const proposal = latest ? { expectedVersion: latest.version } : reviewed.current
    await confirmAction({
      comparisonRevision: latest?.version,
      title: `Save ${title.toLowerCase()}?`,
      message: `This will replace the client’s current ${title.toLowerCase()}.`,
      confirmLabel: 'Save Changes',
      detail: latest && <ConflictReview fields={[[title, latest[field], draft]]} />,
    }, async () => {
      if (!isCurrent()) return
      try {
        setBusy(true)
        await onSave(draft, uncertain ? { ...proposal, retryOnly: true } : proposal)
        recovery?.remove(recoveryKey)
        onEndEdit()
        setSaved(true)
      } catch (error) {
        // A receipt lookup can fail with a client error while the write remains unresolved.
        setUncertain(error.commandPending === true)
        if (isCurrent()) await conflict?.rejected(error, proposal.expectedVersion)
      }
      finally { setBusy(false) }
    })
  }

  return (
    <Panel className={editing ? 'detail-surface editing-section' : 'detail-surface'}>
      <div className="section-head">
        <h2>{title}</h2>

        {(editable || editing) && (!editing ? (
          <button data-action-size="edit" type="button" className="text-action" disabled={editDisabled || loading} onClick={begin}>
            Edit
          </button>
        ) : (
          <div className="inline-actions">
            <button data-action-size="form"
              type="button"
              className="text-action muted-action"
              disabled={busy}
              onClick={() => {
                recovery?.remove(recoveryKey)
                setDraft(value)
                onEndEdit()
              }}
            >
              Cancel
            </button>
            {editable && <button data-action-size="form" type="button" className="text-action" disabled={!changed || invalid || busy || loading || saveDisabled} onClick={save} aria-busy={busy}>{busy ? <BusyLabel>Save</BusyLabel> : 'Save'}</button>}
          </div>
        ))}
      </div>

      {!editing && editable && recoveryKey && recovery?.get(recoveryKey) && <p role="status">Your unsaved draft is available. Choose Edit to resume it.</p>}
      {editing
        ? (
          multiline
            ? <textarea autoComplete="off" aria-label={title} aria-invalid={invalid} aria-describedby={invalid ? errorId : undefined} disabled={!editable || busy || uncertain} value={draft} onChange={changeDraft} />
            : <input autoComplete="off" aria-label={title} aria-invalid={invalid} aria-describedby={invalid ? errorId : undefined} disabled={!editable || busy || uncertain} value={draft} onChange={changeDraft} />
        )
        : <div className="notice">{loading ? <LoadingIndicator label={`Loading ${title.toLowerCase()}…`} /> : value}</div>}
      {invalid && <p id={errorId} role="alert" className="onboarding-error">Enter up to 10,000 characters without unsupported control characters.</p>}
    </Panel>
  )
}

