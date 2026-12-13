import { DeactivateMenuItem } from '../../components/LifecycleAction.jsx'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import useReviewLifetime from '../../hooks/useReviewLifetime.js'
import TrainerReactivationButton from './TrainerReactivationButton.jsx'
import TrainerAssignedClients from './TrainerAssignedClients.jsx'
import TrainerDeactivationDialog from './TrainerDeactivationDialog.jsx'
import TrainerAvailabilityGrid from './TrainerAvailabilityGrid.jsx'
import { managesOperations, canViewTrainerRates, canEditTrainerRates } from '../../app/permissions.js'
import TrainerGeneralFields from './TrainerGeneralFields.jsx'
import ProfileEmailEditor from '../account/ProfileEmailEditor.jsx'
import { trainerProfileDraft, trainerStepErrors } from '../../app/trainerOnboarding.js'
import { phoneDraft, phoneText } from '../../app/contact.js'
import usePageState from '../../hooks/usePageState.js'
import TrainerAvailabilityEditor from './TrainerAvailabilityEditor.jsx'
import { useEffect, useRef, useState } from 'react'
import { APPROVAL_FIELDS } from '../../app/constants.js'
import ApprovalSetting from '../../components/ApprovalSetting.jsx'
import Panel from '../../components/Panel.jsx'
import StatusBadge from '../../components/StatusBadge.jsx'
import ProfileAvatar from '../../components/ProfileAvatar.jsx'
import ProfileNavigation from '../../components/ProfileNavigation.jsx'
import { useActionConfirmation } from '../../components/ActionConfirmationProvider.jsx'
import { useEditGuard } from '../../components/EditGuardProvider.jsx'
import { formatDate } from '../../utils/date.js'
import ApiTrainerDeactivationButton from './ApiTrainerDeactivationButton.jsx'

