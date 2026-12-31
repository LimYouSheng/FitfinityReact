import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import { useMemo, useState } from 'react'
import ConfirmDialog from '../../components/ConfirmDialog.jsx'
import SelectField from '../../components/SelectField.jsx'
import PaginationControls from '../../components/PaginationControls.jsx'
import useOpeningReview from '../../hooks/useOpeningReview.js'
import { paginate } from '../../app/pagination.js'
import { remainingTrainerSessions } from '../../app/status.js'
import { availableReplacementTrainers } from '../../app/bookingAvailability.js'
import { lifecycleFailure } from '../../app/lifecycleFailure.js'
import { formatDate } from '../../utils/date.js'
import { useEditGuard } from '../../components/EditGuardProvider.jsx'

export default function TrainerDeactivationDialog({ replacementReadOnly = false, onSelectionChange, saveDisabled = false, opening, trainer, trainers, clients, sessions, deactivateOpen, setDeactivateOpen, onDeactivate, reviewed, initialReplacements = {}, uncertain = false, onPreview }) {
  const { guardNavigation } = useEditGuard()
  const [selection, setReplacements] = useState(null)
  const [preview, setView] = useState(null)
  const choices = selection ?? initialReplacements
  const view = preview ?? reviewed
  const [saving, setSaving] = useState(false)
  const checking = useOpeningReview(!deactivateOpen, trainer.id)
  const busy = saving || checking.pending
  const [error, setError] = useState(null)
  const remaining = useMemo(
    () => view ? view.sessions.map(row => ({ ...row, from: row.startsAt, to: row.endsAt })) : remainingTrainerSessions(trainer.id, sessions, clients),
    [trainer.id, sessions, clients, view]
  )
  // A replacement review owns its page just as it owns its unsaved choices.
  const [page, setPage] = useState(1)
  const remainingPagination = paginate(remaining, page)

  const replacementOptions = new Map(remaining.map(session => [session.id,
    view ? session.choices.filter(t => !t.error) : availableReplacementTrainers({ trainers, clients, sessions }, session, choices)]))
  // An explicit null is different from a row the reviewer has not decided yet.
  // Derive automatic defaults across all pages, without persisting a choice if
  // the preview subsequently makes a replacement available again.
  const replacements = {}
  for (const { id } of remaining) {
    const available = replacementOptions.get(id)
    if (!available.length || choices[id] === null) replacements[id] = null
    else if (available.some(item => item.id === choices[id])) replacements[id] = choices[id]
  }
  const allAssigned = remaining.every(row => Object.hasOwn(replacements, row.id))

  return (
    <ConfirmDialog explicitClose={remaining.length > 0}
      open={deactivateOpen}
      title={`Deactivate ${trainer.name}?`}
      deactivation busyLabel={saving && 'Deactivating'} preparingLabel={checking.pending && 'Checking'} confirmLabel="Deactivate Trainer"
      confirmDisabled={saveDisabled || opening?.pending || !allAssigned || busy || Boolean(error && !error.retryable && !uncertain)}
      onCancel={() => {
        if (opening?.pending) return opening.cancel()
        if (saving) return
        const close = () => { checking.cancel(); setDeactivateOpen(false); setReplacements({}) }
        if (view) guardNavigation(close)
        else close()
      }}
      onConfirm={async () => {
        if (busy || saveDisabled) return
        setSaving(true); setError(null)
        try {
          await onDeactivate(replacements, view)
          setDeactivateOpen(false)
          setReplacements({})
        } catch (failure) { if (view) setError({ message: failure.message, retryable: lifecycleFailure(failure).retryable }) }
        finally { setSaving(false) }
      }}
    >
      <p>
        {remaining.length ? <>{trainer.name} will lose access immediately. Bookings marked “Assign Later” stay on the list without a trainer.</> : 'Deactivation removes this trainer from active lists and availability matching.'}
      </p>

      {opening?.pending ? <div>Remaining sessions<LoadingIndicator label="Loading reassignment choices…" /></div> : remaining.length > 0 ? (
        <div className="reassign-list"><strong className="remaining-label">{remaining.length} remaining {remaining.length===1?'session':'sessions'}</strong>
          {remainingPagination.items.map(session => {
            const client = view ? { name: session.clientName } : clients.find(item => item.id === session.clientId)
            const selectableReplacements = replacementOptions.get(session.id)
            return (
              <div className="reassign-row" key={session.id}>
                <div>
                  <strong>{client?.name ?? 'Client'}</strong>
                  <span>{session.scheduleState === 'open' ? 'Open session' : `${formatDate(session.date)} · ${session.from}–${session.to}`}</span>
                </div>
                <label>

                  <SelectField
                    aria-label={`Reassign ${client?.name ?? session.id}`}
                    value={replacements[session.id] === null ? 'later' : replacements[session.id] ?? ''}
                    disabled={replacementReadOnly || busy || uncertain}
                    onChange={async event => {
                      const value = event.target.value
                      if (!value) return
                      const next = { ...choices, [session.id]: value === 'later' ? null : value }
                      setReplacements(next); setError(null)
                      onSelectionChange?.(Object.keys(next).length > 0)
                      if (onPreview) {
                        try {
                          const current = await checking.read(() => onPreview({ reviewed: view, replacements: next }))
                          if (current) setView(current)
                        } catch (failure) { setError(failure) }
                      }
                    }}
                  >
                    {selectableReplacements.length > 0 && <option value="" disabled hidden>Select replacement</option>}
                    <option value="later" className="assign-later">Assign Later</option>
                    {selectableReplacements.map(item => (
                      <option key={item.id} value={item.id}>{item.name}</option>
                    ))}
                  </SelectField>
                </label>
              </div>
            )
          })}
          <PaginationControls {...remainingPagination} onPage={setPage} />
        </div>
      ) : (
        <div className="notice">No remaining sessions are tagged to this trainer.</div>
      )}

      {!allAssigned && selection === null && <p className="validation-copy">Choose a trainer or “Assign Later” for each session.</p>}
      {error && <FailureFeedback error={error} />}
    </ConfirmDialog>
  )
}
