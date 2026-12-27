import { refusedEdit, rejectedReview } from '../../app/rejectedReview.js'
import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import useReviewLifetime from '../../hooks/useReviewLifetime.js'
import SelectField from '../../components/SelectField.jsx'
import { useState } from 'react'
import ConfirmDialog from '../../components/ConfirmDialog.jsx'
import Field from '../../components/OnboardingField.jsx'
import { useActionConfirmation } from '../../components/ActionConfirmationProvider.jsx'
import { useEditGuard } from '../../components/EditGuardProvider.jsx'
import { businessClock } from '../../app/clock.js'
import { trainerReassignmentAvailabilityError, trainerReassignmentSnapshot } from '../../app/trainerReassignment.js'
import { formatTimestamp } from '../../utils/date.js'

export default function ReassignTrainerDialog({ editable = true, opening, client, purchaseId = client.package?.id, trainers, sessions, packageCreditTransactions = [], timeZone, onSave, onClose, reviewed, initialTrainerId = '', uncertain = false, saveDisabled = false }) {
  const confirmAction = useActionConfirmation(`${client.id}/${purchaseId}`, saveDisabled)
  const beginReview = useReviewLifetime(false, `${client.id}/${purchaseId}`)
  const { guardNavigation } = useEditGuard()
  const [requestId] = useState(() => globalThis.crypto?.randomUUID?.() ?? `reassign-${Date.now()}-${Math.random().toString(36).slice(2)}`)
  const [snapshot] = useState(() => opening?.pending || reviewed ? null
    : trainerReassignmentSnapshot(client, sessions, packageCreditTransactions, businessClock(new Date(), timeZone), purchaseId))
  const initial = {
    purchaseId,
    requestId,
    expected: reviewed ? { trainerId: reviewed.current.id, packages: reviewed.purchases, sessions: reviewed.sessions } : snapshot ?? {},
  }
  const [selection, setTrainerId] = useState(null)
  const trainerId = selection ?? initialTrainerId
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const choices = reviewed ? reviewed.choices.map(t => ({ ...t, availabilityError: t.error })) : trainers.filter(item => item.status === 'active' && item.id !== initial.expected.trainerId)
    .map(trainer => ({ ...trainer, availabilityError: trainerReassignmentAvailabilityError(client, trainer, initial.expected.sessions, purchaseId) }))
  const history = reviewed?.history.map(h => ({ id: h.id, at: h.at, by: h.actor, from: h.previous, to: h.replacement })) ?? (client.trainerAssignmentHistory ?? []).filter(entry => entry.packages?.some(item => item.id === purchaseId))
  const previous = reviewed?.current ?? trainers.find(item => item.id === initial.expected.trainerId)
  const selected = choices.find(item => item.id === trainerId)
  const count = initial.expected.sessions?.length ?? 0
  const eligible = `${count} eligible upcoming session${count === 1 ? '' : 's'}`
  const save = async () => {
    if (!editable || saving || saveDisabled || !selected || selected.availabilityError) return
    const isCurrent = beginReview()
    setError('')
    try {
      const commit = async () => {
        if (!isCurrent()) return
        setSaving(true)
        await onSave({ ...initial, ...(reviewed ? { reviewed } : {}), trainerId })
        onClose()
      }
      await confirmAction({ busyLabel: 'Reassigning', title: `Reassign trainer for ${client.name}?`, confirmLabel: 'Reassign Trainer',
        message: `Reassign the selected package and ${eligible} from ${previous?.name ?? 'the current trainer'} to ${selected.name}, keeping completed and acknowledged sessions unchanged?` }, commit)
    } catch (failure) { if (refusedEdit(failure) || rejectedReview(failure)) onClose(); else setError(failure.message || 'Trainer reassignment failed.') }
    finally { setSaving(false) }
  }
  return <ConfirmDialog explicitClose open hideConfirm={!editable} title="Permanently Reassign Trainer" busyLabel={saving && 'Reassigning'} confirmLabel="Review Reassignment"
    confirmDisabled={opening?.pending || saving || saveDisabled || !selected || Boolean(selected.availabilityError)} onConfirm={save} onCancel={() => { if (opening?.pending) opening.cancel(); else if (!saving) guardNavigation(onClose) }}>
    {opening?.pending ? <div className="stack-gap">
      {['Package', 'Current trainer', 'New trainer', 'Eligible upcoming sessions'].map(label =>
        <div key={label}>{label}<LoadingIndicator label={`Loading ${label}…`} /></div>)}
    </div> : <div className="stack-gap">
      <p>Package: <strong>{reviewed?.purchases[0]?.name ?? [client.package, ...(client.additionalPackages ?? [])].find(item => item?.id === purchaseId)?.name ?? purchaseId}</strong></p>
      <p>Current trainer: <strong>{previous?.name ?? 'Unknown trainer'}</strong></p>
      <Field label="New trainer" required><SelectField aria-label="New trainer" value={trainerId} disabled={!editable || saving || uncertain} onChange={event => setTrainerId(event.target.value)}>
        <option value="">Choose trainer</option>{choices.map(trainer => <option key={trainer.id} value={trainer.id} disabled={Boolean(trainer.availabilityError)}>{trainer.name}{trainer.availabilityError ? ' — Unavailable' : ''}</option>)}
      </SelectField></Field>
      {!choices.length && <p>No other active trainers.</p>}
      {choices.length > 0 && !choices.some(trainer => !trainer.availabilityError) && <p>No trainer matches the saved schedules and preferences.</p>}
      {choices.filter(trainer => trainer.availabilityError).map(trainer => <p className="helper" key={trainer.id}>{trainer.name}: {trainer.availabilityError}</p>)}
      <p>{eligible} · {initial.expected.packages.length} selected package{initial.expected.packages.length === 1 ? '' : 's'}</p>
      {error && <FailureFeedback error={error} />}
      {Boolean(history.length) && <section aria-label="Trainer assignment history">
        <h3>Assignment History</h3>
        <div className="client-record-list">{[...history].reverse().map(entry => <div className="client-record-row" key={entry.id}>
          <div><strong>{entry.from.name} → {entry.to.name}</strong><span><time dateTime={entry.at}>{formatTimestamp(entry.at, timeZone)}</time> · {entry.by.name}</span></div>
        </div>)}</div>
      </section>}
    </div>}
  </ConfirmDialog>
}