export default function TrainerProfilePage({
  loading = false,
  authorityPending = false,
  policy,
  readOnly = false,
  availabilityReadOnly = readOnly,
  onAvailabilitySaved,
  autonomyReadOnly = readOnly,
  ratesReadOnly = readOnly,
  generalReadOnly = readOnly,
  reactivationReadOnly = readOnly,
  deactivationWorkflow,
  onReviewReactivation,
  onGeneralSaved,
  emailVerification,
  onRatesSaved,
  onAutonomySaved,
  activityAvailable = true,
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
  const confirmAction = useActionConfirmation()
  const beginReview = useReviewLifetime(loading || authorityPending, `${trainer.id}/${generalReadOnly}/${ratesReadOnly}/${autonomyReadOnly}`)
  const { guardNavigation, setActiveEdit } = useEditGuard()
  const canEditRates = canEditTrainerRates(viewer)
  const isManager = managesOperations(viewer)
  const [savedTab, setTab] = usePageState(`trainer.${trainer.id}.${viewer.role}.tab`, 'overview')
  const tab = !activityAvailable && savedTab === 'activity' ? 'overview' : savedTab
  const [activeEditor, setActiveEditor] = useState(null)
  const [generalDraft, setGeneralDraft] = useState(() => trainerProfileDraft(trainer, policy))
  const [generalErrors, setGeneralErrors] = useState({})
  const generalFields = useRef(null)
  const availabilityVersion = useRef(null)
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


  const draftTrainerId = useRef(trainer.id)
  useEffect(() => {
    const changed = draftTrainerId.current !== trainer.id
    if (changed || !activeEditor) {
      setGeneralDraft(trainerProfileDraft(trainer, policy))
      setRatesDraft(trainer.rates)
      setAutonomyDraft(trainer.approvalNeeded)
    }
    if (changed) setActiveEditor(null)
    draftTrainerId.current = trainer.id
  }, [activeEditor, trainer, policy])

  useEffect(() => {
    const label = ({ general: 'Trainer information', email: 'Trainer email', rates: 'Trainer rates', autonomy: 'Autonomy controls', availability: 'Trainer availability' })[activeEditor] ?? null
    setActiveEdit(label)
    return () => setActiveEdit(null)
  }, [activeEditor, setActiveEdit])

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

  const supervised = Object.values(trainer.approvalNeeded).filter(Boolean).length
  useEffect(() => {
    if (!generalSaved || activeEditor) return
    setGeneralSaved(false)
    onGeneralSaved?.()
  }, [generalSaved, activeEditor, onGeneralSaved])
  const saveGeneral = async () => {
    if (generalReadOnly || !isManager || generalBusy || loading || authorityPending) return
    const isCurrent = beginReview()
    const errors = trainerStepErrors(generalDraft, 'general', { requireComplete: false })
    if (Object.keys(errors).length) { setGeneralErrors(errors); return }
    const confirmed = await confirmAction({
      title: 'Save trainer information?',
      message: 'This will update the trainer’s contact, profile and qualification details.',
      confirmLabel: 'Save Changes',
    })
    if (!confirmed || !isCurrent()) return
    try {
      setGeneralBusy(true)
      await onUpdate({
        name: generalDraft.name,
        phone: readOnly ? generalDraft.phone : phoneText(generalDraft.phone),
        ...(!readOnly ? { email: generalDraft.email } : {}),
        birthday: generalDraft.birthday,
        gender: generalDraft.gender,
        trainerType: generalDraft.trainerType,
        qualifications: generalDraft.qualifications,
        publicProfile: generalDraft.publicProfile,
      }, ...(readOnly ? [generalVersion.current] : []))
      setActiveEditor(null)
      setGeneralSaved(true)
    } catch (error) { setGeneralErrors({ save: error.message || 'Trainer information could not be saved.' }) }
    finally { setGeneralBusy(false) }
  }

  useEffect(() => {
    if (Object.keys(generalErrors).length) generalFields.current?.querySelector('[aria-invalid="true"]')?.focus()
  }, [generalErrors])

  const saveRates = async () => {
    if (ratesReadOnly || !canEditRates || ratesBusy || loading || authorityPending) return
    const isCurrent = beginReview()
    const errors = trainerStepErrors({ rates: ratesDraft }, 'rates')
    if (Object.keys(errors).length) { setRatesErrors(errors); return }
    setRatesErrors({})
    const confirmed = await confirmAction({
      title: 'Save trainer rates?',
      message: 'This will replace the trainer’s current peak and off-peak session rates.',
      confirmLabel: 'Save Rates',
    })
    if (!confirmed || !isCurrent()) return
    try {
      setRatesBusy(true)
      await onUpdate({
        rates: {
          peak: Number(ratesDraft.peak),
          offPeak: Number(ratesDraft.offPeak),
        },
      }, rateVersion.current)
      setActiveEditor(null)
      setRatesSaved(true)
    } catch { /* The action banner reports failure; keep the draft open. */ }
    finally { setRatesBusy(false) }
  }

  return (
    <>
      <div className="page-head profile-identity-card">
        <div className="profile-identity-main">
          <ProfileAvatar name={trainer.name} />

          <div>
            <span className="eyebrow">Trainer</span>
            <h1>{loading ? <LoadingIndicator label="Loading trainer name…" /> : trainer.name}</h1>
          </div>
        </div>

        <div className="profile-card-statuses" aria-label="Trainer status">
          <StatusBadge className="profile-autonomy-badge" tone={loading ? 'neutral' : trainer.status === 'inactive' ? 'amber' : supervised ? 'amber' : 'green'}>
            {loading ? <LoadingIndicator label="Loading approval controls…" /> : trainer.status === 'inactive'
              ? 'Inactive'
              : supervised
                ? `${supervised} approval controls`
                : 'Fully autonomous'}
          </StatusBadge>

          <StatusBadge tone={loading ? 'neutral' : trainer.status === 'inactive' ? 'amber' : 'green'}>
            {loading ? <LoadingIndicator label="Loading trainer status…" /> : trainer.status === 'inactive' ? 'Inactive' : 'Active'}
          </StatusBadge>
        </div>
      </div>

      <ProfileNavigation
        items={[
          ['overview', 'Overview'],
          ['availability', 'Availability'],
          ...(isManager ? [['clients', 'Assigned Clients']] : []),
          ...(activityAvailable ? [['activity', 'Monthly Activity']] : []),
        ]}
        activeKey={tab}
        onSelect={key => guardNavigation(() => {
          setActiveEditor(null)
          setTab(key)
        })}
      >

          {deactivationWorkflow && isManager && trainer.status !== 'inactive' && <ApiTrainerDeactivationButton trainer={trainer} workflow={deactivationWorkflow} disabled={loading || authorityPending || Boolean(activeEditor)} onEditing={editing => setActiveEditor(editing ? 'deactivation' : null)} />}
          {!readOnly && isManager && trainer.status !== 'inactive' && (
            <DeactivateMenuItem label="Deactivate Trainer" disabled={loading || authorityPending || Boolean(activeEditor)} onClick={() => setDeactivateOpen(true)} />
          )}

          {!reactivationReadOnly && isManager && trainer.status === 'inactive' && (
            <TrainerReactivationButton trainer={trainer} disabled={loading || authorityPending || Boolean(activeEditor)} onReview={onReviewReactivation} onReactivate={onReactivate} />
          )}
      </ProfileNavigation>

      {tab === 'overview' && (
        <div className="profile-overview-stack">
          <Panel className={['general', 'email'].includes(activeEditor) ? 'editing-section' : ''}>
            <div className="section-head">
              <div><h2>General Information</h2></div>
              {!generalReadOnly && isManager && (activeEditor !== 'general' ? (
                <button data-action-size="edit" type="button" className="text-action" disabled={loading || authorityPending || Boolean(activeEditor)} onClick={() => { generalVersion.current = trainer.version; setGeneralErrors({}); setActiveEditor('general') }}>Edit</button>
              ) : (
                <div className="exercise-edit-actions">
                  <button data-action-size="form" type="button" className="secondary-button" disabled={generalBusy || authorityPending} onClick={() => {
                    setGeneralDraft(trainerProfileDraft(trainer, policy))
                    setActiveEditor(null)
                  }}>Cancel</button>
                  <button data-action-size="form" type="button" className="primary-button" disabled={generalBusy || authorityPending} onClick={saveGeneral}>Save</button>
                </div>
              ))}
            </div>

            {activeEditor === 'general' && <fieldset ref={generalFields} className="onboarding-step-body" disabled={generalBusy || authorityPending}>
              <TrainerGeneralFields draft={generalDraft} errors={generalErrors} policy={policy} trainers={trainers} emailReadOnly={readOnly}
                onChange={patch => { setGeneralDraft(current => ({ ...current, ...patch })); setGeneralErrors({}) }} />
              {generalErrors.save && <FailureFeedback error={generalErrors.save} />}
            </fieldset>}
            <div className="info-list profile-info-grid" hidden={activeEditor === 'general'}>
              {[
                ['Trainer name', 'name'], ['Mobile Number', 'phone'], ['Email', 'email'], ['Birthday', 'birthday'],
                ['Gender', 'gender'], ['Trainer type', 'trainerType'], ['Qualifications', 'qualifications'], ['Public profile', 'publicProfile'],
              ].map(([label, key]) => key === 'email' && emailVerification && (isManager || emailVerification.self)
                ? <section key={key} className="info-row profile-email-row" aria-label="Trainer login email">
                  <span>{label}</span>
                  <ProfileEmailEditor {...emailVerification} trainer={trainer} recordLoading={loading} saveDisabled={authorityPending} editing={activeEditor === 'email'} disabled={loading || authorityPending || Boolean(activeEditor)} onEdit={() => setActiveEditor('email')} onClose={() => setActiveEditor(null)} />
                </section>
                : <div className="info-row" key={key}><span>{label}</span>
                <strong>{loading ? <LoadingIndicator label={`Loading ${label.toLowerCase()}…`} /> : key === 'birthday' ? formatDate(trainer[key]) : key === 'phone' ? phoneText(phoneDraft(trainer.phone, policy.defaultCountryCode)) : trainer[key]}</strong>
              </div>)}
            </div>
          </Panel>

          {canViewTrainerRates(viewer) && <Panel className={activeEditor === 'rates' ? 'editing-section' : ''}>
            <div className="section-head">
              <h2>Training & Rates</h2>

              {!ratesReadOnly && canEditRates && (activeEditor !== 'rates' ? (
                <button data-action-size="edit" type="button" className="text-action" disabled={loading || authorityPending || Boolean(activeEditor)} onClick={() => { rateVersion.current = trainer.version; setRatesErrors({}); setActiveEditor('rates') }}>Edit</button>
              ) : (
                <div className="exercise-edit-actions">
                  <button data-action-size="form"
                    type="button"
                    className="secondary-button"
                    disabled={ratesBusy || authorityPending}
                    onClick={() => {
                      setRatesDraft(trainer.rates)
                      setActiveEditor(null)
                    }}
                  >
                    Cancel
                  </button>
                  <button data-action-size="form" type="button" className="primary-button" disabled={ratesBusy || authorityPending} onClick={saveRates}>Save</button>
                </div>
              ))}
            </div>

            <div className="info-list">
              <div className="info-row">
                <span>Peak rate</span>
                {activeEditor === 'rates'
                  ? (
                    <input autoComplete="off"
                      aria-label="Peak rate"
                      disabled={ratesBusy || authorityPending}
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
                      disabled={ratesBusy || authorityPending}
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

          <Panel className={activeEditor === 'autonomy' ? 'editing-section' : ''}>
            <div className="section-head">
              <div>
                <h2>Owner Approval Needed</h2>
              </div>

              {!autonomyReadOnly && isManager && (activeEditor !== 'autonomy' ? (
                <button data-action-size="edit" type="button" className="text-action" disabled={loading || authorityPending || Boolean(activeEditor)} onClick={() => { reviewedVersion.current = trainer.version; setActiveEditor('autonomy') }}>Edit</button>
              ) : (
                <div className="exercise-edit-actions">
                  <button data-action-size="form" type="button" className="secondary-button" disabled={autonomyBusy || authorityPending} onClick={() => {
                    if (autonomyBusy) return
                    setAutonomyDraft(trainer.approvalNeeded)
                    setActiveEditor(null)
                  }}>Cancel</button>
                  <button data-action-size="form" type="button" className="primary-button" disabled={autonomyBusy || authorityPending} onClick={async () => {
                    if (autonomyReadOnly || !isManager || autonomyBusy || loading || authorityPending) return
                    const isCurrent = beginReview()
                    const confirmed = await confirmAction({
                      title: 'Save autonomy controls?',
                      message: 'This will change which trainer actions require owner approval.',
                      confirmLabel: 'Save Controls',
                    })
                    if (!confirmed || !isCurrent()) return
                    try {
                      setAutonomyBusy(true)
                      await onSaveAutonomy(autonomyDraft, reviewedVersion.current)
                      setActiveEditor(null)
                      setAutonomySaved(true)
                    } catch { /* The action banner reports failure; keep the draft open. */ }
                    finally { setAutonomyBusy(false) }
                  }}>Save</button>
                </div>
              ))}
            </div>

            <div className="approval-grid">
              {APPROVAL_FIELDS.map(([field, label]) => (
                <ApprovalSetting
                  key={field}
                  loading={loading}
                  label={label}
                  checked={(activeEditor === 'autonomy' ? autonomyDraft : trainer.approvalNeeded)[field]}
                  disabled={autonomyReadOnly || !isManager || activeEditor !== 'autonomy' || autonomyBusy || (field === 'addClient' && viewer.role !== 'owner')}
                  onChange={checked => setAutonomyDraft(current => ({ ...current, [field]: checked }))}
                />
              ))}
            </div>
          </Panel>
        </div>
      )}

      {tab === 'availability' && (
        <Panel className={activeEditor === 'availability' ? 'editing-section' : ''}>
          {activeEditor === 'availability' ? (
            <TrainerAvailabilityEditor policy={policy} availability={trainer.availability} approvalNeeded={trainer.approvalNeeded?.availability !== false} saveDisabled={authorityPending}
              onCancel={() => setActiveEditor(null)}
              onSave={async blocks => {
                await onSaveAvailability(blocks, ...(readOnly ? [availabilityVersion.current] : []))
                setActiveEditor(null)
                setAvailabilitySaved(true)
              }} />
          ) : <>
            <div className="section-head">
              <h2>Approved Availability</h2>
              {!availabilityReadOnly && !isManager && viewer.trainerId === trainer.id && trainer.status === 'active' && <button data-action-size={trainer.approvalNeeded?.availability !== false ? 'schedule' : 'edit'} type="button" className="text-action" disabled={loading || authorityPending || Boolean(activeEditor)} onClick={() => { availabilityVersion.current = trainer.version; setActiveEditor('availability') }}>{trainer.approvalNeeded?.availability !== false ? 'Request Change' : 'Edit'}</button>}
            </div>
            <TrainerAvailabilityGrid availability={trainer.availability} loading={loading} />
          </>}
        </Panel>
      )}

      {isManager && tab === 'clients' && (
        <TrainerAssignedClients trainer={trainer} clients={clients} sessions={sessions} onOpenClient={onOpenClient} loading={loading} />
      )}

      {tab === 'activity' && (
        <Panel className="trainer-monthly-activity">
          <div className="section-head"><h2>Monthly Activity</h2></div>
          <div className="trainer-activity-month">
            <span>Reporting month</span>
            <strong>{trainer.monthlyActivity.month ?? 'September 2026'}</strong>
          </div>
          <div className="stats-grid four">
            <Panel><span>Completed Sessions</span><strong>{trainer.monthlyActivity.sessions}</strong></Panel>
            <Panel><span>Training Hours</span><strong>{trainer.monthlyActivity.hours}</strong></Panel>
            <Panel><span>Peak Sessions</span><strong>{trainer.monthlyActivity.peak}</strong></Panel>
            <Panel><span>Off-Peak Sessions</span><strong>{trainer.monthlyActivity.offPeak}</strong></Panel>
          </div>
        </Panel>
      )}

      <TrainerDeactivationDialog trainer={trainer} trainers={trainers} clients={clients} sessions={sessions}
        deactivateOpen={deactivateOpen} setDeactivateOpen={setDeactivateOpen} onDeactivate={onDeactivate} />
    </>
  )
}
