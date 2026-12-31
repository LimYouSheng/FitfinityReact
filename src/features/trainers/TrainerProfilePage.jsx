import { hasChanges } from '../../app/edits.js'
import useSubmissionAccess from '../../hooks/useSubmissionAccess.js'
import { unsavedEdits } from '../../app/rejectedReview.js'
import useConflictReview from '../../hooks/useConflictReview.js'
import ConflictReview, { ContactReview } from '../../components/ConflictReview.jsx'
import { TRAINER_PERMISSIONS, isTrainerGrant } from '../../app/constants.js'
import BusyLabel from '../../components/BusyLabel.jsx'
import { trainerPending } from '../../app/status.js'
import { TrainerPendingGuidance } from '../../components/PendingGuidance.jsx'
import { DeactivateMenuItem } from '../../components/LifecycleAction.jsx'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import useReviewLifetime from '../../hooks/useReviewLifetime.js'
import TrainerReactivationButton from './TrainerReactivationButton.jsx'
import TrainerAssignedClients from './TrainerAssignedClients.jsx'
import TrainerDeactivationDialog from './TrainerDeactivationDialog.jsx'
import TrainerAvailabilityGrid from './TrainerAvailabilityGrid.jsx'
import { adminAllows, canResetAuthenticator, managesOperations, canViewTrainerRates, canEditTrainerRates, canManageTrainerGrants } from '../../app/permissions.js'
import TrainerGeneralFields from './TrainerGeneralFields.jsx'
import ProfileEmailEditor from '../account/ProfileEmailEditor.jsx'
import { trainerProfileDraft, trainerStepErrors } from '../../app/trainerOnboarding.js'
import { phoneDraft, phoneText } from '../../app/contact.js'
import usePageState from '../../hooks/usePageState.js'
import TrainerAvailabilityEditor from './TrainerAvailabilityEditor.jsx'
import { useEffect, useRef, useState } from 'react'
import TrainerPermissions from './TrainerPermissions.jsx'
import Panel from '../../components/Panel.jsx'
import StatusBadge from '../../components/StatusBadge.jsx'
import ProfileAvatar from '../../components/ProfileAvatar.jsx'
import ProfileNavigation from '../../components/ProfileNavigation.jsx'
import { useActionConfirmation } from '../../components/ActionConfirmationProvider.jsx'
import { useSectionEditGuard } from '../../components/EditGuardProvider.jsx'
import ProfileInformation from '../../components/ProfileInformation.jsx'
import ApiTrainerDeactivationButton from './ApiTrainerDeactivationButton.jsx'

import AuthenticatorSecurity from '../staff/AuthenticatorSecurity.jsx'

function rateFromCents(value) {
  const digits = String(value).padStart(3, '0')
  const fraction = digits.slice(-2).replace(/0+$/, '')
  return digits.slice(0, -2) + (fraction ? '.' + fraction : '')
}

