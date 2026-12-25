import CreateLabel from '../../components/CreateLabel.jsx'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import { canEditTrainerRates, canManageTrainerGrants } from '../../app/permissions.js'
import { useLayoutEffect, useEffect, useRef } from 'react'
import useCreationForm from '../../hooks/useCreationForm.js'
import Panel from '../../components/Panel.jsx'
import OnboardingReview from '../../components/OnboardingReview.jsx'
import { ONBOARDING_REVIEW_STEP, trainerReviewSections, firstIncompleteSection } from '../../app/onboardingReview.js'
import Field from '../../components/OnboardingField.jsx'
import AvailabilityEditor from '../../components/AvailabilityEditor.jsx'
import TrainerPermissions from './TrainerPermissions.jsx'
import { useActionConfirmation } from '../../components/ActionConfirmationProvider.jsx'
import { useEditGuard } from '../../components/EditGuardProvider.jsx'
import TrainerGeneralFields from './TrainerGeneralFields.jsx'
import { DAYS, availabilityBlockError } from '../../app/availability.js'
import { TRAINER_ONBOARDING_STEPS, createTrainerDraft, trainerCreationForRates, trainerStepErrors } from '../../app/trainerOnboarding.js'

export default function AddTrainerPage({ onName, viewer, policy, trainers, onCancel, onCreate, onCreated, recovery, realAuthentication = false }) {
  const rateAccess = canEditTrainerRates(viewer)
  const confirmation = useRef(null)
  useLayoutEffect(() => () => confirmation.current?.abort(), [rateAccess])
  const confirmAction = useActionConfirmation()
  const { activeEdit, setActiveEdit } = useEditGuard()
  const { form, update: updateCreation, setter } = useCreationForm(recovery, () => {
    const initialDraft = { ...createTrainerDraft(policy, { includeRates: rateAccess, owner: viewer.role === 'owner' }), ...(realAuthentication ? { requestId: crypto.randomUUID() } : {}) }
    return { initialDraft, draft: initialDraft, stepIndex: 0, returningToReview: false, selectedDays: [],
      from: policy.availability.from, to: policy.availability.to, errors: {}, saving: false, created: null, submitted: null, approvalSubmitted: false }
  })
  const creation = trainerCreationForRates(form, rateAccess, policy)
  useLayoutEffect(() => {
    if (creation !== form) updateCreation(creation)
  }, [creation, form, updateCreation])
  const includeRates = Object.hasOwn(creation.draft, 'rates')
  const creationSteps = TRAINER_ONBOARDING_STEPS.filter(step => step.key !== 'rates' || includeRates)
  const formSteps = [...creationSteps, ONBOARDING_REVIEW_STEP]
  const { initialDraft, draft, stepIndex, returningToReview, selectedDays, from, to, errors, saving, created, submitted, approvalSubmitted } = creation
  useEffect(()=>onName?.(draft.name.trim()),[onName,draft.name])
  const setDraft = setter('draft'), setStepIndex = setter('stepIndex'), setReturningToReview = setter('returningToReview')
  const setSelectedDays = setter('selectedDays'), setFrom = setter('from'), setTo = setter('to'), setErrors = setter('errors')
  const submissionPending = useRef(false)
  const navigationCompleted = useRef(false)
  const nextBlockId = useRef(1 + draft.availabilityBlocks.reduce((max, block) => Math.max(max, Number(block.id?.match(/^trainer-block-(\d+)$/)?.[1] ?? 0)), 0))
  const formRef = useRef(null)
  const headingRef = useRef(null)
  const previousIndex = useRef(0)
  const step = formSteps[stepIndex]
  const reviewing = step.key === 'review'
  const previous = formSteps[stepIndex - 1]
  const next = formSteps[stepIndex + 1]
  const dirty = JSON.stringify(draft) !== JSON.stringify(initialDraft) || selectedDays.length > 0 || from !== policy.availability.from || to !== policy.availability.to

  useLayoutEffect(() => {
    setActiveEdit(dirty && !created && !approvalSubmitted ? 'New trainer' : null)
    return () => setActiveEdit(null)
  }, [created, dirty, approvalSubmitted, setActiveEdit])

  useLayoutEffect(() => {
    if (!created || activeEdit || navigationCompleted.current) return
    navigationCompleted.current = true
    onCreated(created.id, created)
  }, [activeEdit, created, onCreated])

  useEffect(() => {
    if (previousIndex.current === stepIndex) return
    previousIndex.current = stepIndex
    headingRef.current?.focus({ preventScroll: true })
    headingRef.current?.scrollIntoView({ block: 'start' })
  }, [stepIndex])

  useEffect(() => {
    if (Object.keys(errors).length) formRef.current?.querySelector('[aria-invalid="true"]')?.focus()
  }, [errors])

  const update = patch => { setDraft(current => ({ ...current, ...patch })); setErrors({}) }
  const goTo = index => { setErrors({}); setStepIndex(index) }
  const addAvailability = () => {
    const block = { days: DAYS.filter(day => selectedDays.includes(day)), from, to }
    const error = availabilityBlockError(block, draft.availabilityBlocks, true)
    if (error) { setErrors({ availability: error }); return }
    update({ availabilityBlocks: [...draft.availabilityBlocks, { ...block, id: `trainer-block-${nextBlockId.current++}` }] })
    setSelectedDays([])
  }
  const resetAvailability = () => {
    setSelectedDays([])
    setFrom(policy.availability.from)
    setTo(policy.availability.to)
    update({ availabilityBlocks: [] })
  }

  const version = recovery?.version()
  const save = async original => {
    if (!updateCreation({ saving: true, submitted: realAuthentication ? original : null, errors: {} }, version)) return
    try {
      const result = await onCreate(original)
      updateCreation({ created: result, submitted: null, saving: false }, version)
    } catch (error) {
      if (error.code === 'APPROVAL_PENDING') {
        updateCreation({ saving: false, submitted: null, approvalSubmitted: true, errors: {} }, version)
        return
      }
      // A rejected receipt lookup cannot establish that the original invitation failed.
      const notSent = !submitted && error.commandPending === false
      const rejected = !original.receiptOnly && (notSent || (!error.commandPending && error.status >= 400 && error.status < 500))
      updateCreation({ saving: false, ...(rejected && { submitted: null }),
        errors: { save: error instanceof Error ? error.message : 'We couldn’t create the Trainer.' } }, version)
    }
  }
  const submit = async event => {
    event.preventDefault()
    if (submissionPending.current || saving || created) return
    if (submitted) {
      submissionPending.current = true
      try { await save(submitted) } finally { submissionPending.current = false }
      return
    }
    const validation = trainerStepErrors(draft, step.key)
    if (step.key === 'availability' && selectedDays.length) {
      validation.availability = 'Select Add Time to include these days before continuing.'
    }
    if (Object.keys(validation).length) { setErrors(validation); return }
    if (!returningToReview && next && next.key !== 'review') { goTo(stepIndex + 1); return }
    const invalid = firstIncompleteSection(draft, creationSteps, trainerStepErrors, selectedDays.length > 0)
    if (invalid) { goTo(invalid.index); setErrors(invalid.errors); return }
    if (!reviewing) {
      setReturningToReview(false)
      goTo(creationSteps.length)
      return
    }
    submissionPending.current = true
    try {
      confirmation.current = new AbortController()
      await confirmAction({ busyLabel: 'Creating', signal: confirmation.current.signal,
        title: `Create ${draft.name.trim()}?`,
        message: `Create this ${realAuthentication ? 'Trainer' : 'demo Trainer'}${includeRates ? '' : ' with default rates'}${realAuthentication ? ' and request a login invitation' : ' without sending an email'}?`,
        confirmLabel: 'Create Trainer',
      }, async () => {
        await save(structuredClone(draft))
      })
    } catch (error) {
      setErrors({ save: error instanceof Error ? error.message : 'We couldn’t create the Trainer.' })
    } finally {
      submissionPending.current = false
    }
  }

  const editReviewSection = key => {
    const index = creationSteps.findIndex(item => item.key === key)
    if (index < 0 || saving || submitted || submissionPending.current) return
    setReturningToReview(true)
    goTo(index)
  }

  if (approvalSubmitted) return <Panel><h1>Trainer request submitted</h1>
    <p role="status">Submitted for Owner approval. No Trainer account has been created yet. Owner approval will automatically request the login invitation.</p>
    <button data-action-size="creation" type="button" className="onboarding-button" onClick={onCancel}>Done</button>
  </Panel>

  return (
    <div className={`trainer-onboarding${dirty ? ' editing-section' : ''}`}>
      <div className="page-head compact-page-head">
        <div><h1>Add Trainer</h1>{stepIndex > 0 && <p className="onboarding-client-name">{draft.name}</p>}</div>

      </div>
      <form autoComplete="off" ref={formRef} noValidate onSubmit={submit} aria-label="Trainer creation">
        <Panel className={'create-card create-'+step.key}>
          <div className="section-head onboarding-step-head">
            <h2 ref={headingRef} tabIndex={-1}><svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={({
                general:'M3 21v-2a6 6 0 0 1 6-6h6a6 6 0 0 1 6 6v2M16 6a4 4 0 1 1-8 0a4 4 0 1 1 8 0',
                rates:'M3 7h17a1 1 0 0 1 1 1v12H3V6l14-3v4M21 12h-6v4h6',
                package:'M3 7l9-5 9 5v10l-9 5-9-5ZM3 7l9 5 9-5M12 12v10M7.5 4.5l9 5',
                availability:'M4 5h16a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1M7 3v4M17 3v4M3 10h18M8 14h.1M12 14h.1M16 14h.1M8 17h.1M12 17h.1',
                matching:'M3 19v-1a5 5 0 0 1 5-5h3a5 5 0 0 1 5 5v1M13 6a3.5 3.5 0 1 1-7 0a3.5 3.5 0 1 1 7 0M16 10l2 2 4-5',
                autonomy:'M12 2 4 5v7q0 6 8 10 8-4 8-10V5zM9 12l2 2 4-5',
                assessments:'M2 12h5l3-8 4 16 3-8h5',
              })[step.key]??'M4 3h16v18H4zM8 12l3 3 5-6'} /></svg>{step.title}</h2>
            <span className="onboarding-step-count" aria-label="Creation progress">Step {stepIndex + 1} of {formSteps.length}</span>
          </div>
          <div className="step-track" aria-hidden="true">{formSteps.map((item,n)=><i key={item.key} className={n<=stepIndex?'done':''}/>)}</div>
          <fieldset className="onboarding-step-body" disabled={saving || Boolean(submitted)}>
            <legend className="visually-hidden">{step.title}</legend>
            {step.key === 'general' && (
              <TrainerGeneralFields requireComplete draft={draft} errors={errors} policy={policy} trainers={trainers} onChange={update} />
            )}
            {step.key === 'rates' && (
              <div className="onboarding-grid">
                <Field label="Peak session rate (S$)" required error={errors.peak}>
                  <input autoComplete="off" aria-label="Peak session rate" type="number" min="0" step="0.01" value={draft.rates.peak} onChange={event => update({ rates: { ...draft.rates, peak: event.target.value } })} />
                </Field>
                <Field label="Off-peak session rate (S$)" required error={errors.offPeak}>
                  <input autoComplete="off" aria-label="Off-peak session rate" type="number" min="0" step="0.01" value={draft.rates.offPeak} onChange={event => update({ rates: { ...draft.rates, offPeak: event.target.value } })} />
                </Field>
              </div>
            )}
            {step.key === 'availability' && (
              <AvailabilityEditor blocks={draft.availabilityBlocks} selectedDays={selectedDays}
                from={from} to={to} error={errors.availability} listLabel="Trainer availability blocks"
                onToggleDay={day => { setSelectedDays(current => current.includes(day) ? current.filter(value => value !== day) : [...current, day]); setErrors({}) }}
                onFrom={value => { setFrom(value); setErrors({}) }} onTo={value => { setTo(value); setErrors({}) }}
                onAdd={addAvailability} onRemove={id => update({ availabilityBlocks: draft.availabilityBlocks.filter(block => block.id !== id) })}
                onReset={resetAvailability}
              />
            )}
            {step.key === 'autonomy' && (
              <div className="onboarding-availability">
                <TrainerPermissions canGrant={canManageTrainerGrants(viewer)} value={draft.approvalNeeded}
                  onChange={patch => update({ approvalNeeded: { ...draft.approvalNeeded, ...patch } })} />
              </div>
            )}
            {reviewing && <OnboardingReview sections={trainerReviewSections(draft, { includeRates })} onEdit={editReviewSection} />}
            {reviewing && <p className="helper">{draft.availabilityBlocks.length ? 'Pending until first sign-in' : 'Pending until first sign-in and availability'}</p>}
          </fieldset>
          {errors.save && <FailureFeedback error={errors.save} />}
          {Object.keys(errors).some(key => key !== 'save') && <p className="onboarding-error" role="alert">{Object.entries(errors).find(([key]) => key !== 'save')?.[1]}</p>}
          <div className="onboarding-step-actions">
            {!returningToReview && previous && <button data-action-size="creation" type="button" className="onboarding-button" disabled={saving || Boolean(submitted)} onClick={() => goTo(stepIndex - 1)} aria-label={`Back to ${previous.title}`}>Back</button>}
            <button data-action-size="creation" type="submit" className="onboarding-button primary" disabled={saving} aria-busy={saving} aria-label={saving || submitted || reviewing ? 'Create Trainer' : returningToReview ? 'Return to Review & Confirm' : `Continue to ${next.title}`}>
              {reviewing || submitted || saving ? <CreateLabel busy={saving} /> : returningToReview ? "Review & Confirm" : 'Continue'}
            </button>
          </div>
        </Panel>
      </form>
    </div>
  )
}
