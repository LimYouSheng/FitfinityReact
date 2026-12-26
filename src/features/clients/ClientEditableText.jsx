import ConflictReview from '../../components/ConflictReview.jsx'
import BusyLabel from '../../components/BusyLabel.jsx'
import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import useReviewLifetime from '../../hooks/useReviewLifetime.js'
import { validClientNote } from '../../app/clientOnboarding.js'
import { useContext, useEffect, useId, useRef, useState } from 'react'
import { PortalData } from '../../hooks/usePortalData.js'
import Panel from '../../components/Panel.jsx'
import { useActionConfirmation } from '../../components/ActionConfirmationProvider.jsx'

export default function ClientEditableText({ title, conflict, field, value, editable, loading = false, saveDisabled = false, multiline = false, editing, editDisabled, onBeginEdit, onEndEdit, onSave, version, onSaved, recoveryKey, pendingNote }) {
  const recovery = useContext(PortalData)?.draftRecovery
  const confirmAction = useActionConfirmation(JSON.stringify([recoveryKey, editable]), loading || saveDisabled)
  const beginReview = useReviewLifetime(!editable, recoveryKey)
  const [draft, setDraft] = useState(value)

  const errorId = useId()
  const invalid = editing && !validClientNote(draft)
  const reviewed = useRef(null)
  const [uncertain, setUncertain] = useState(false)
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
    if (recoveryKey) recovery?.set(recoveryKey, { draft: event.target.value, reviewed: reviewed.current })
  }
  const begin = () => {
    conflict?.reset()
    const retained = recoveryKey && recovery?.get(recoveryKey)
    const pending = pendingNote?.()
    reviewed.current = pending ? { expectedVersion: pending.expectedVersion } : retained?.reviewed ?? { expectedVersion: version }
    setUncertain(Boolean(pending))
    setDraft(pending?.draft ?? retained?.draft ?? value)
    onBeginEdit()
  }
  const save = async () => {
    if (invalid || busy || loading || saveDisabled || !editable || conflict?.needsRead()) return
    const latest = conflict?.latest
    const proposal = latest ? { expectedVersion: latest.version } : reviewed.current
    const isCurrent = beginReview()
    await confirmAction({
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

        {editable && (!editing ? (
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
            <button data-action-size="form" type="button" className="text-action" disabled={invalid || busy || loading || saveDisabled} onClick={save} aria-busy={busy}>{busy ? <BusyLabel>Save</BusyLabel> : 'Save'}</button>
          </div>
        ))}
      </div>

      {!editing && editable && recoveryKey && recovery?.get(recoveryKey) && <p role="status">Your unsaved draft is available. Choose Edit to resume it.</p>}
      {editing
        ? (
          multiline
            ? <textarea autoComplete="off" aria-label={title} aria-invalid={invalid} aria-describedby={invalid ? errorId : undefined} disabled={busy || uncertain} value={draft} onChange={changeDraft} />
            : <input autoComplete="off" aria-label={title} aria-invalid={invalid} aria-describedby={invalid ? errorId : undefined} disabled={busy || uncertain} value={draft} onChange={changeDraft} />
        )
        : <div className="notice">{loading ? <LoadingIndicator label={`Loading ${title.toLowerCase()}…`} /> : value}</div>}
      {invalid && <p id={errorId} role="alert" className="onboarding-error">Enter up to 10,000 characters without unsupported control characters.</p>}
    </Panel>
  )
}

