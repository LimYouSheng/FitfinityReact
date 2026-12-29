import { bookingHoursError } from '../../app/openingHours.js'
import { rejectedReview } from '../../app/rejectedReview.js'
import useOpeningReview from '../../hooks/useOpeningReview.js'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { businessClock } from '../../app/clock.js'
import { isOpenSession, sessionScheduleError } from '../../app/sessionRules.js'
import { sessionTimeChangeError } from '../../app/scheduleChanges.js'
import useSessionDecision from './useSessionDecision.js'
import { createUuid } from '../../utils/uuid.js'

export default function useSessionSchedule({ session, checkedSession, onRetirePostponement, reviewChanged, policy, setActiveEditor, setDetailsError, setSaving, onBeginRequest, onLoadTrainers, bookingRecovery, requestRecovery, onSaveDetails, onRequestTimeChange, onRequestTrainerChange, onPreviewPostponement, onPostpone }) {
  const confirmAction = useSessionDecision(reviewChanged && !bookingRecovery && !requestRecovery, setDetailsError)
  const [editableDetails, setDetailsDraft] = useState({
    date: session.date ?? '',
    from: session.from ?? '',
    to: session.to ?? '',
    trainerId: session.trainerId,
  })
  // An unresolved command owns both the disabled fields and the retry.
  // Refreshes of the ordinary editor cannot replace its reviewed values.
  const detailsDraft = bookingRecovery ?? editableDetails
  const [requestKind, setRequestKind] = useState(null)
  const review = useRef(null)
  const { date, from, to, trainerId } = detailsDraft
  const timeRequestDraft = { date, from, to }
  const timeChanged = date !== (session.date ?? '') || from !== (session.from ?? '') || to !== (session.to ?? '')
  const trainerChanged = trainerId !== session.trainerId
  const [postponement, setPostponement] = useState(null)
  const requestLock = useRef(false), uncertainRequest = useRef(false)
  const [requestUncertain, setRequestUncertain] = useState(false)
  const opening = useOpeningReview(false, session.id)
  const postponeLock = useRef(false)
  const postponementKey = useRef(null)
  const mounted = useRef(false)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])

  useLayoutEffect(() => {
    const slot = postponement?.changes?.find(change => change.sessionId === session.id)?.before
    if (!slot || !checkedSession || requestKind !== 'postpone' || postponeLock.current || postponement.uncertain) return
    if (checkedSession.version <= postponement.reviewed?.version ||
        ['date', 'from', 'to'].every(field => slot[field] === checkedSession[field])) return
    setRequestKind(null)
    setPostponement(null)
    postponementKey.current = null
    setDetailsError('The booking changed before you confirmed the postponement.')
    onRetirePostponement?.()
  }, [checkedSession, session.id, postponement, requestKind, onRetirePostponement, setDetailsError])

  const openPostponement = async () => {
    if (postponeLock.current || opening.pending) return
    setPostponement(null); setRequestKind('postpone'); setDetailsError('')
    try {
      const preview = await opening.read(onPreviewPostponement)
      if (!mounted.current || !preview) return
      postponementKey.current = preview.requestKey ?? createUuid()
      setPostponement(preview)
    } catch (error) {
      if (mounted.current) { setRequestKind(null); setDetailsError(error.message) }
    }
  }
  const submitPostponement = async () => {
    if (postponeLock.current || !postponement) return
    postponeLock.current = true; setSaving(true); setDetailsError('')
    try {
      await onPostpone(postponement.expected, postponementKey.current)
      if (mounted.current) { setRequestKind(null); setPostponement(null) }
    } catch (error) {
      if (mounted.current && error.commandPending) setPostponement(previous => ({ ...previous, uncertain: true }))
      if (mounted.current && rejectedReview(error)) {
        setRequestKind(null)
        setPostponement(null)
        postponementKey.current = null
      }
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
    // A competing time change can arrive with the rejection it explains.
    // Leave feedback to the action that owns it.
  }, [session.date, session.from, session.id, session.to, session.trainerId])

  const clock = businessClock(new Date(), policy?.timeZone)
  const timeChangeError = sessionTimeChangeError(session, null, clock)
  const hoursError = timeChanged && !sessionScheduleError(detailsDraft) ? bookingHoursError(detailsDraft) : ''
  const timeRequestError = sessionTimeChangeError(session, timeRequestDraft, clock) || hoursError || null
  const checkTimeRequest = next => {
    const error = sessionTimeChangeError(session, next, businessClock(new Date(), policy?.timeZone))
    if (error) setDetailsError(error)
    return !error
  }

  const choices = useOpeningReview(false, session.id)
  const [trainerReview, setTrainerReview] = useState(null)
  const eligible = trainerReview?.reviewed.trainers
  // Keep the selected name in the draft without reusing rejected evidence.
  const retireChoices = () => {
    review.current = null
    setTrainerReview(previous => previous && { ...previous, rejected: true })
  }
  const loadTrainers = async () => {
    if (!onLoadTrainers || choices.pending || (eligible && !trainerReview.rejected)) return
    try {
      const options = await choices.read(onLoadTrainers)
      if (options) setTrainerReview(options)
    } catch (error) { setDetailsError(error.message) }
  }
  const openEditor = () => {
    const initial = { date: session.date ?? '', from: session.from ?? '', to: session.to ?? '', trainerId: session.trainerId }
    setTrainerReview(null)
    setDetailsDraft(initial)
    setDetailsError('')
    setActiveEditor('details')
    return initial
  }
  const beginDetails = () => {
    openEditor()
    if (bookingRecovery) setDetailsDraft(bookingRecovery)
  }

  const saveDetails = async () => {
    if (sessionScheduleError(detailsDraft) || !detailsDraft.trainerId) {
      setDetailsError('Choose a valid date, start time, end time and trainer.')
      return
    }

    if (!bookingRecovery && hoursError) return setDetailsError(hoursError)
    if (!bookingRecovery && isOpenSession(session) && !checkTimeRequest(timeRequestDraft)) return

    await confirmAction({
      title: 'Save session details?',
      message: 'This will update the session date, time and assigned trainer.',
      confirmLabel: 'Save Changes',
    }, async () => {
      setSaving(true)
      setDetailsError('')
      try {
        if (trainerReview && !trainerReview.rejected) await onSaveDetails(detailsDraft, trainerReview)
        else await onSaveDetails(detailsDraft)
        setActiveEditor(null)
      } catch (failure) {
        if (rejectedReview(failure)) retireChoices()
        setDetailsError(failure.message || 'Could not complete this action.')
      } finally {
        setSaving(false)
      }
    })
  }

  const beginRequest = () => {
    if (requestLock.current) return
    if (uncertainRequest.current) {
      setDetailsError('')
      setActiveEditor('details')
      return
    }
    const initial = openEditor()
    review.current = null
    if (requestRecovery) {
      const { kind, reviewed, patch } = requestRecovery
      setDetailsDraft({ ...initial, ...(kind === 'time' ? patch : { trainerId: patch.replacementTrainerId }) })
      setTrainerReview({ reviewed })
      review.current = { kind, viewed: { reviewed } }
      uncertainRequest.current = true
      setRequestUncertain(true)
    }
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
      if (onBeginRequest && !requestUncertain) {
        setSaving(true)
        const viewed = kind === 'trainer' && trainerReview && !trainerReview.rejected ? trainerReview : await onBeginRequest(kind)
        if (!mounted.current) return
        if (viewed.uncertain) throw new Error('Reopen this session to review your pending change.')
        if (kind === 'trainer' && !viewed.reviewed.trainers.some(item => item.id === trainerId)) throw new Error('The selected trainer is no longer available.')
        review.current = { kind, viewed }
        setSaving(false)
      }
      const reviewed = review.current?.viewed?.reviewed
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
          uncertainRequest.current = Boolean(onBeginRequest) && (failure.commandPending ?? !(failure.status >= 400 && failure.status < 500))
          if (mounted.current) {
            if (rejectedReview(failure)) retireChoices()
            setRequestUncertain(uncertainRequest.current)
            setDetailsError(failure.message || 'Could not complete this action.')
          }
        }
      }
      if (requestUncertain) await submit()
      else {
        await confirmAction({
          busyLabel: 'Saving',
          title: kind === 'time' ? 'Change session time?' : 'Change session trainer?',
          message: 'This change applies immediately.',
          confirmLabel: 'Save Changes',
        }, submit)
      }
    } catch (error) { if (mounted.current) setDetailsError(error.message) }
    finally { requestLock.current = false; if (mounted.current) setSaving(false) }
  }

  return { loadTrainers, eligible, loadingTrainers: choices.pending, cancelChoices: choices.cancel, beginRequest, requestUncertain, beginDetails, detailsDraft, setDetailsDraft, requestKind, setRequestKind,
    clock, timeChangeError, timeRequestError, hoursError, timeChanged, trainerChanged, requestValid, saveDetails, submitRequest,
    postponement, openPostponement, cancelPostponement: opening.cancel, submitPostponement }
}
