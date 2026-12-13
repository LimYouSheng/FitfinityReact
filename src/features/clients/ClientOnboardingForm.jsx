import usePackageChoices from './usePackageChoices.js'
import useReviewLifetime from '../../hooks/useReviewLifetime.js'
import SavingLabel from '../../components/SavingLabel.jsx'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import { businessClock } from '../../app/clock.js'
import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import useCreationForm from '../../hooks/useCreationForm.js'
import useClientMatches from './useClientMatches.js'
import SelectField from '../../components/SelectField.jsx'
import ClientPackageFields from './ClientPackageFields.jsx'
import { sessionDurationMinutes } from '../../app/sessionRules.js'
import { freeGymEligible } from '../../app/packages.js'
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import Panel from '../../components/Panel.jsx'
import OnboardingReview from '../../components/OnboardingReview.jsx'
import { ONBOARDING_REVIEW_STEP, clientReviewSections, firstIncompleteSection } from '../../app/onboardingReview.js'
import Field from '../../components/OnboardingField.jsx'
import ClientAssessments, { AssessmentDialog } from './ClientAssessments.jsx'
import { assessmentForm } from '../../app/assessmentForms.js'
import ClientGeneralFields from './ClientGeneralFields.jsx'
import AvailabilityEditor from '../../components/AvailabilityEditor.jsx'
import { availabilityBlockError, DEFAULT_SESSION_MINUTES } from '../../app/availability.js'
import { useActionConfirmation } from '../../components/ActionConfirmationProvider.jsx'
import { useEditGuard } from '../../components/EditGuardProvider.jsx'
import {
  CLIENT_ONBOARDING_STEPS,
  addDays,
  DAYS,
  clientStepErrors,
  defaultMatchingTrainer,
  matchTrainers,
} from '../../app/clientOnboarding.js'

const emptyPerson = policy => ({
  name: '',
  phone: { countryCode: policy.defaultCountryCode, number: '' },
  email: '',
  birthday: '',
  gender: '',
  emergencyContact: { name: '', relationship: policy.defaultRelationship, countryCode: policy.defaultCountryCode, number: '' },
  healthNotes: '',
  assessments: {},
})

const emptyDraft = policy => ({
  type: 'Individual',
  people: [emptyPerson(policy), emptyPerson(policy)],
  sessionsPerWeek: policy.weeklyFrequencies[0],
  startDate: '',
  genderPreference: 'No gender preference',
  remarks: '',
  clientPreferences: [],
  trainerId: '',
})

