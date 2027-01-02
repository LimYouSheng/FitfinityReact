import { quantity } from '../../utils/count.js'
import { useAccessNotice } from '../../components/NotificationProvider.jsx'
import { refusedEdit, unavailableReview, unsavedEdits } from '../../app/rejectedReview.js'
import { useClientDecision } from './useClientDecision.js'
import { hasPackagePermission } from '../../app/permissions.js'
import CreateLabel from '../../components/CreateLabel.jsx'
import usePackageChoices from './usePackageChoices.js'
import useReviewLifetime from '../../hooks/useReviewLifetime.js'
import BusyLabel, { ConfirmingWrite } from '../../components/BusyLabel.jsx'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import { businessClock } from '../../app/clock.js'
import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import useCreationForm from '../../hooks/useCreationForm.js'
import useClientMatches from './useClientMatches.js'
import SelectField from '../../components/SelectField.jsx'
import ClientPackageFields from './ClientPackageFields.jsx'
import { sessionDurationMinutes } from '../../app/sessionRules.js'
import { freeGymEligible } from '../../app/packages.js'
import { useContext, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import Panel from '../../components/Panel.jsx'
import ClientPackageReview from './ClientPackageReview.jsx'
import { ONBOARDING_REVIEW_STEP, clientReviewSections, firstIncompleteSection } from '../../app/onboardingReview.js'
import Field from '../../components/OnboardingField.jsx'
import ClientGeneralFields from './ClientGeneralFields.jsx'
import MatchingTimes from './MatchingTimes.jsx'
import AvailabilityEditor from '../../components/AvailabilityEditor.jsx'
import { availabilityBlockError, DEFAULT_SESSION_MINUTES, matchingChoice } from '../../app/availability.js'
import { useActionConfirmation } from '../../components/ActionConfirmationProvider.jsx'
import { useEditGuard } from '../../components/EditGuardProvider.jsx'
import {
  CLIENT_ONBOARDING_STEPS,
  addDays,
  DAYS,
  clientStepErrors,
  MAX_CLIENT_PREFERENCES,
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

// Only an outstanding purchase can enter retry-only mode. Client creation
// retains its separately confirmed input across daily verification.
function releaseSubmission(error, addingPackage) {
  if (!addingPackage && error.code === 'DAILY_MFA_REQUIRED') return {}
  if (!addingPackage && refusedEdit(error)) return { submitted: null, stepIndex: 0 }
  if (error.commandPending !== undefined) return error.commandPending ? {} : { submitted: null }
  return error.status >= 400 && error.status < 500 ? { submitted: null } : {}
}

const emptyDraft = policy => ({
  type: 'Individual',
  people: [emptyPerson(policy), emptyPerson(policy)],
  sessionsPerWeek: policy.weeklyFrequencies[0],
  startDate: '',
  remarks: '',
  clientPreferences: [],
  trainerId: '',
})

export default function ClientOnboardingForm({ editable: canEdit = true, onName, packageAllowed, loading = false, saveDisabled = false, user, packages: fallbackPackages, policy, today, trainers, sessions = [], clients = [], onCreate, onCreated, onStalePackage, packageDraft, submittedPackage = null, previewMatches, matchBody, recovery }) {
  const addingPackage = Boolean(packageDraft)
  const trainerCreation = user?.role === 'trainer'
  const steps = CLIENT_ONBOARDING_STEPS.filter(step => !addingPackage || step.key !== 'general')
  const formSteps = [...steps, ONBOARDING_REVIEW_STEP]
  const { activeEdit, setActiveEdit } = useEditGuard()
  const { form: creation, update: updateCreation, setter } = useCreationForm(recovery, () => {
    const retainedDurations = new Set(packageDraft?.fixedWeeklySchedule?.map(sessionDurationMinutes))
    const sessionMinutes = retainedDurations.size === 1 ? [...retainedDurations][0] : DEFAULT_SESSION_MINUTES
    const initialDraft = { ...emptyDraft(policy), sessionMinutes, packageId: fallbackPackages[0]?.id ?? '', ...packageDraft }
    return { initialDraft, draft: initialDraft, stepIndex: submittedPackage ? steps.length : 0, returningToReview: false, activePerson: 0,
      selectedDays: [], from: policy.availability.from, to: policy.availability.to,
      errors: {}, saving: false, created: null, submitted: submittedPackage }
  })
  const { initialDraft, draft, stepIndex, returningToReview, activePerson, selectedDays,
    from, to, errors, saving, created, submitted } = creation
  useClientDecision(onStalePackage && packageDraft, saving || submitted || created, onStalePackage)
  const step = formSteps[stepIndex]
  const reviewing = step.key === 'review'
  const mayIncludePackage = packageAllowed ?? hasPackagePermission(user, trainers)
  // Only an editable draft falls back to contact-only creation. Keep a final
  // review intact, including any open confirmation, until the API decides.
  const packageWithdrawn = !addingPackage && !mayIncludePackage && draft.includePackage && !submitted && !saving && !created
  const removedPackage = packageWithdrawn && !reviewing
  const editable = canEdit && !(packageWithdrawn && reviewing)
  // Keep the disabled footer in place behind the decision until it closes.
  const confirming = useContext(ConfirmingWrite)
  const showSubmit = editable || (canEdit && confirming)
  const pendingOnly = !addingPackage && !draft.includePackage
  useLayoutEffect(() => {
    if (!removedPackage || loading || saveDisabled) return
    const { type, people, remarks } = draft
    updateCreation({ draft: { ...initialDraft, type, people, remarks, includePackage: false },
      stepIndex: 0, returningToReview: false, activePerson: 0, selectedDays: [], errors: {},
      from: policy.availability.from, to: policy.availability.to })
  }, [removedPackage, loading, saveDisabled, draft, initialDraft, policy.availability, updateCreation])
  const titleName=draft.people.slice(0,draft.type==='Couple'?2:1).map(p=>p.name.trim()).filter(Boolean).join(' & ')
  useLayoutEffect(()=>onName?.(titleName),[titleName,onName])
  const choices = usePackageChoices(draft.packageId, fallbackPackages)
  const packages = choices.items
  const beginReview = useReviewLifetime(false, packageDraft?.clientId ?? user?.id)
  useEffect(() => {
    if (!pendingOnly && !draft.packageId && choices.defaultId && !addingPackage) updateCreation(current => ({ draft: { ...current.draft, packageId: choices.defaultId }, initialDraft: { ...current.initialDraft, packageId: choices.defaultId } }))
  }, [addingPackage, pendingOnly, draft.packageId, choices.defaultId, updateCreation])
  const setDraft = setter('draft'), setStepIndex = setter('stepIndex'), setReturningToReview = setter('returningToReview')
  const setActivePerson = setter('activePerson'), setSelectedDays = setter('selectedDays')
  const setFrom = setter('from'), setTo = setter('to'), setErrors = setter('errors')
  const submissionPending = useRef(false)
  const navigationCompleted = useRef(false)
  const stepHeading = useRef(null)
  const previousStepIndex = useRef(0)
  const formRef = useRef(null)
  const nextBlockId = useRef(1 + draft.clientPreferences.reduce((max, block) => Math.max(max, Number(block.id?.match(/^client-preference-(\d+)$/)?.[1] ?? 0)), 0))

  const currentMinimum = today ? addDays(today, 1) : draft.minimumStartDate || addDays(businessClock(new Date(), policy.timeZone).date, 1)
  const minimumStartDate = draft.minimumStartDate && draft.minimumStartDate > currentMinimum ? draft.minimumStartDate : currentMinimum
  const validateStep = (value, key) => ({ ...clientStepErrors({ ...value, minimumStartDate, packageDefinition: packages.find(item => item.id === value.packageId) }, key, { today }),
    ...(key === 'package' && !packages.some(item => item.id === value.packageId && item.status === 'active') ? { packageId: 'Choose an active PT package.' } : {}) })
  // A review can outlive its date or active template. A submitted request
  // must still be checked with the originally reviewed values.
  const pastPackageStep = !submitted && !saving && !created && ['availability', 'matching', 'review'].includes(step.key)
  const packageErrors = pastPackageStep ? validateStep(draft, 'package') : {}
  const checkingPackage = pastPackageStep && choices.pending && !choices.remote?.error
  const correction = packageErrors.startDate ? 'Edit date' : !checkingPackage && packageErrors.packageId ? 'Edit package' : ''
  // Back leaves the review voluntarily. The editable flow can then keep
  // the contact details without offering the withdrawn purchase.
  const backIndex = packageWithdrawn && reviewing ? 0 : stepIndex - 1
  const previousStep = formSteps[backIndex]
  const nextStep = formSteps[stepIndex + 1]
  const dirty = JSON.stringify(draft) !== JSON.stringify(initialDraft) || selectedDays.length > 0 || from !== policy.availability.from || to !== policy.availability.to

  useLayoutEffect(() => {
    setActiveEdit(dirty && !created ? (addingPackage ? 'New package' : 'New client') : null)
    return () => setActiveEdit(null)
  }, [addingPackage, created, dirty, setActiveEdit])

  // Navigation occurs on the render after the edit guard has been released,
  // not through a stale App callback captured before the asynchronous save.
  useLayoutEffect(() => {
    if (!created || activeEdit || navigationCompleted.current) return
    navigationCompleted.current = true
    onCreated(created.id, created)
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
    () => previewMatches ? [] : matchTrainers(trainerCreation ? trainers.filter(trainer => trainer.id === user.trainerId) : trainers, draft.clientPreferences, {
      ...draft, definition: selectedPack, sessions, clients, clientId: packageDraft?.clientId,
    }),
    [previewMatches, trainers, trainerCreation, user?.trainerId, draft, selectedPack, sessions, clients, packageDraft?.clientId],
  )
  // A pending exact lookup can retain this offer. Keep the existing match
  // until we know whether the package version actually changed.
  // Contact edits from Review leave the scheduling query intact. Leaving
  // for package or availability edits still requires a new match.
  const editingContacts = returningToReview && step.key === 'general'
  const remoteMatches = useClientMatches(previewMatches, { ...draft, packageVersion: selectedPack?.version }, trainers,
    !removedPackage && (editingContacts || step.key === 'matching' || reviewing) && !submitted && !created && Boolean(selectedPack) &&
    !correction && (!checkingPackage || choices.checking), matchBody)
  const visibleMatches = previewMatches ? remoteMatches.matches : localMatches
  const matchingBusy = saveDisabled || loading || (previewMatches && remoteMatches.loading)
  const matchingFailed = previewMatches && remoteMatches.error
  const retryMatching = () => {
    if (errors.save === matchingFailed) setErrors({})
    remoteMatches.retry()
  }
  const matchingBlocked = step.key === 'matching' && !submitted && (matchingBusy || matchingFailed || !visibleMatches.length)
  const stepBlocked = !editable || loading || saveDisabled || saving || (!submitted && !correction &&
    (matchingBlocked || checkingPackage || (step.key === 'package' && choices.pending) || (reviewing && remoteMatches.loading)))
  const selectedMatch = visibleMatches.find(result => result.trainer.id === draft.trainerId)
  const selectedTrainer = submitted ? { id: submitted.trainerId, name: submitted.trainerName } : selectedMatch?.trainer ?? null
  const choice = matchingChoice(selectedMatch, draft.matchChoice, draft.sessionMinutes)
  const fixedWeeklySchedule = submitted?.fixedWeeklySchedule ?? choice.schedule
  const completeDraft = submitted ?? { ...draft, packageVersion: selectedPack?.version, packageName: selectedPack?.name, packageDefinition: selectedPack, trainerId: selectedTrainer?.id ?? '', trainerName: selectedTrainer?.name, trainerVersion: selectedMatch?.trainerVersion ?? selectedTrainer?.version, fixedWeeklySchedule }

  // An open confirmation is valid only for the displayed client, package,
  // trainer and schedule. Never cancel an already submitted request here.
  const reviewScope = JSON.stringify(pendingOnly
    ? [user?.id, user?.trainerId, draft.type, draft.people, draft.remarks]
    : [user?.id, user?.trainerId, packageDraft?.clientId, draft, step.key,
    selectedPack?.id, selectedPack?.version, selectedPack?.name, selectedPack?.total, selectedPack?.validityDays,
    completeDraft.trainerId, completeDraft.trainerVersion, completeDraft.trainerName, fixedWeeklySchedule])
  // A catalogue refresh can temporarily remove the selected row and its
  // match. Compare the completed review with the original before resuming.
  const checking = loading || saveDisabled || checkingPackage || (reviewing && (choices.checking || remoteMatches.loading))
  const confirmAction = useActionConfirmation(undefined, checking)
  const notify = useAccessNotice()
  const pendingConfirmation = useRef(null)
  const confirmReview = async (options, commit) => {
    const review = { controller: new AbortController(), scope: reviewScope }
    pendingConfirmation.current = review
    try { return await confirmAction({ ...options, signal: review.controller.signal }, commit) }
    finally { if (pendingConfirmation.current === review) pendingConfirmation.current = null }
  }
  useLayoutEffect(() => {
    const review = pendingConfirmation.current
    if (!review || saving || submitted || created) return
    if (review.controller.signal.aborted) return
    if (correction || (!checking && (removedPackage || review.scope !== reviewScope))) {
      review.controller.abort()
      // Date and inactive template errors already explain the withdrawal.
      // A new match can replace the original trainer or leave no match.
      if (reviewing && !correction && !removedPackage) {
        notify?.({ tone: 'error', message: matchingFailed
          ? unavailableReview('package') : unsavedEdits('The package details changed') })
      }
    }
  }, [reviewScope, checking, correction, removedPackage, saving, submitted, created, reviewing, matchingFailed, notify])

  useEffect(() => {
    if (!previewMatches || remoteMatches.loading || remoteMatches.error || submitted || !['matching', 'review'].includes(step.key)) return
    if (visibleMatches.length && !visibleMatches.some(match => match.trainer.id === draft.trainerId)) {
      // Matching may finish just before a user chooses. Recheck the live draft
      // inside the update so an older effect cannot overwrite that selection.
      updateCreation(current => visibleMatches.some(match => match.trainer.id === current.draft.trainerId)
        ? {} : { draft: { ...current.draft, trainerId: visibleMatches[0].trainer.id, fixedWeeklySchedule: undefined, matchChoice: undefined } })
    }
  }, [previewMatches, remoteMatches.loading, remoteMatches.error, submitted, step.key, visibleMatches, draft.trainerId, updateCreation])

  const update = (patch, invalidateMatching = false) => {
    if (Object.hasOwn(patch, 'packageId') || Object.hasOwn(patch, 'startDate')) patch = { ...patch, matchChoice: undefined }
    setDraft(current => ({ ...current, ...patch, ...(invalidateMatching ? { trainerId: '', fixedWeeklySchedule: undefined, matchChoice: undefined } : {}) }))
    setErrors({})
  }



  const goToStep = index => {
    if (!previewMatches && formSteps[index].key === 'matching') {
      setDraft(current => {
        const trainerId = defaultMatchingTrainer(visibleMatches, current.clientPreferences, current.sessionsPerWeek, current.trainerId)
        if (!trainerId || trainerId === current.trainerId) return current
        return { ...current, trainerId, fixedWeeklySchedule: undefined, matchChoice: undefined }
      })
    }
    setErrors({})
    setStepIndex(index)
  }

  const addPreference = () => {
    const days = DAYS.filter(day => selectedDays.includes(day))
    const error = draft.clientPreferences.length >= MAX_CLIENT_PREFERENCES ? 'Add up to 100 availability blocks.'
      : availabilityBlockError({ days, from, to }, draft.clientPreferences)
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
    if (stepBlocked) { event.preventDefault(); return }
    const isCurrent = beginReview()
    event.preventDefault()
    if (submissionPending.current || created) return
    if (submitted) {
      submissionPending.current = true
      const version = recovery?.version()
      updateCreation({ saving: true, errors: {} }, version)
      try {
        const result = addingPackage ? await onCreate(submitted, true) : await onCreate(submitted)
        updateCreation({ created: result, submitted: null, saving: false }, version)
      } catch (error) {
        updateCreation({ saving: false, errors: { save: error.message }, ...releaseSubmission(error, addingPackage) }, version)
      } finally { submissionPending.current = false }
      return
    }
    if (correction) {
      setStepIndex(formSteps.findIndex(item => item.key === 'package'))
      setErrors(packageErrors)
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
    if (!pendingOnly && step.key === 'general' && draft.people.slice(0, draft.type === 'Couple' ? 2 : 1).some(person => !person.email?.trim())) {
      const accepted = await confirmReview({ title: 'Continue without email?', message: 'Clients without an email will not receive a welcome email or package-credit updates until an email is provided. Past emails will not be sent.', confirmLabel: 'Continue' })
      if (!accepted || !isCurrent()) return
    }
    if (pendingOnly) {
      const input = { ...draft, pendingOnly: true, trainerId: trainerCreation ? user.trainerId : null, fixedWeeklySchedule: [], clientPreferences: [] }
      const version = recovery?.version()
      submissionPending.current = true
      try {
        const people = draft.people.slice(0, draft.type === 'Couple' ? 2 : 1)
        const missingEmail = people.some(person => !person.email?.trim())
        await confirmReview({
          title: `Create ${people.map(person => person.name.trim()).join(' & ')}?`,
          message: missingEmail ? 'Create without a package and skip welcome and package-credit emails for anyone without an email address?' : 'Create this client without a package?',
          confirmLabel: 'Create Client', busyLabel: 'Creating',
        }, async () => {
          if (!isCurrent() || !updateCreation({ saving: true, submitted: previewMatches ? structuredClone(input) : null }, version)) return
          const result = await onCreate(input)
          updateCreation({ created: result, submitted: null, saving: false }, version)
        })
      } catch (error) {
        updateCreation({ saving: false, errors: { save: error.message }, ...releaseSubmission(error, addingPackage) }, version)
      } finally { submissionPending.current = false }
      return
    }
    if (!returningToReview && nextStep && nextStep.key !== 'review') {
      goToStep(stepIndex + 1)
      return
    }
    const invalid = firstIncompleteSection(completeDraft, steps, validateStep, selectedDays.length > 0)
    if (invalid) {
      goToStep(invalid.index)
      // The matching step chooses a fresh default on entry. Do not carry an
      // error computed against the old schedule into the new selection.
      if (steps[invalid.index].key !== 'matching') setErrors(invalid.errors)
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
      await confirmReview({ busyLabel: addingPackage ? 'Adding' : 'Creating',
        title: addingPackage ? `Add package for ${packageDraft.clientName}?` : `Create ${displayName}?`,
        message: `Assign ${selectedTrainer.name} and create ${quantity(selectedPack.total, 'session')} with ${selectedPack.validityDays}-day validity${freeGymEligible(draft.sessionsPerWeek, policy.freeGymMinimumFrequency) ? ' and gym membership' : ''}?`,
        confirmLabel: addingPackage ? 'Add Package' : 'Create Client',
      }, async () => {
        if (!isCurrent()) return
        if (!updateCreation({ saving: true, submitted: previewMatches ? structuredClone(completeDraft) : null }, creationVersion)) return
        const result = await onCreate(completeDraft)
        updateCreation({ created: result, submitted: null, saving: false }, creationVersion)
      })
    } catch (error) {
      updateCreation({ saving: false, errors: { save: error instanceof Error ? error.message : 'We couldn’t create the client.' }, ...releaseSubmission(error, addingPackage) }, creationVersion)
    } finally {
      submissionPending.current = false
    }
  }

  const editReviewSection = key => {
    const index = steps.findIndex(item => item.key === key)
    if (index < 0 || saving || submitted || submissionPending.current) return
    setReturningToReview(true)
    if (key === 'general') setActivePerson(0)
    goToStep(index)
  }


  return (
    <div className={`client-onboarding${dirty ? ' editing-section' : ''}`}>
      {!addingPackage && <div className="page-head compact-page-head">
        <div><h1>{addingPackage ? 'Add Package' : 'Add Client'}</h1>{stepIndex > 0 && <p className="onboarding-client-name">{draft.people.slice(0, draft.type === 'Couple' ? 2 : 1).map(person => person.name).join(' & ')}</p>}</div>

      </div>}
      <form autoComplete="off" ref={formRef} noValidate onSubmit={handleSubmit} aria-label={addingPackage ? 'Add package' : 'Client creation'}>
        <Panel className={'create-card create-'+step.key}>
          <div className="section-head onboarding-step-head">
            <h2 ref={stepHeading} tabIndex={-1}><svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={({
                general:'M3 21v-2a6 6 0 0 1 6-6h6a6 6 0 0 1 6 6v2M16 6a4 4 0 1 1-8 0a4 4 0 1 1 8 0',
                rates:'M3 7h17a1 1 0 0 1 1 1v12H3V6l14-3v4M21 12h-6v4h6',
                package:'M3 7l9-5 9 5v10l-9 5-9-5ZM3 7l9 5 9-5M12 12v10M7.5 4.5l9 5',
                availability:'M4 5h16a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1M7 3v4M17 3v4M3 10h18M8 14h.1M12 14h.1M16 14h.1M8 17h.1M12 17h.1',
                matching:'M3 19v-1a5 5 0 0 1 5-5h3a5 5 0 0 1 5 5v1M13 6a3.5 3.5 0 1 1-7 0a3.5 3.5 0 1 1 7 0M16 10l2 2 4-5',
                autonomy:'M12 2 4 5v7q0 6 8 10 8-4 8-10V5zM9 12l2 2 4-5',
              })[step.key]??'M4 3h16v18H4zM8 12l3 3 5-6'} /></svg>{step.title}</h2>
            <span className="onboarding-step-count" aria-label="Creation progress">Step {stepIndex + 1} of {pendingOnly ? 1 : formSteps.length}</span>
          </div>
          <div className="step-track" aria-hidden="true">{(pendingOnly ? formSteps.slice(0, 1) : formSteps).map((item,n)=><i key={item.key} className={n<=stepIndex?'done':''}/>)}</div>
          <fieldset className="onboarding-step-body" disabled={!editable || loading || saveDisabled || saving || Boolean(submitted) || (reviewing && checkingPackage)}>
            <legend className="visually-hidden">{step.title}</legend>

            {step.key === 'general' && (
              <ClientGeneralFields draft={draft} errors={errors} activePerson={activePerson} setActivePerson={setActivePerson} onChange={update} />
            )}

            {step.key === 'package' && (
              <ClientPackageFields loading={loading} packagePending={choices.pending} packages={packages} packageChoices={choices.remote} policy={policy} draft={{ ...draft, packageId: selectedPack?.id ?? '', minimumStartDate }} errors={errors} onChange={patch => update(patch, Object.hasOwn(patch, 'sessionsPerWeek'))} />
            )}

            {step.key === 'availability' && <>
              <Field label="Session length (minutes)" required={!mixedSavedLengths} error={errors.sessionMinutes}>
                <input autoComplete="off" aria-label="Session length (minutes)" type="number" min="1" max="1439" step="1"
                  placeholder={mixedSavedLengths ? 'Use saved lengths' : undefined}
                  value={mixedSavedLengths ? '' : draft.sessionMinutes ?? DEFAULT_SESSION_MINUTES}
                  onChange={event => update({ sessionMinutes: event.target.value === '' ? '' : Number(event.target.value) }, true)} />
              </Field>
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

            {checkingPackage && !reviewing && !correction && <LoadingIndicator label="Checking selected package…" />}
            {step.key === 'matching' && !correction && !checkingPackage && (
              <div className="onboarding-matching">
                <Field label="Matched trainer" required error={errors.trainerId}>
                  <SelectField aria-label="Matched trainer" value={selectedTrainer?.id ?? ''}
                    disabled={!visibleMatches.length} onChange={event => update({ trainerId: event.target.value, fixedWeeklySchedule: undefined, matchChoice: undefined })}>
                    <option value="">{matchingBusy ? 'Checking…' : matchingFailed ? 'Unavailable' : visibleMatches.length ? 'Choose a trainer' : 'No matching trainers'}</option>
                    {visibleMatches.map(result => <option key={result.trainer.id} value={result.trainer.id}>{result.trainer.name}</option>)}
                  </SelectField>
                </Field>
                {previewMatches && remoteMatches.loading && <LoadingIndicator label="Checking trainer availability…" />}
                {matchingFailed && <FailureFeedback error={matchingFailed} onRecover={retryMatching} reading />}
                {!visibleMatches.length && !matchingBusy && !matchingFailed && <p className="onboarding-hint" role="status">No active trainer is free for every session on these days and times. Go back to adjust the availability date, session length, or times.</p>}
                {visibleMatches.length > 0 && (
                  <>
                    {selectedMatch && <MatchingTimes choice={choice} duration={draft.sessionMinutes}
                      onChange={matchChoice => update({ matchChoice })} />}
                    <p className="onboarding-hint">{selectedPack && quantity(selectedPack.total, 'session')} · {selectedPack?.validityDays}-day validity</p>
                  </>
                )}
              </div>
            )}
            {reviewing && !correction && (checkingPackage || completeDraft.packageDefinition) && <ClientPackageReview
              key={JSON.stringify([user?.id, user?.role, user?.trainerId, packageDraft?.clientId, draft.packageId])}
              sections={checkingPackage ? null : clientReviewSections(completeDraft, selectedTrainer, policy).filter(section => steps.some(step => step.key === section.key))}
              onEdit={editReviewSection} />}
          </fieldset>
          {(step.key === 'package' || pastPackageStep) && choices.remote?.error &&
            <FailureFeedback error={choices.remote.error} onRecover={choices.remote.retry} reading retained />}
          {reviewing && matchingFailed && <FailureFeedback error={matchingFailed} onRecover={retryMatching} reading retained />}
          {errors.save && <FailureFeedback error={errors.save} />}
          {correction
            ? <p className="onboarding-error" role="alert">{packageErrors.startDate ? `The “Available from” date is no longer valid. ${packageErrors.startDate}` : packageErrors.packageId}</p>
            : Object.keys(errors).some(key => key !== 'save') && <p className="onboarding-error" role="alert">{Object.entries(errors).find(([key]) => key !== 'save')?.[1]}</p>}
          <div className="onboarding-step-actions">
            {!addingPackage && mayIncludePackage && step.key === 'general' && !returningToReview && <label className="include-package">
              <input type="checkbox" checked={Boolean(draft.includePackage)} disabled={saveDisabled || saving || !!submitted} onChange={event => update({ includePackage: event.target.checked })} /> Add package now
            </label>}
            {canEdit && (!submitted || saving) && (!returningToReview || step.key === 'matching') && previousStep && <button data-action-size="creation" type="button" className="onboarding-button" disabled={confirming || loading || saveDisabled || saving} onClick={() => goToStep(backIndex)} aria-label={`Back to ${previousStep.title}`}>Back</button>}
            {showSubmit && <button data-action-size="creation" type="submit" className="onboarding-button primary" disabled={Boolean(stepBlocked)} aria-busy={saving}
              aria-label={correction || (saving ? (addingPackage ? 'Saving' : 'Create Client') : pendingOnly ? 'Create Client' : reviewing ? (addingPackage ? 'Add Package' : 'Create Client') : returningToReview ? 'Return to Review & Confirm' : `Continue to ${nextStep.title}`)}>
              {correction || (saving && addingPackage ? <BusyLabel>Add Package</BusyLabel> : pendingOnly || reviewing || saving ? (addingPackage ? <span className="create-label">Add Package</span> : <CreateLabel busy={saving} />) : returningToReview ? "Review & Confirm" : 'Continue')}
            </button>}
          </div>
        </Panel>
      </form>
    </div>
  )
}
