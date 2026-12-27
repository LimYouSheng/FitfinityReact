import { actionAvailable } from '../../hooks/useSubmissionAccess.js'
import { quantity } from '../../utils/count.js'
import { useClientDecision } from './useClientDecision.js'
import { validSessionDate } from '../../app/sessionRules.js'
import { refusedEdit, rejectedReview } from '../../app/rejectedReview.js'
import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import { lifecycleFailure } from '../../app/lifecycleFailure.js'
import useClientReviewGuard from './useClientReviewGuard.js'
import useOpeningReview from '../../hooks/useOpeningReview.js'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import { useEffect, useRef, useState } from 'react'
import ConfirmDialog from '../../components/ConfirmDialog.jsx'
import DateField from '../../components/DateField.jsx'
import Field from '../../components/OnboardingField.jsx'
import { useEditGuard } from '../../components/EditGuardProvider.jsx'
import { formatDate } from '../../utils/date.js'

export default function ApiClientReactivationButton({ allowed = true, disabled, saveDisabled = false, workflow, onEditing, packageName, clientName, recordId }) {
  const { guardNavigation, activeEdit } = useEditGuard()
  const target = packageName === undefined ? 'Client' : 'Package'
  const actionLabel = `Reactivate ${target}`
  const opening = useOpeningReview(disabled || !allowed, recordId ?? packageName)
  const locked = useRef(false)
  const [review, setReview] = useState(null)
  const [dates, setDates] = useState({})
  const [initialConflicts, setInitialConflicts] = useState([])
  const [saving, setSaving] = useState(false)
  const checking = useOpeningReview(!review, recordId ?? packageName)
  const busy = opening.pending || checking.pending || saving
  const [uncertain, setUncertain] = useState(false)
  const [error, setError] = useState(null)
  const [saved, setSaved] = useState(false)
  const close = () => { checking.cancel(); setReview(null) }
  const available = actionAvailable(allowed, saving)
  useClientDecision(review, saving || saved || uncertain, () => { close(); setError(null) })
  const finishing = useRef(false)
  useClientReviewGuard(Boolean(review) && !saved, onEditing)
  useEffect(() => {
    if (saved && !activeEdit && !finishing.current) {
      finishing.current = true
      void workflow.saved().catch(() => { /* The shared portal reports refresh failure after a confirmed save. */ })
    }
  }, [saved, activeEdit, workflow])
  const open = async () => {
    if (locked.current) return
    locked.current = true; setError(null)
    try {
      const value = await opening.read(() => workflow.review())
      if (!value) return
      setReview(value.reviewed); setDates(value.dates); setUncertain(value.uncertain)
      setInitialConflicts(value.reviewed.rows.filter(r => r.error).map(r => r.id))
    } catch (failure) { setError(failure) }
    finally { locked.current = false }
  }
  const preview = async (id, day) => {
    if (locked.current) return
    const proposed = { ...dates, [id]: day }
    setDates(proposed); setError(null)
    // DateField also emits the intermediate digits while staff type.
    if (!Object.values(proposed).every(validSessionDate)) return
    locked.current = true
    try {
      const next = await checking.read(() => workflow.preview({ id: review.id, reviewed: review, dates: proposed }))
      if (next) setReview(next)
    } catch (failure) { setError(failure) }
    finally { locked.current = false }
  }
  const complete = Object.values(dates).every(validSessionDate)
  const save = async () => {
    if (locked.current || saveDisabled || !complete) return
    setSaving(true)
    locked.current = true; setError(null)
    try {
      await workflow.save({ id: review.id, reviewed: review, dates, ...(uncertain && { retryOnly: true }) })
      setUncertain(false); close(); setSaved(true)
    } catch (failure) {
      if (refusedEdit(failure) || rejectedReview(failure)) close()
      const status = lifecycleFailure(failure)
      setUncertain(status.uncertain)
      setError({ message: failure.message, retryable: status.retryable })
    }
    finally { locked.current = false; setSaving(false) }
  }
  const rows = review?.rows.filter(r => r.error || initialConflicts.includes(r.id) || Object.hasOwn(dates, r.id)) ?? []
  const openCount = review?.rows.filter(r => r.scheduleState === 'open').length ?? 0
  const checked = review && complete && (!busy || saving) && !error
  if (saved || (!available && !review)) return null
  return <>

    {available && <button type="button" data-action-size={packageName === undefined ? undefined : 'package'} className={packageName === undefined ? 'profile-menu-reactivate' : 'secondary-button'} disabled={disabled || busy || Boolean(review)} onClick={open}>{actionLabel}</button>}
    {(opening.pending || review) && <ConfirmDialog explicitClose open title={packageName === undefined ? `Reactivate ${review?.name ?? clientName ?? 'Client'}?` : 'Reactivate Package?'} busyLabel={saving && 'Checking'} preparingLabel={checking.pending && 'Checking'} confirmLabel={actionLabel}
      confirmDisabled={!review || !complete || busy || saveDisabled || (!uncertain && (Boolean(error && !error.retryable) || Boolean(review.packageError) || review.rows.some(r => r.error)))} onConfirm={save}
      onCancel={() => { if (opening.pending) opening.cancel(); else if (!saving) guardNavigation(close) }}>
      <div className="stack-gap">
        {packageName !== undefined ? <p>{packageName} will become active again. Used credits and the expiry date stay the same. Deleted sessions are not recreated.</p> : <p>Packages disabled with this client and their retained sessions will become active again. Separately deactivated packages stay inactive. Deleted sessions are not recreated; used credits and purchased terms stay unchanged.</p>}
        {!review ? <>
          <div>Open sessions<LoadingIndicator label="Loading open sessions…" /></div>
          <div>Retained sessions<LoadingIndicator label="Loading retained sessions…" /></div>
        </> : <>
        <p>{openCount} open {openCount === 1 ? 'session' : 'sessions'} will remain unscheduled.</p>
        <p>{quantity(review.rows.length, 'retained session')} checked. Each conflicting session needs a free date. Its time, trainer and original package stay the same.</p>
        {rows.map(row => {
          const label = row.scheduleState === 'open' ? 'Open session' : `Session ${review.rows.findIndex(r => r.id === row.id) + 1} · ${formatDate(row.originalDate)} · ${row.startsAt}–${row.endsAt}`
          return <div key={row.id} className="stack-gap">
            {row.scheduleState === 'open' ? <p>Open session · No date or time assigned.</p> : <Field label={label} required><DateField aria-label={label} value={dates[row.id] ?? row.date} disabled={!available || busy || uncertain || row.locked} onChange={event => preview(row.id, event.target.value)} /></Field>}
            <p className="helper">Trainer: {row.trainerName}</p>
            {(row.error || checked || row.locked) && <p className={row.error ? 'onboarding-error' : 'helper'}>
              {row.error || (checked && 'No scheduling conflict.')}{row.locked && ' This acknowledged session is locked.'}
            </p>}
          </div>
        })}
        {checked && !review.packageError && !review.rows.some(r => r.error) && <p role="status">All retained sessions are conflict-free.</p>}
        {review.packageError && <p role="alert" className="onboarding-error">{review.packageError}</p>}
        </>}
        {error && <FailureFeedback error={error} />}
      </div>
    </ConfirmDialog>}
    {!review && error && <FailureFeedback error={error} />}
  </>
}