export default function ClientOnboardingForm({ loading = false, saveDisabled = false, user, packages: fallbackPackages, policy, today, trainers, sessions = [], clients = [], onCancel, onCreate, onCreated, packageDraft, previewMatches, matchBody, recovery }) {
  const addingPackage = Boolean(packageDraft)
  const trainerCreation = user?.role === 'trainer'
  const steps = addingPackage ? CLIENT_ONBOARDING_STEPS.filter(step => !['general', 'assessments'].includes(step.key)) : CLIENT_ONBOARDING_STEPS.filter(step => !trainerCreation || step.key !== 'assessments')
  const formSteps = [...steps, ONBOARDING_REVIEW_STEP]
  const confirmAction = useActionConfirmation()
  const { activeEdit, setActiveEdit } = useEditGuard()
  const { form: creation, update: updateCreation, setter } = useCreationForm(recovery, () => {
    const retainedDurations = new Set(packageDraft?.fixedWeeklySchedule?.map(sessionDurationMinutes))
    const sessionMinutes = retainedDurations.size === 1 ? [...retainedDurations][0] : DEFAULT_SESSION_MINUTES
    const initialDraft = { ...emptyDraft(policy), sessionMinutes, packageId: fallbackPackages[0]?.id ?? '', ...packageDraft }
    return { initialDraft, draft: initialDraft, stepIndex: 0, returningToReview: false, activePerson: 0,
      reviewAssessment: null, selectedDays: [], from: policy.availability.from, to: policy.availability.to,
      errors: {}, saving: false, created: null, submitted: null }
  })
  const { initialDraft, draft, stepIndex, returningToReview, activePerson, reviewAssessment, selectedDays,
    from, to, errors, saving, created, submitted } = creation
  const choices = usePackageChoices(draft.packageId, fallbackPackages)
  const packages = choices.items
  const beginReview = useReviewLifetime(saveDisabled || loading || choices.pending)
  useEffect(() => {
    if (!draft.packageId && choices.defaultId) updateCreation(current => ({ draft: { ...current.draft, packageId: choices.defaultId }, initialDraft: { ...current.initialDraft, packageId: choices.defaultId } }))
  }, [draft.packageId, choices.defaultId, updateCreation])
  const setDraft = setter('draft'), setStepIndex = setter('stepIndex'), setReturningToReview = setter('returningToReview')
  const setActivePerson = setter('activePerson'), setReviewAssessment = setter('reviewAssessment'), setSelectedDays = setter('selectedDays')
  const setFrom = setter('from'), setTo = setter('to'), setErrors = setter('errors')
  const submissionPending = useRef(false)
  const navigationCompleted = useRef(false)
  const stepHeading = useRef(null)
  const previousStepIndex = useRef(0)
  const formRef = useRef(null)
  const nextBlockId = useRef(1 + draft.clientPreferences.reduce((max, block) => Math.max(max, Number(block.id?.match(/^client-preference-(\d+)$/)?.[1] ?? 0)), 0))

  const currentMinimum = today ? addDays(today, 1) : draft.minimumStartDate || addDays(businessClock(new Date(), policy.timeZone).date, 1)
  const minimumStartDate = draft.minimumStartDate && draft.minimumStartDate > currentMinimum ? draft.minimumStartDate : currentMinimum
  const validateStep = (value, key) => ({ ...clientStepErrors({ ...value, minimumStartDate }, key),
    ...(key === 'package' && !packages.some(item => item.id === value.packageId && item.status === 'active') ? { packageId: 'Choose an active PT package.' } : {}) })
  const step = formSteps[stepIndex]
  const reviewing = step.key === 'review'
  const reviewPerson = reviewAssessment && draft.people[reviewAssessment.personIndex]
  const reviewRecord = reviewPerson?.assessments?.[reviewAssessment.formId]
  const previousStep = formSteps[stepIndex - 1]
  const nextStep = formSteps[stepIndex + 1]
  const dirty = JSON.stringify(draft) !== JSON.stringify(initialDraft) || selectedDays.length > 0 || from !== policy.availability.from || to !== policy.availability.to

  useLayoutEffect(() => {
    setActiveEdit(dirty && !created ? (addingPackage ? 'New package' : 'New client') : null)
    return () => setActiveEdit(null)
  }, [addingPackage, created, dirty, setActiveEdit])

  // Navigation occurs on the render after the edit guard has been released,
  // not through a stale App callback captured before the asynchronous save.
  useEffect(() => {
    if (!created || activeEdit || navigationCompleted.current) return
    navigationCompleted.current = true
    onCreated(created.id)
  }, [activeEdit, created, onCreated])

  useEffect(() => {
    if (previousStepIndex.current === stepIndex) return
    previousStepIndex.current = stepIndex
    stepHeading.current?.focus({ preventScroll: true })
    stepHeading.current?.scrollIntoView({ block: 'start' })
  }, [stepIndex])

  useEffect(() => {
    if (!Object.keys(errors).length) return
    formRef.current?.querySelector('[aria-invalid="true"]')?.focus()
  }, [activePerson, errors])

  const mixedSavedLengths = new Set(draft.fixedWeeklySchedule?.map(sessionDurationMinutes)).size > 1
  const selectedPack = packages.find(item => item.id === draft.packageId)
  const localMatches = useMemo(
    () => previewMatches ? [] : matchTrainers(trainerCreation ? trainers.filter(trainer => trainer.id === user.trainerId) : trainers, draft.clientPreferences, draft.genderPreference, {
      ...draft, definition: selectedPack, sessions, clients, clientId: packageDraft?.clientId,
    }),
    [previewMatches, trainers, trainerCreation, user?.trainerId, draft, selectedPack, sessions, clients, packageDraft?.clientId],
  )
  const remoteMatches = useClientMatches(previewMatches, { ...draft, packageVersion: selectedPack?.version }, trainers,
    ['matching', 'review'].includes(step.key) && !submitted && !created && Boolean(selectedPack) && !validateStep(draft, 'package').startDate, matchBody)
  const visibleMatches = previewMatches ? remoteMatches.matches : localMatches
  const selectedMatch = visibleMatches.find(result => result.trainer.id === draft.trainerId)
  const selectedTrainer = submitted ? { id: submitted.trainerId, name: submitted.trainerName } : selectedMatch?.trainer ?? null
  const fixedWeeklySchedule = submitted?.fixedWeeklySchedule ?? selectedMatch?.schedule ?? []
  const completeDraft = submitted ?? { ...draft, packageVersion: selectedPack?.version, packageName: selectedPack?.name, packageDefinition: selectedPack, trainerId: selectedTrainer?.id ?? '', trainerName: selectedTrainer?.name, trainerVersion: selectedMatch?.trainerVersion ?? selectedTrainer?.version, fixedWeeklySchedule }

  useEffect(() => {
    if (!previewMatches || remoteMatches.loading || remoteMatches.error || submitted || !['matching', 'review'].includes(step.key)) return
    if (visibleMatches.length && !visibleMatches.some(match => match.trainer.id === draft.trainerId)) {
      // Matching may finish just before a user chooses. Recheck the live draft
      // inside the update so an older effect cannot overwrite that selection.
      updateCreation(current => visibleMatches.some(match => match.trainer.id === current.draft.trainerId)
        ? {} : { draft: { ...current.draft, trainerId: visibleMatches[0].trainer.id, fixedWeeklySchedule: undefined } })
    }
  }, [previewMatches, remoteMatches.loading, remoteMatches.error, submitted, step.key, visibleMatches, draft.trainerId, updateCreation])

  const update = (patch, invalidateMatching = false) => {
    setDraft(current => ({ ...current, ...patch, ...(invalidateMatching ? { trainerId: '', fixedWeeklySchedule: undefined } : {}) }))
    setErrors({})
  }



  const goToStep = index => {
    if (!previewMatches && formSteps[index].key === 'matching') {
      setDraft(current => {
        const trainerId = defaultMatchingTrainer(visibleMatches, current.clientPreferences, current.sessionsPerWeek, current.trainerId)
        if (!trainerId || trainerId === current.trainerId) return current
        return { ...current, trainerId, fixedWeeklySchedule: undefined }
      })
    }
    setErrors({})
    setStepIndex(index)
  }

  const addPreference = () => {
    const days = DAYS.filter(day => selectedDays.includes(day))
    const error = availabilityBlockError({ days, from, to }, draft.clientPreferences)
    if (error) {
      setErrors({ availability: error })
      return
    }
    update({ clientPreferences: [...draft.clientPreferences, { id: `client-preference-${nextBlockId.current++}`, days, from, to }] }, true)
    setSelectedDays([])
  }

  const resetAvailability = () => {
    setSelectedDays([])
    setFrom(policy.availability.from)
    setTo(policy.availability.to)
    update({ clientPreferences: [] }, true)
  }

  const handleSubmit = async event => {
    if (loading || saveDisabled || ((step.key === 'package' || reviewing) && choices.pending)) { event.preventDefault(); return }
    const isCurrent = beginReview()
    event.preventDefault()
    if (submissionPending.current || saving || created) return
    if (submitted) {
      submissionPending.current = true
      const version = recovery?.version()
      updateCreation({ saving: true, errors: {} }, version)
      try {
        const result = await onCreate(submitted)
        updateCreation({ created: result, submitted: null, saving: false }, version)
      } catch (error) {
        updateCreation({ saving: false, errors: { save: error.message }, ...((error.status >= 400 && error.status < 500) ? { submitted: null } : {}) }, version)
      } finally { submissionPending.current = false }
      return
    }
    const startDateError = validateStep(draft, 'package').startDate
    if (['availability', 'matching', 'review'].includes(step.key) && startDateError) {
      setStepIndex(formSteps.findIndex(item => item.key === 'package'))
      setErrors({ startDate: startDateError })
      return
    }
    if (previewMatches && ['matching', 'review'].includes(step.key) && (remoteMatches.loading || remoteMatches.error)) {
      setErrors({ save: remoteMatches.error || 'Wait for trainer matching to finish.' })
      return
    }
    const validation = validateStep(completeDraft, step.key)
    if (step.key === 'availability' && selectedDays.length) {
      validation.availability = 'Select Add Time to include these days before continuing.'
    }
    if (Object.keys(validation).length) {
      setErrors(validation)
      const personError = Object.keys(validation).find(key => key.startsWith('people.'))
      if (personError) setActivePerson(Number(personError.split('.')[1]))
      return
    }
    if (step.key === 'general' && draft.people.slice(0, draft.type === 'Couple' ? 2 : 1).some(person => !person.email?.trim())) {
      const accepted = await confirmAction({ title: 'Continue without email?', message: 'Clients without an email will not receive a welcome email or package-credit updates until an email is provided. Past emails will not be sent.', confirmLabel: 'Continue' })
      if (!accepted || !isCurrent()) return
    }
    if (!returningToReview && nextStep && nextStep.key !== 'review') {
      goToStep(stepIndex + 1)
      return
    }
    const invalid = firstIncompleteSection(completeDraft, steps, validateStep, selectedDays.length > 0)
    if (invalid) {
      goToStep(invalid.index)
      setErrors(invalid.errors)
      const personError = Object.keys(invalid.errors).find(key => key.startsWith('people.'))
      if (personError) setActivePerson(Number(personError.split('.')[1]))
      return
    }
    if (!reviewing) {
      setReturningToReview(false)
      goToStep(steps.length)
      return
    }

    submissionPending.current = true
    const creationVersion = recovery?.version()
    try {
      const displayName = (draft.type === 'Couple' ? draft.people : draft.people.slice(0, 1)).map(person => person.name.trim()).join(' & ')
      await confirmAction({ busyLabel: addingPackage ? 'Adding' : 'Creating',
        title: addingPackage ? `Add package for ${packageDraft.clientName}?` : `Create ${displayName}?`,
        message: `${selectedTrainer.name} will be assigned. ${selectedPack.total} sessions will be created with ${selectedPack.validityDays}-day validity. ${freeGymEligible(draft.sessionsPerWeek, policy.freeGymMinimumFrequency) ? 'Free gym package included.' : ''}`,
        confirmLabel: addingPackage ? 'Add Package' : 'Create Client',
      }, async () => {
        if (!isCurrent()) return
        if (!updateCreation({ saving: true, submitted: previewMatches ? structuredClone(completeDraft) : null }, creationVersion)) return
        const result = await onCreate(completeDraft)
        updateCreation({ created: result, submitted: null, saving: false }, creationVersion)
      })
    } catch (error) {
      updateCreation({ saving: false, errors: { save: error instanceof Error ? error.message : 'Client creation failed. Please try again.' }, ...((error.status >= 400 && error.status < 500) ? { submitted: null } : {}) }, creationVersion)
    } finally {
      submissionPending.current = false
    }
  }

  const editReviewSection = key => {
    const index = steps.findIndex(item => item.key === key)
    if (index < 0 || saving || submitted || submissionPending.current) return
    setReturningToReview(true)
    if (key === 'general' || key === 'assessments') setActivePerson(0)
    goToStep(index)
  }


  return (
    <div className={`client-onboarding${dirty ? ' editing-section' : ''}`}>
      {!addingPackage && <div className="page-head compact-page-head">
        <div><span className="eyebrow">Operations</span><h1>{addingPackage ? 'Add Package' : 'Add Client'}</h1>{stepIndex > 0 && <p className="onboarding-client-name">{draft.people.slice(0, draft.type === 'Couple' ? 2 : 1).map(person => person.name).join(' & ')}</p>}</div>
        <button data-action-size="creation" type="button" className="onboarding-button" disabled={loading || saveDisabled || saving} onClick={onCancel}>Cancel</button>
      </div>}
      <form autoComplete="off" ref={formRef} noValidate onSubmit={handleSubmit} aria-label={addingPackage ? 'Add package' : 'Client creation'}>
        <Panel>
          <div className="section-head onboarding-step-head">
            <h2 ref={stepHeading} tabIndex={-1}>{step.title}</h2>
            <span className="onboarding-step-count" aria-label="Creation progress">Step {stepIndex + 1} of {formSteps.length}</span>
          </div>
          <fieldset className="onboarding-step-body" disabled={loading || saveDisabled || saving || Boolean(submitted)}>
            <legend className="visually-hidden">{step.title}</legend>

            {step.key === 'general' && (
              <ClientGeneralFields draft={draft} errors={errors} activePerson={activePerson} setActivePerson={setActivePerson} onChange={update} />
            )}

            {step.key === 'assessments' && <ClientAssessments assessor={user?.name} timeZone={policy.timeZone} people={draft.people.slice(0, draft.type === 'Couple' ? 2 : 1)}
              activePerson={activePerson} setActivePerson={setActivePerson} onChange={people => update({ people: draft.people.map((person, index) => people[index] ?? person) })} />}

            {step.key === 'package' && (
              <ClientPackageFields loading={loading} packagePending={choices.pending} packages={packages} packageChoices={choices.remote} policy={policy} draft={{ ...draft, minimumStartDate }} errors={errors} onChange={patch => update(patch, Object.hasOwn(patch, 'sessionsPerWeek') || Object.hasOwn(patch, 'genderPreference'))} />
            )}

            {step.key === 'availability' && <>
              <Field label="Session length (minutes)" required={!mixedSavedLengths} error={errors.sessionMinutes}>
                <input autoComplete="off" aria-label="Session length (minutes)" type="number" min="1" max="1439" step="1"
                  placeholder={mixedSavedLengths ? 'Use saved lengths' : undefined}
                  value={mixedSavedLengths ? '' : draft.sessionMinutes ?? DEFAULT_SESSION_MINUTES}
                  onChange={event => update({ sessionMinutes: event.target.value === '' ? '' : Number(event.target.value) }, true)} />
              </Field>
              {draft.fixedWeeklySchedule?.length > 0 && <p className="onboarding-hint">Your saved weekly times are selected. Enter a different length or change availability to find a new schedule.</p>}
              <AvailabilityEditor blocks={draft.clientPreferences} selectedDays={selectedDays}
                from={from} to={to} error={errors.availability} listLabel="Client availability blocks"
                onToggleDay={day => { setSelectedDays(current => current.includes(day) ? current.filter(value => value !== day) : [...current, day]); setErrors({}) }}
                onFrom={value => { setFrom(value); setErrors({}) }}
                onTo={value => { setTo(value); setErrors({}) }}
                onAdd={addPreference}
                onRemove={id => update({ clientPreferences: draft.clientPreferences.filter(block => block.id !== id) }, true)}
                onReset={resetAvailability}
              />
            </>}

            {step.key === 'matching' && (
              <div className="onboarding-matching">
                <Field label="Matched trainer" required error={errors.trainerId}>
                  <SelectField aria-label="Matched trainer" value={selectedTrainer?.id ?? ''}
                    disabled={!visibleMatches.length} onChange={event => update({ trainerId: event.target.value, fixedWeeklySchedule: undefined })}>
                    <option value="">{visibleMatches.length ? 'Choose a trainer' : 'No matching trainers'}</option>
                    {visibleMatches.map(result => <option key={result.trainer.id} value={result.trainer.id}>{result.trainer.name}</option>)}
                  </SelectField>
                </Field>
                {previewMatches && remoteMatches.loading && <LoadingIndicator label="Checking trainer availability…" />}
                {previewMatches && remoteMatches.error && <FailureFeedback error={remoteMatches.error} onRecover={() => remoteMatches.retry()} reading />}
                {!visibleMatches.length && !remoteMatches.loading && !remoteMatches.error && <p className="onboarding-hint" role="status">No active trainer is free for every session on these days and times. Go back to adjust the start date, session length, availability or preference.</p>}
                {visibleMatches.length > 0 && (
                  <>
                    <div className="onboarding-schedule-preview" aria-label="Fixed Weekly Schedule">
                      <strong>Fixed Weekly Schedule</strong>
                      {fixedWeeklySchedule.map(slot => <div key={slot.id}><span>{slot.day}</span><b>{slot.from}–{slot.to}</b></div>)}
                      {fixedWeeklySchedule.length < draft.sessionsPerWeek && <p className="onboarding-hint">This trainer needs {draft.sessionsPerWeek} matching weekly {draft.sessionsPerWeek === 1 ? 'day' : 'days'}. Choose another trainer or adjust availability.</p>}
                    </div>
                    <p className="onboarding-hint">{selectedPack?.total} sessions · {selectedPack?.validityDays}-day validity</p>
                  </>
                )}
              </div>
            )}
            {reviewing && <OnboardingReview sections={clientReviewSections(completeDraft, selectedTrainer, policy).filter(section => (!addingPackage || !['general', 'assessments'].includes(section.key)) && (!trainerCreation || section.key !== 'assessments'))}
              onEdit={editReviewSection} onOpen={item => { if (!saving && !submissionPending.current) setReviewAssessment(item) }} />}
            {reviewing && reviewRecord?.status === 'filled' && <AssessmentDialog
              key={`${reviewAssessment.personIndex}-${reviewAssessment.formId}`} definition={assessmentForm(reviewAssessment.formId)}
              person={reviewPerson} record={reviewRecord} readOnly onClose={() => setReviewAssessment(null)} />}
          </fieldset>
          {errors.save && <FailureFeedback error={errors.save} />}
          {Object.keys(errors).some(key => key !== 'save') && <p className="onboarding-error" role="alert">{Object.entries(errors).find(([key]) => key !== 'save')?.[1]}</p>}
          <div className="onboarding-step-actions">
            {!submitted && !returningToReview && previousStep && <button data-action-size="creation" type="button" className="onboarding-button" disabled={loading || saveDisabled || saving} onClick={() => goToStep(stepIndex - 1)} aria-label={`Back to ${previousStep.title}`}>Back</button>}
            <button data-action-size="creation" type="submit" className="onboarding-button primary" disabled={loading || saveDisabled || saving || ((step.key === 'package' || reviewing) && choices.pending)} aria-label={saving ? 'Saving' : submitted ? (addingPackage ? 'Check Package Addition' : 'Check Client Creation') : reviewing ? (addingPackage ? 'Add Package' : 'Create Client') : returningToReview ? 'Return to Review & Confirm' : `Continue to ${nextStep.title}`}>
              {saving ? <SavingLabel /> : submitted ? (addingPackage ? "Check Package" : "Check Client") : reviewing ? (addingPackage ? 'Add Package' : 'Create Client') : returningToReview ? "Review & Confirm" : 'Continue'}
            </button>
          </div>
        </Panel>
      </form>
    </div>
  )
}
