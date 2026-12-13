import { useEffect, useRef, useState } from 'react'
import { businessClock } from '../../app/clock.js'
import { sessionScheduleError } from '../../app/sessionRules.js'
import { sessionTimeChangeError } from '../../app/scheduleChanges.js'
import { useActionConfirmation } from '../../components/ActionConfirmationProvider.jsx'
import { createUuid } from '../../utils/uuid.js'

export default function useSessionSchedule({ session, policy, setActiveEditor, setDetailsError, setSaving, onBeginRequest, onBeginDetails, onSaveDetails, onRequestTimeChange, onRequestTrainerChange, onPreviewPostponement, onPostpone }) {
  const confirmAction = useActionConfirmation()
  const [detailsDraft, setDetailsDraft] = useState({
    date: session.date ?? '',
    from: session.from ?? '',
    to: session.to ?? '',
    trainerId: session.trainerId,
  })
  const [requestKind, setRequestKind] = useState(null)
  const review = useRef(null)
  const { date, from, to, trainerId } = detailsDraft
  const timeRequestDraft = { date, from, to }
  const timeChanged = date !== (session.date ?? '') || from !== (session.from ?? '') || to !== (session.to ?? '')
  const trainerChanged = trainerId !== session.trainerId
  const [postponement, setPostponement] = useState(null)
  const requestLock = useRef(false), uncertainRequest = useRef(false)
  const [requestUncertain, setRequestUncertain] = useState(false)
  const postponeLock = useRef(false)
  const postponementKey = useRef(null)
  const mounted = useRef(false)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])

  const openPostponement = async () => {
    if (postponeLock.current) return
    postponeLock.current = true; setSaving(true); setDetailsError('')
    try {
      const preview = await onPreviewPostponement()
      if (!mounted.current) return
      postponementKey.current = preview.requestKey ?? createUuid()
      setPostponement(preview); setRequestKind('postpone')
    } catch (error) { if (mounted.current) setDetailsError(error.message) }
    finally { postponeLock.current = false; if (mounted.current) setSaving(false) }
  }
  const submitPostponement = async () => {
    if (postponeLock.current || !postponement) return
    postponeLock.current = true; setSaving(true); setDetailsError('')
    try {
      await onPostpone(postponement.expected, postponementKey.current)
      if (mounted.current) { setRequestKind(null); setPostponement(null) }
    } catch (error) {
      if (mounted.current) setDetailsError(error.message)
    }
    finally { postponeLock.current = false; if (mounted.current) setSaving(false) }
  }

  useEffect(() => {
    if (requestLock.current || uncertainRequest.current) return
    setDetailsDraft({
      date: session.date ?? '',
      from: session.from ?? '',
      to: session.to ?? '',
      trainerId: session.trainerId,
    })
    setDetailsError('')
  }, [session.date, session.from, session.id, session.to, session.trainerId, setDetailsError])

  const clock = businessClock(new Date(), policy?.timeZone)
  const timeChangeError = sessionTimeChangeError(session, null, clock)
  const timeRequestError = sessionTimeChangeError(session, timeRequestDraft, clock)
  const checkTimeRequest = next => {
    const error = sessionTimeChangeError(session, next, businessClock(new Date(), policy?.timeZone))
    if (error) setDetailsError(error)
    return !error
  }
  const validSchedule = draft => !sessionScheduleError(draft)

  const beginDetails = async () => {
    setSaving(true); setDetailsError('')
    try {
      const draft = onBeginDetails ? await onBeginDetails() : null
      if (!mounted.current) return
      if (draft) setDetailsDraft(draft)
      setActiveEditor('details')
    } catch (error) { if (mounted.current) setDetailsError(error.message) }
    finally { if (mounted.current) setSaving(false) }
  }

  const saveDetails = async () => {
    if (!validSchedule(detailsDraft) || !detailsDraft.trainerId) {
      setDetailsError('Choose a valid date, start time, end time and trainer.')
      return
    }

    await confirmAction({
      title: 'Save session details?',
      message: 'This will update the session date, time and assigned trainer.',
      confirmLabel: 'Save Changes',
    }, async () => {
      setSaving(true)
      setDetailsError('')
      try {
        await onSaveDetails(detailsDraft)
        setActiveEditor(null)
      } catch (failure) {
        setDetailsError(failure.message || 'Could not complete this action. Try again.')
      } finally {
        setSaving(false)
      }
    })
  }

  const beginRequest = async () => {
    if (requestLock.current) return
    requestLock.current = true
    setSaving(true)
    setDetailsError('')
    try {
      let kind = timeChangeError ? 'trainer' : 'time'
      let viewed
      if (onBeginRequest) {
        try { viewed = await onBeginRequest(kind) }
        catch (error) {
          if (error.code !== 'SAVE_UNCERTAIN' && !(kind === 'time' && error.code === 'past_booking')) throw error
          kind = kind === 'time' ? 'trainer' : 'time'
          viewed = await onBeginRequest(kind)
        }
      }
      if (!mounted.current) return
      review.current = { kind, viewed }
      uncertainRequest.current = Boolean(viewed?.uncertain)
      setRequestUncertain(uncertainRequest.current)
      const original = { date: session.date ?? '', from: session.from ?? '', to: session.to ?? '', trainerId: session.trainerId }
      setDetailsDraft(!viewed?.uncertain ? original : kind === 'time'
        ? { ...original, ...viewed.draft }
        : { ...original, trainerId: viewed.draft.replacementTrainerId })
      setActiveEditor('details')
    } catch (error) { if (mounted.current) setDetailsError(error.message) }
    finally { requestLock.current = false; if (mounted.current) setSaving(false) }
  }

  // The service issues distinct, version-bound reviews for time and trainer.
  // A single Save must never perform two independent writes.
  const requestValid = timeChanged !== trainerChanged && (trainerChanged ? Boolean(trainerId) : !timeRequestError)
  const submitRequest = async () => {
    if (requestLock.current || (!requestUncertain && !requestValid)) return
    const kind = requestUncertain ? review.current.kind : trainerChanged ? 'trainer' : 'time'
    requestLock.current = true
    setDetailsError('')
    try {
      if (onBeginRequest && kind !== review.current.kind) {
        setSaving(true)
        const viewed = await onBeginRequest(kind)
        if (!mounted.current) return
        if (viewed.uncertain) throw new Error('Reopen Edit to check the original change.')
        if (kind === 'trainer' && !viewed.reviewed.trainers.some(item => item.id === trainerId)) throw new Error('The selected trainer is no longer available.')
        review.current = { kind, viewed }
        setSaving(false)
      }
      const reviewed = review.current.viewed?.reviewed
      const submit = async () => {
        if (!mounted.current) return
        if (!requestUncertain && kind === 'time' && !checkTimeRequest(timeRequestDraft)) return
        setSaving(true); setDetailsError('')
        try {
          if (kind === 'time') await onRequestTimeChange(timeRequestDraft, reviewed)
          else await onRequestTrainerChange(trainerId, reviewed)
          uncertainRequest.current = false
          if (mounted.current) { setRequestUncertain(false); setRequestKind(null); setActiveEditor(null) }
        } catch (failure) {
          uncertainRequest.current = Boolean(onBeginRequest) && !(failure.status >= 400 && failure.status < 500)
          if (mounted.current) {
            setRequestUncertain(uncertainRequest.current)
            setDetailsError(failure.message || 'Could not complete this action. Try again.')
          }
        }
      }
      if (requestUncertain) await submit()
      else {
        await confirmAction({
          busyLabel: 'Submitting',
          title: kind === 'time' ? 'Submit time-change request?' : 'Submit trainer-change request?',
          message: reviewed?.outcome === 'requested' ? 'The booking stays unchanged until approved.' :
            reviewed?.outcome === 'applied' ? 'This change applies immediately.' : 'Your permissions determine whether owner approval is required.',
          confirmLabel: 'Submit Request',
        }, submit)
      }
    } catch (error) { if (mounted.current) setDetailsError(error.message) }
    finally { requestLock.current = false; if (mounted.current) setSaving(false) }
  }

  return { beginRequest, requestUncertain, beginDetails, detailsDraft, setDetailsDraft, requestKind, setRequestKind,
    clock, timeChangeError, timeRequestError, timeChanged, trainerChanged, requestValid, saveDetails, submitRequest,
    postponement, openPostponement, submitPostponement }
}