export default function TrainerProfilePage({
  demo,
  onResetAuthenticator, onStaleProfile, readAuthenticatorStatus,
  loading = false,
  authorityPending = false,
  policy,
  readOnly = false,
  availabilityReadOnly = readOnly,
  onAvailabilitySaved,
  autonomyReadOnly: permissionsLocked = readOnly,
  ratesReadOnly = readOnly,
  generalReadOnly = readOnly,
  reactivationReadOnly = readOnly,
  deactivationWorkflow,
  onReviewReactivation,
  onGeneralSaved,
  pendingTrainerSave,
  emailVerification,
  onRatesSaved,
  onAutonomySaved,
  viewer,
  trainer,
  trainers,
  clients,
  sessions,
  onOpenClient,
  onSaveAutonomy,
  onSaveAvailability,
  onUpdate,
  onDeactivate,
  onReactivate,
}) {
  const autonomyReadOnly = permissionsLocked || !canManageTrainerGrants(viewer)
  const readAfterRejection = onStaleProfile && (() => onStaleProfile({ afterRejection: true }))
  const conflict = useConflictReview('trainer', trainer.id, readAfterRejection)
  const profileVersion = trainer.version ?? (demo ? 1 : undefined)
  const canEditRates = canEditTrainerRates(viewer)
  const isManager = managesOperations(viewer)
  const canManageDetails = isManager && adminAllows(viewer, 'trainerDetails')
  const self = viewer.role === 'trainer' && viewer.trainerId === trainer.id
  const canEditGeneral = !generalReadOnly && (canManageDetails || (self && trainer.status === 'active'))
  const canEditEmail = emailVerification && emailVerification.enabled !== false && (canManageDetails || emailVerification.self)
  const [savedTab, setTab] = usePageState(`trainer.${trainer.id}.${viewer.role}.tab`, 'overview')
  const canSetAvailability = !availabilityReadOnly && self && trainer.status === 'active' && trainer.approvalNeeded?.availability === false
  const lifecycle = isManager && adminAllows(viewer, 'trainerLifecycle')
  const reactivation = useSubmissionAccess(lifecycle && !reactivationReadOnly, trainer.id)
  const allowReset = onResetAuthenticator && canResetAuthenticator(viewer, 'trainer')
  const tabs = [
    ['overview', 'Overview'],
    ['permissions', 'Permissions'],
    ['availability', 'Availability'],
    ...(isManager ? [['clients', 'Assigned Clients']] : []),
    ...(allowReset ? [['security', 'Security']] : []),
  ]
  const tab = tabs.some(([key]) => key === savedTab) ? savedTab : 'overview'
  const [activeEditor, setActiveEditor] = useState(null)
  const { guardNavigation, setActiveEdit } = useSectionEditGuard(Boolean(activeEditor))
  // Only losing the view retires a draft. A read-only profile still owns an
  // earlier confirmation and the server checks that request on submission.
  if ((activeEditor === 'rates' && !canViewTrainerRates(viewer)) ||
      (activeEditor === 'email' && trainer.status === 'inactive')) setActiveEditor(null)
  const [original, setOriginal] = useState(null)
  const [nestedChanged, setNestedChanged] = useState(false)
  const reviewKey = JSON.stringify([trainer.id, trainer.version, trainer.status, viewer.id, viewer.role, activeEditor])
  const beginReview = useReviewLifetime(loading, reviewKey)
  const confirmAction = useActionConfirmation(reviewKey, authorityPending, activeEditor && !loading ? {
    onRetired: conflict.onRetired,
    revision: trainer.version, message: unsavedEdits('The trainer changed'),
  } : undefined)
  const selectTab = key => guardNavigation(() => {
    setActiveEditor(null)
    setTab(key)
  })
  const [generalDraft, setGeneralDraft] = useState(() => trainerProfileDraft(trainer, policy))
  const [generalErrors, setGeneralErrors] = useState({})
  const generalFields = useRef(null)
  const [availabilityReview, setAvailabilityReview] = useState(null)
  const [availabilitySaved, setAvailabilitySaved] = useState(false)
  const generalVersion = useRef(null)
  const [generalBusy, setGeneralBusy] = useState(false)
  const [generalSaved, setGeneralSaved] = useState(false)
  const [ratesDraft, setRatesDraft] = useState(trainer.rates)
  const [ratesErrors, setRatesErrors] = useState({})
  const rateVersion = useRef(null)
  const [ratesBusy, setRatesBusy] = useState(false)
  const [ratesSaved, setRatesSaved] = useState(false)
  const reviewedVersion = useRef(null)
  const [autonomySaved, setAutonomySaved] = useState(false)
  const [autonomyBusy, setAutonomyBusy] = useState(false)
  const [autonomyDraft, setAutonomyDraft] = useState(trainer.approvalNeeded)
  const [deactivateOpen, setDeactivateOpen] = useState(false)
  const [uncertain, setUncertain] = useState(false)

  // Routes are keyed by Trainer. Only Edit seeds a draft for this record.
  // A passive snapshot reset can run after Edit restores an interrupted save.
  const beginEdit = editor => {
    conflict.reset()
    const resource = { general: 'trainerDetails', rates: 'trainerRates', autonomy: 'trainerApprovals' }[editor]
    const pending = pendingTrainerSave?.(resource)
    setUncertain(Boolean(pending))
    const version = pending?.expectedVersion ?? profileVersion
    if (editor === 'general') {
      generalVersion.current = version
      const original = trainerProfileDraft(trainer, policy)
      setOriginal(original)
      setGeneralDraft(pending ? { ...original, ...pending.patch, birthday: pending.patch.birthday ?? '' } : original)
      setGeneralErrors({})
    } else if (editor === 'rates') {
      rateVersion.current = version
      setOriginal({ peak: String(trainer.rates.peak), offPeak: String(trainer.rates.offPeak) })
      setRatesDraft(pending ? { peak: rateFromCents(pending.rates.peak), offPeak: rateFromCents(pending.rates.offPeak) } : trainer.rates)
      setRatesErrors({})
    } else {
      reviewedVersion.current = version
      setOriginal(trainer.approvalNeeded)
      setAutonomyDraft(pending?.approvalNeeded ?? trainer.approvalNeeded)
    }
    setActiveEditor(editor)
  }

  const changed = activeEditor === 'general' ? uncertain || hasChanges(original, generalDraft)
    : activeEditor === 'rates' ? uncertain || hasChanges(original, { peak: String(ratesDraft.peak), offPeak: String(ratesDraft.offPeak) })
    : activeEditor === 'autonomy' ? uncertain || hasChanges(original, autonomyDraft)
    : activeEditor === 'deactivation' || nestedChanged
  useEffect(() => {
    const label = ({ general: 'Trainer information', email: 'Trainer email', rates: 'Trainer rates', autonomy: 'Trainer permissions', availability: 'Trainer availability', deactivation: 'Trainer deactivation' })[activeEditor] ?? null
    setActiveEdit(changed ? label : null)
    return () => setActiveEdit(null)
  }, [activeEditor, changed, setActiveEdit])

  useEffect(() => {
    if (!autonomySaved || activeEditor) return
    setAutonomySaved(false)
    onAutonomySaved?.()
  }, [autonomySaved, activeEditor, onAutonomySaved])

  useEffect(() => {
    if (!ratesSaved || activeEditor) return
    setRatesSaved(false)
    onRatesSaved?.()
  }, [ratesSaved, activeEditor, onRatesSaved])

  useEffect(() => {
    if (!availabilitySaved || activeEditor) return
    setAvailabilitySaved(false)
    onAvailabilitySaved?.()
  }, [availabilitySaved, activeEditor, onAvailabilitySaved])

  useEffect(() => {
    if (!generalSaved || activeEditor) return
    setGeneralSaved(false)
    onGeneralSaved?.()
  }, [generalSaved, activeEditor, onGeneralSaved])
  const saveGeneral = async () => {
    if (!changed || !canEditGeneral || generalBusy || loading || authorityPending || conflict.needsRead()) return
    const isCurrent = beginReview()
    const current = uncertain ? null : conflict.currentFor(generalVersion.current, trainer)
    const errors = trainerStepErrors(generalDraft, 'general', { requireComplete: false, self, existingEmail: readOnly ? generalDraft.email : trainer.email })
    if (Object.keys(errors).length) { setGeneralErrors({ ...errors, save: Object.values(errors)[0] }); return }
    await confirmAction({
      title: 'Save trainer information?',
      detail: current && <ContactReview saved={current} draft={generalDraft} trainer self={self} />,
      message: 'This will update the trainer’s contact, profile and qualification details.',
      confirmLabel: 'Save Changes',
    }, async () => {
      if (!isCurrent()) return
      try {
        setGeneralBusy(true)
        await onUpdate({
          ...(!self && { name: generalDraft.name, publicProfile: generalDraft.publicProfile }),
          phone: readOnly ? generalDraft.phone : phoneText(generalDraft.phone),
          ...(!readOnly && !self && { email: generalDraft.email }),
          birthday: generalDraft.birthday,
          gender: generalDraft.gender,
          trainerType: generalDraft.trainerType,
          qualifications: generalDraft.qualifications,
        }, ...(readOnly || demo ? [current?.version ?? generalVersion.current] : []), ...(uncertain ? [true] : []))
        setActiveEditor(null)
        setGeneralSaved(true)
      } catch (error) {
        setUncertain(error.commandPending === true)
        if (!await conflict.rejected(error, current?.version ?? generalVersion.current)) setGeneralErrors({ save: error.message || 'Trainer information could not be saved.' })
      }
      finally { setGeneralBusy(false) }
    })
  }

  useEffect(() => {
    if (Object.keys(generalErrors).length) generalFields.current?.querySelector('[aria-invalid="true"]')?.focus()
  }, [generalErrors])

  const saveRates = async () => {
    if (!changed || ratesReadOnly || !canEditRates || ratesBusy || loading || authorityPending || conflict.needsRead()) return
    const isCurrent = beginReview()
    const current = uncertain ? null : conflict.currentFor(rateVersion.current, trainer)
    const errors = trainerStepErrors({ rates: ratesDraft }, 'rates')
    if (Object.keys(errors).length) { setRatesErrors(errors); return }
    setRatesErrors({})
    await confirmAction({
      title: 'Save trainer rates?',
      detail: current && <ConflictReview fields={[
        ['Peak rate', current.rates.peak, ratesDraft.peak],
        ['Off-peak rate', current.rates.offPeak, ratesDraft.offPeak],
      ]} />,
      message: 'This will replace the trainer’s current peak and off-peak session rates.',
      confirmLabel: 'Save Rates',
    }, async () => {
      if (!isCurrent()) return
      try {
        setRatesBusy(true)
        await onUpdate({
          rates: {
            peak: readOnly ? String(ratesDraft.peak) : Number(ratesDraft.peak),
            offPeak: readOnly ? String(ratesDraft.offPeak) : Number(ratesDraft.offPeak),
          },
        }, current?.version ?? rateVersion.current, ...(uncertain ? [true] : []))
        setActiveEditor(null)
        setRatesSaved(true)
      } catch (error) {
        setUncertain(error.commandPending === true)
        await conflict.rejected(error, current?.version ?? rateVersion.current)
      }
      finally { setRatesBusy(false) }
    })
  }

  return (
    <>
      <div className="page-head profile-identity-card">
        <div className="profile-identity-main">
          <ProfileAvatar name={trainer.name} />

          <div>
            <span className="eyebrow">{self ? 'Profile' : 'Trainer'}</span>
            <h1>{loading ? <LoadingIndicator label="Loading trainer name…" /> : trainer.name}</h1>
          </div>
        </div>

        <div className="profile-card-statuses" aria-label="Trainer status">
          <StatusBadge tone={loading || trainer.status === 'inactive' ? 'neutral' : trainerPending(trainer) ? 'amber' : 'green'}>
            {loading ? <LoadingIndicator label="Loading trainer status…" /> : trainer.status === 'inactive' ? 'Inactive' : trainerPending(trainer) ? 'Pending' : 'Active'}
          </StatusBadge>
        </div>
        {!loading && <TrainerPendingGuidance trainer={trainer} self={self} permissionsLocked={autonomyReadOnly}
          tab={tab} onSelect={selectTab} />}
      </div>

      <ProfileNavigation loading={loading} items={tabs} activeKey={tab} onSelect={selectTab}>
          {deactivationWorkflow && isManager && trainer.status !== 'inactive' && <ApiTrainerDeactivationButton
            trainer={trainer} workflow={deactivationWorkflow} allowed={lifecycle}
            saveDisabled={authorityPending} disabled={loading || Boolean(activeEditor)}
            onEditing={editing => setActiveEditor(editing ? 'deactivation' : null)} />}
          {!readOnly && lifecycle && trainer.status !== 'inactive' && (
            <DeactivateMenuItem label="Deactivate Trainer" disabled={loading || authorityPending || Boolean(activeEditor)} onClick={() => setDeactivateOpen(true)} />
          )}

          {isManager && trainer.status === 'inactive' && (
            <TrainerReactivationButton trainer={trainer} available={reactivation.available} recovery={reactivation.available && pendingTrainerSave?.('trainerReactivation')} disabled={loading || Boolean(activeEditor)} authorityPending={authorityPending} onReview={onReviewReactivation} onReactivate={(...args) => reactivation.submit(() => onReactivate(...args))} />
          )}
      </ProfileNavigation>

      {tab === 'overview' && (
        <div className="profile-overview-stack">
          <Panel className={['general', 'email'].includes(activeEditor) ? 'detail-surface editing-section' : 'detail-surface'}>
            <div className="section-head">
              <div><h2><svg width="19" height="19" fill="none" stroke="currentColor" aria-hidden="true" viewBox="0 0 24 24"><path d="M3 21v-2a6 6 0 0 1 6-6h6a6 6 0 0 1 6 6v2M16 6a4 4 0 1 1-8 0a4 4 0 1 1 8 0"/></svg>General Information</h2></div>
              {(canEditGeneral || activeEditor === 'general') && activeEditor !== 'email' && (activeEditor !== 'general' ? (
                <button data-action-size="edit" type="button" className="text-action" disabled={loading || Boolean(activeEditor)} onClick={() => beginEdit('general')}>Edit</button>
              ) : (
                <div className="exercise-edit-actions">
                  <button data-action-size="form" type="button" className="secondary-button" disabled={generalBusy} onClick={() => {
                    setGeneralDraft(trainerProfileDraft(trainer, policy))
                    setActiveEditor(null)
                  }}>Cancel</button>
                  {canEditGeneral && <button data-action-size="form" type="button" className="primary-button" disabled={!changed || generalBusy || authorityPending} onClick={saveGeneral} aria-busy={generalBusy}>{generalBusy ? <BusyLabel>Save</BusyLabel> : 'Save'}</button>}
                </div>
              ))}
            </div>

            {activeEditor === 'general' && <fieldset ref={generalFields} className="onboarding-step-body" disabled={!canEditGeneral || generalBusy || uncertain}>
              <TrainerGeneralFields draft={generalDraft} errors={generalErrors} policy={policy} trainers={trainers} self={self} emailReadOnly={readOnly || self}
                onChange={patch => { setGeneralDraft(current => ({ ...current, ...patch })); setGeneralErrors({}) }} />
              {generalErrors.save && <FailureFeedback error={generalErrors.save} />}
            </fieldset>}
            <ProfileInformation role="Trainer" showPublicProfile={isManager} record={trainer} loading={loading}
              hidden={activeEditor === 'general'} phone={phoneDraft(trainer.phone, policy.defaultCountryCode)}
              emailEditor={(canEditEmail || activeEditor === 'email') &&
                <ProfileEmailEditor {...emailVerification} editable={Boolean(canEditEmail)} onDirtyChange={setNestedChanged} onStaleProfile={onStaleProfile} trainer={trainer} recordLoading={loading} saveDisabled={authorityPending}
                  editing={activeEditor === 'email'} disabled={loading || authorityPending || Boolean(activeEditor)}
                  onEdit={() => setActiveEditor('email')} onClose={() => setActiveEditor(null)} />}
            />
          </Panel>

          {canViewTrainerRates(viewer) && <Panel className={activeEditor === 'rates' ? 'detail-surface editing-section' : 'detail-surface'}>
            <div className="section-head">
              <h2>Training & Rates</h2>

              {((!ratesReadOnly && canEditRates) || activeEditor === 'rates') && (activeEditor !== 'rates' ? (
                <button data-action-size="edit" type="button" className="text-action" disabled={loading || Boolean(activeEditor)} onClick={() => beginEdit('rates')}>Edit</button>
              ) : (
                <div className="exercise-edit-actions">
                  <button data-action-size="form"
                    type="button"
                    className="secondary-button"
                    disabled={ratesBusy}
                    onClick={() => {
                      setRatesDraft(trainer.rates)
                      setActiveEditor(null)
                    }}
                  >
                    Cancel
                  </button>
                  {!ratesReadOnly && canEditRates && <button data-action-size="form" type="button" className="primary-button" disabled={!changed || ratesBusy || authorityPending} onClick={saveRates} aria-busy={ratesBusy}>{ratesBusy ? <BusyLabel>Save</BusyLabel> : 'Save'}</button>}
                </div>
              ))}
            </div>

            <div className="info-list profile-info-grid">
              <div className="info-row">
                <span>Peak rate</span>
                {activeEditor === 'rates'
                  ? (
                    <input autoComplete="off"
                      aria-label="Peak rate"
                      disabled={!canEditRates || ratesReadOnly || ratesBusy || uncertain}
                      aria-invalid={Boolean(ratesErrors.peak)}
                      type="number"
                      min="0"
                      step="0.01"
                      value={ratesDraft.peak}
                      onChange={event => setRatesDraft(current => ({
                        ...current,
                        peak: event.target.value,
                      }))}
                    />
                  )
                  : <strong>{loading ? <LoadingIndicator label="Loading peak rate…" /> : <>${trainer.rates.peak} / session</>}</strong>}
              </div>

              <div className="info-row">
                <span>Off-peak rate</span>
                {activeEditor === 'rates'
                  ? (
                    <input autoComplete="off"
                      aria-label="Off-peak rate"
                      disabled={!canEditRates || ratesReadOnly || ratesBusy || uncertain}
                      aria-invalid={Boolean(ratesErrors.offPeak)}
                      type="number"
                      min="0"
                      step="0.01"
                      value={ratesDraft.offPeak}
                      onChange={event => setRatesDraft(current => ({
                        ...current,
                        offPeak: event.target.value,
                      }))}
                    />
                  )
                  : <strong>{loading ? <LoadingIndicator label="Loading off-peak rate…" /> : <>${trainer.rates.offPeak} / session</>}</strong>}
              </div>
            </div>
            {activeEditor === 'rates' && Object.values(ratesErrors).map(error => <p role="alert" key={error}>{error}</p>)}
          </Panel>}


        </div>
      )}

      {tab === 'security' && allowReset && <AuthenticatorSecurity key={viewer.id} actorRole={viewer.role} demo={demo} readStatus={readAuthenticatorStatus} role="trainer" profileId={trainer.id}
        name={trainer.name} email={trainer.email} disabled={loading || trainer.status !== 'active'} authorityPending={authorityPending} onReset={onResetAuthenticator} onStaleProfile={onStaleProfile} />}
      {tab === 'permissions' && (          <Panel className={activeEditor === 'autonomy' ? 'detail-surface editing-section' : 'detail-surface'}>
            <div className="section-head">
              <h2>Permissions</h2>

              {((!autonomyReadOnly && isManager) || activeEditor === 'autonomy') && (activeEditor !== 'autonomy' ? (
                <button data-action-size="edit" type="button" className="text-action" disabled={loading || Boolean(activeEditor)} onClick={() => beginEdit('autonomy')}>Edit</button>
              ) : (
                <div className="exercise-edit-actions">
                  <button data-action-size="form" type="button" className="secondary-button" disabled={autonomyBusy} onClick={() => {
                    if (autonomyBusy) return
                    setAutonomyDraft(trainer.approvalNeeded)
                    setActiveEditor(null)
                  }}>Cancel</button>
                  {!autonomyReadOnly && <button data-action-size="form" type="button" className="primary-button" disabled={!changed || autonomyBusy || authorityPending} onClick={async () => {
                    if (!changed || autonomyReadOnly || !isManager || autonomyBusy || loading || authorityPending || conflict.needsRead()) return
                    const isCurrent = beginReview()
                    const current = uncertain ? null : conflict.currentFor(reviewedVersion.current, trainer)
                    await confirmAction({
                      title: 'Save permissions?',
                      detail: current && <ConflictReview fields={TRAINER_PERMISSIONS.map(([field, label, keys = [field]]) => {
                        const allowed = values => isTrainerGrant(field) ? values[field] : keys.every(key => values[key] === false)
                        return [label, allowed(current.approvalNeeded), allowed(autonomyDraft)]
                      })} />,
                      message: 'These settings apply to this trainer.',
                      confirmLabel: 'Save Controls',
                    }, async () => {
                      if (!isCurrent()) return
                      try {
                        setAutonomyBusy(true)
                        await onSaveAutonomy(autonomyDraft, current?.version ?? reviewedVersion.current, ...(uncertain ? [true] : []))
                        setActiveEditor(null)
                        setAutonomySaved(true)
                      } catch (error) {
                        setUncertain(error.commandPending === true)
                        await conflict.rejected(error, current?.version ?? reviewedVersion.current)
                      }
                      finally { setAutonomyBusy(false) }
                    })
                  }} aria-busy={autonomyBusy}>{autonomyBusy ? <BusyLabel>Save</BusyLabel> : 'Save'}</button>}
                </div>
              ))}
            </div>

            <TrainerPermissions canGrant={canManageTrainerGrants(viewer)} loading={loading}
              value={activeEditor === 'autonomy' ? autonomyDraft : trainer.approvalNeeded}
              disabled={autonomyReadOnly || !isManager || activeEditor !== 'autonomy' || autonomyBusy || uncertain}
              onChange={patch => setAutonomyDraft(current => ({ ...current, ...patch }))} />
          </Panel>)}
      {tab === 'availability' && (
        <Panel className={activeEditor === 'availability' ? 'detail-surface editing-section' : 'detail-surface'}>
          {activeEditor === 'availability' ? (
            <TrainerAvailabilityEditor onDirtyChange={setNestedChanged} policy={policy} availability={trainer.availability} recovery={availabilityReview?.recovery}
              editable={canSetAvailability} saveDisabled={loading} authorityPending={authorityPending} currentVersion={trainer.version}
              trainerId={trainer.id} reviewedVersion={availabilityReview.version} readCurrent={readAfterRejection}
              onCancel={() => setActiveEditor(null)}
              onSave={async (blocks, retryOnly, version) => {
                await onSaveAvailability(blocks, ...(readOnly || demo ? [version] : []), ...(retryOnly ? [true] : []))
                setActiveEditor(null)
                setAvailabilitySaved(true)
              }} />
          ) : <>
            <div className="section-head">
              <h2>Approved Availability</h2>
              {canSetAvailability && <button data-action-size="edit"  type="button" className="text-action" disabled={loading || Boolean(activeEditor)} onClick={() => {
                const recovery = pendingTrainerSave?.('trainerAvailability')
                setAvailabilityReview({ recovery, version: recovery?.expectedVersion ?? profileVersion })
                setActiveEditor('availability')
              }}>Edit</button>}
            </div>
            <TrainerAvailabilityGrid availability={trainer.availability} loading={loading} />
          </>}
        </Panel>
      )}

      {isManager && tab === 'clients' && (
        <TrainerAssignedClients weeklyFrequencies={policy.weeklyFrequencies} trainer={trainer} clients={clients} sessions={sessions} onOpenClient={onOpenClient} loading={loading} />
      )}

      {deactivateOpen && <TrainerDeactivationDialog trainer={trainer} trainers={trainers} clients={clients} sessions={sessions}
        deactivateOpen setDeactivateOpen={setDeactivateOpen} onDeactivate={onDeactivate} />}
    </>
  )
}
