import { staleEdit } from '../app/rejectedReview.js'
import { validText } from '../utils/validation.js'
import { canCoachBooking, canSeeBooking } from '../app/sessionCover.js'
import { mutateSessionRecords, requireMutationActor } from './sessionMutation.js'
import { sessionPostponement, applySessionPostponement } from '../app/sessionPostponement.js'
import { managesOperations } from '../app/permissions.js'
import { ensureClientPackageReferences, packageForRecord, requireActiveSessionClient } from '../app/clientPackages.js'
import { recordingMetadataError, exerciseVideoExpired, exerciseVideoExpiresAt, exerciseVideoFileValidation, exerciseVideoValidation } from '../app/video.js'
import { validSignature } from '../app/signature.js'
import { currentSessionSignoffs, sessionSigningContent, signingReview, summaryReview } from '../app/sessionSignoffs.js'
import { validateExerciseResults, updateClientProgress, exerciseResultsFor } from '../app/progress.js'
import { hasSessionDebit, isOpenSession, normalizeExercisePlan, validateExercisePlan, sessionActionError, sessionSigningError, sessionDurationMinutes, sessionScheduleError } from '../app/sessionRules.js'
import { businessClock } from '../app/clock.js'
import { formatDate } from '../utils/date.js'
import { appendRenewalMessage } from '../app/renewals.js'
import { sessionTimeChangeError } from '../app/scheduleChanges.js'
import { requireSessionSlotAvailable } from '../app/bookingAvailability.js'
import { delay, mockDb } from './mockDb.js'
import { appendSavedEditMessage } from './editMessage.js'
import { loadExerciseVideoBlob, saveExerciseVideoBlob, removeExerciseVideoBlob } from './exerciseVideoStore.js'
import { flushExerciseVideoDeletions, pruneExpiredExerciseVideos, queueExerciseVideoDeletion } from './exerciseVideoRetention.js'

const clone = value => JSON.parse(JSON.stringify(value))

const messageId = prefix => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

function requireSession(db, sessionId) {
  const session = db.sessions.find(item => item.id === sessionId)
  if (!session) throw new Error('Session not found.')
  return session
}

function requireTrainingDate(db, session) {
  const error = sessionActionError(session, businessClock(new Date(), db.settings.timeZone).date)
  if (error) throw new Error(error)
}

function requireSigningTime(db, session) {
  const error = sessionSigningError(session, businessClock(new Date(), db.settings.timeZone))
  if (error) throw new Error(error)
}

function requireSessionActor(db, session, actor, { operationsOnly = false, playback = false } = {}) {
  const staff = requireMutationActor(db, actor)
  if (operationsOnly && !managesOperations(staff)) throw new Error('Only the owner or Admin can edit session details.')
  if (!managesOperations(staff)) {
    const authorized = playback ? canSeeBooking(staff, session, db.clients)
      : canCoachBooking(staff, db.clients.find(client => client.id === session.clientId), session)
    if (!authorized) throw new Error('This session is unavailable for your account.')
    if (!db.trainers.some(item => item.id === staff.trainerId && item.status === 'active')) throw new Error('Assigned trainer is not active.')
  }
  return { id: staff.id, name: staff.name, role: staff.role }
}

function acknowledgementInput(value) {
  return {
    method: value.method,
    signerName: value.method === 'signature' ? value.signerName?.trim() ?? '' : '',
    signature: value.method === 'signature' ? value.signature : null,
    note: value.note?.trim() ?? '',
  }
}

function acknowledgementUnchanged(previous, input) {
  return previous && JSON.stringify(acknowledgementInput(previous)) === JSON.stringify(input)
}

function requireAcknowledgementTransition(previous, input) {
  if (previous?.method === 'signature') throw new Error('The client signature is permanent and cannot be changed or removed.')
  if (previous?.method === 'late_no_show' && input.method !== 'signature') throw new Error('A trainer acknowledgement can only be corrected to a client signature.')
}

function requireAcknowledgementRevision(session, acknowledgement) {
  const reversal = session.acknowledgementReversals?.at(-1)
  if (reversal && acknowledgement.reversalId !== reversal.operationId) throw staleEdit('The session was reopened')
}

function requireSigningReview(db, session, reviewed) {
  if (!reviewed) return
  const client = db.clients.find(row => row.id === session.clientId)
  const trainer = db.trainers.find(row => row.id === session.trainerId)
  if (reviewed.expected !== signingReview(session, client, trainer)) {
    throw staleEdit('The session changed')
  }
}

function previousPlan(db, session, actor) {
  const staff = requireMutationActor(db, actor)
  return db.sessions
    .filter(candidate =>
      canSeeBooking(staff, candidate, db.clients) &&
      candidate.id !== session.id &&
      candidate.clientId === session.clientId &&
      !isOpenSession(candidate) && !isOpenSession(session) && candidate.date < session.date &&
      candidate.exercisePlan?.length
    )
    .sort((a, b) => b.date.localeCompare(a.date) || (b.from ?? '').localeCompare(a.from ?? '') || b.id.localeCompare(a.id))[0]
}

function requireEditableSession(db, sessionId) {
  const session = requireSession(db, sessionId)
  requireActiveSessionClient(db.clients.find(item => item.id === session.clientId), session)
  if (['completed', 'cancelled'].includes(session.status)) throw new Error('Completed or cancelled sessions are locked.')
  return session
}

function requireValidSchedule(patch) {
  const error = sessionScheduleError(patch)
  if (error) throw new Error(error)
}

function requireAssignedTrainer(db, session, actor) {
  requireSessionActor(db, session, actor)
  if (actor.role !== 'trainer' || actor.trainerId !== session.trainerId) {
    throw new Error('Only the assigned trainer can change this session.')
  }

  const trainer = db.trainers.find(item => item.id === actor.trainerId)
  if (!trainer || trainer.status === 'inactive') throw new Error('Assigned trainer is not active.')
  return trainer
}

function scheduleSnapshot(session) {
  return { date: session.date, from: session.from, to: session.to, scheduleState: session.scheduleState ?? 'scheduled' }
}

// Receipt scope follows this booking's package, even when the client has
// several purchases. One message can serve both the assignee and the coach
// responsible for this package without generating duplicate deliveries.
function oversightRecipients(db, client, session) {
  const id = packageForRecord(client, session)?.trainerId
  return id && id !== session.trainerId &&
    db.trainers.some(row => row.id === id && row.status === 'active') &&
    db.users.some(row => row.role === 'trainer' && row.trainerId === id && (row.status ?? 'active') === 'active')
    ? [id] : undefined
}

function notifyRemovedTrainer(db, session) {
  const client = db.clients.find(item => item.id === session.clientId)
  if (packageForRecord(client, session)?.trainerId === session.trainerId) return
  const previous = db.trainers.find(item => item.id === session.trainerId && item.status === 'active')
  const recipient = previous && db.users.find(user => user.role === 'trainer' &&
    user.trainerId === previous.id && (user.status ?? 'active') === 'active')
  if (!recipient) return
  const slot = isOpenSession(session) ? 'An open session' : `${formatDate(session.date)} · ${session.from}–${session.to}`
  const id = messageId('session-reassigned')
  db.messages.push({
    id, kind: 'session_reassigned', recipientUserId: recipient.id,
    title: 'Session reassigned', body: isOpenSession(session) ? 'An open session is no longer assigned to you.' : `${slot}\nThis session is no longer assigned to you.`,
    createdAt: new Date().toISOString(), readBy: {},
  })
  return id
}

const slotText = session => isOpenSession(session) ? 'Open' : `${formatDate(session.date)} · ${session.from}–${session.to}`

function planNotice(db, session, before, actor, copied = false) {
  const after = session.exercisePlan
  if (JSON.stringify(before) === JSON.stringify(after)) return
  const action = !after.length ? 'cleared' : copied ? 'copied' : before.length ? 'updated' : 'created'
  const changes = []
  for (const item of after) {
    const old = before.find(row => row.id === item.id)
    if (!old) { changes.push(`Added · ${item.name}`); continue }
    for (const key of ['name', 'weight', 'reps', 'rounds', 'rest']) {
      if (old[key] !== item[key]) changes.push(`${item.name} · ${key} · ${old[key] || '—'} → ${item[key] || '—'}`)
    }
    if (JSON.stringify(old.customDetails) !== JSON.stringify(item.customDetails)) changes.push(`${item.name} · Details changed`)
  }
  for (const row of before) if (!after.some(item => item.id === row.id)) changes.push(`Removed · ${row.name}`)
  appendSavedEditMessage(db, { management: false, kind: 'session_plan', sessionId: session.id,
    trainerId: session.trainerId, clientId: session.clientId,
    title: `Exercise plan ${action} · ${db.clients.find(row => row.id === session.clientId)?.name ?? 'Client'}`,
    body: [slotText(session), `${before.length} → ${after.length} exercises`, ...changes, `Updated by ${actor.name}`].join('\n') })
}

function appendSessionEdit(db, session, title, body) {
  const client = db.clients.find(item => item.id === session.clientId)
  return appendSavedEditMessage(db, {
    sessionId: session.id,
    clientId: session.clientId,
    trainerId: session.trainerId,
    kind: 'session_update', title: `${title}: ${client?.name ?? session.id}`,
    body,
  })
}

export const sessionService = {
  async previewPostponement(sessionId, actor) {
    await delay()
    const db = mockDb.read()
    requireSessionActor(db, requireSession(db, sessionId), actor)
    return sessionPostponement(db, sessionId, new Date())
  },
  async postpone(sessionId, expected, requestKey, actor) {
    await delay()
    if (!/^[a-zA-Z0-9_-]{1,120}$/.test(requestKey)) throw new Error('A postponement request key is required.')
    let outcome = 'applied', noticeId
    const state = mutateSessionRecords(actor, 'session.postpone', db => {
      const session = requireEditableSession(db, sessionId)
      const staff = requireSessionActor(db, session, actor)
      const previous = db.messages.find(message => message.postponementKey === requestKey)
      if (previous) {
        if (previous.postponementActor !== staff.id || previous.postponementExpected !== expected || previous.sessionId !== sessionId) throw new Error('This postponement request key has already been used.')
        noticeId = previous.id
        outcome = previous.request ? 'requested' : 'applied'
        return
      }
      const preview = sessionPostponement(db, sessionId, new Date())
      if (preview.expected !== expected) throw staleEdit('The schedule changed')
      const trainer = db.trainers.find(item => item.id === session.trainerId)
      if (!managesOperations(staff) && trainer.approvalNeeded?.sessionTime !== false) throw new Error('Manage Schedules is disabled.')
      const client = db.clients.find(item => item.id === session.clientId)
      const notice = { id: messageId('session-postpone'), recipientRole: 'owner', recipientUserId: staff.id, recipientTrainerId: session.trainerId,
        sessionId, clientId: session.clientId, trainerId: session.trainerId, createdAt: new Date().toISOString(), readBy: {},
        title: `Session postponed · ${client.name}`,
        body: `${slotText(session)} → Open\nPostponed by ${staff.name}\nOther bookings, credits and validity stay unchanged.`,
        kind: 'session_update', postponementKey: requestKey, postponementExpected: expected, postponementActor: staff.id }
      applySessionPostponement(db, sessionId, expected)
      db.messages.push(notice)
      noticeId = notice.id
    })
    return { outcome, messageId: noticeId, session: state.sessions.find(item => item.id === sessionId) }
  },
  async loadVideo(sessionId, exerciseId, actor) {
    const db = mockDb.read()
    const session = requireSession(db, sessionId)
    requireSessionActor(db, session, actor, { playback: true })
    const exercise = session.exercisePlan?.find(item => item.id === exerciseId)
    if (!exercise?.videoAttached) return null
    if (exerciseVideoExpired(exercise.video, new Date(), db.settings.videoRetentionDays)) {
      await pruneExpiredExerciseVideos()
      throw new Error('This video has expired and is no longer available.')
    }
    const blob = await loadExerciseVideoBlob(sessionId, exerciseId, exercise.video?.id)
    if (exerciseVideoExpired(exercise.video, new Date(), db.settings.videoRetentionDays)) {
      await pruneExpiredExerciseVideos()
      throw new Error('This video has expired and is no longer available.')
    }
    const current = mockDb.read()
    requireSessionActor(current, requireSession(current, sessionId), actor, { playback: true })
    return blob
  },
  async saveVideo(sessionId, exerciseId, file, metadata, actor) {
    const snapshot = mockDb.read()
    const session = requireEditableSession(snapshot, sessionId)
    requireSessionActor(snapshot, session, actor)
    const exercise = session.exercisePlan?.find(item => item.id === exerciseId)
    if (!exercise) throw new Error('Exercise not found.')
    const deferredProcessing = metadata?.processingStatus === 'deferred'
    const error = deferredProcessing
      ? exerciseVideoFileValidation(file)
      : exerciseVideoValidation(file, metadata?.duration)
    if (error) throw new Error(error)
    const metadataError = recordingMetadataError({ ...metadata, name: metadata?.name || file.name || 'Training video' })
    if (metadataError) throw new Error(metadataError)
    if (!deferredProcessing && typeof metadata?.audioIncluded !== 'boolean') throw new Error('Confirm the recording audio setting before saving.')
    const attachedAt = new Date().toISOString()
    const expiresAt = exerciseVideoExpiresAt({ attachedAt }, snapshot.settings.videoRetentionDays)
    if (!expiresAt) throw new Error('The video retention policy is unavailable. Try again later.')
    const previous = JSON.stringify(exercise.video ?? null)
    const mediaId = await saveExerciseVideoBlob(sessionId, exerciseId, file, { expiresAt })
    try {
      mutateSessionRecords(actor, 'session.saveVideo', db => {
        const currentSession = requireEditableSession(db, sessionId)
        requireSessionActor(db, currentSession, actor)
        const current = currentSession.exercisePlan?.find(item => item.id === exerciseId)
        if (!current || JSON.stringify(current.video ?? null) !== previous) throw staleEdit('The recording changed')
        if (current.videoAttached) queueExerciseVideoDeletion(db, sessionId, exerciseId, current.video?.id)
        current.videoAttached = true
        current.video = { ...metadata, id: mediaId, type: file.type, size: file.size, attachedAt, expiresAt }
      })
    } catch (error) {
      await removeExerciseVideoBlob(sessionId, exerciseId, mediaId).catch(() => {})
      throw error
    }
    await flushExerciseVideoDeletions()
    return { id: mediaId }
  },
  async removeVideo(sessionId, exerciseId, actor) {
    mutateSessionRecords(actor, 'session.removeVideo', db => {
      const session = requireEditableSession(db, sessionId)
      requireSessionActor(db, session, actor)
      const exercise = session.exercisePlan?.find(item => item.id === exerciseId)
      if (!exercise) throw new Error('Exercise not found.')
      if (exercise.videoAttached) queueExerciseVideoDeletion(db, sessionId, exerciseId, exercise.video?.id)
      exercise.videoAttached = false; exercise.video = null
    })
    await flushExerciseVideoDeletions()
  },
  async updateDetails(sessionId, patch, actor) {
    await delay()
    requireValidSchedule(patch)

    let noticeId
    const state = mutateSessionRecords(actor, 'session.updateDetails', db => {
      const session = requireEditableSession(db, sessionId)
      const staff = requireSessionActor(db, session, actor, { operationsOnly: true })
      if (session.acknowledgement || hasSessionDebit(db.packageCreditTransactions ?? [], session.id)) throw new Error('Acknowledged or debited sessions cannot change their booking.')
      const timeError = isOpenSession(session) && sessionTimeChangeError(session, patch, businessClock(new Date(), db.settings.timeZone))
      if (timeError) throw new Error(timeError)
      if (['date', 'from', 'to', 'trainerId'].every(key => session[key] === patch[key]) && !isOpenSession(session)) return
      if (db.messages.some(item => item.status === 'pending' && item.request?.sessionId === session.id)) throw new Error('Resolve the pending session request before changing its booking.')
      const replacement = db.trainers.find(item => item.id === patch.trainerId && item.status !== 'inactive')
      if (!replacement) throw new Error('Choose an active trainer.')
      requireSessionSlotAvailable(db, session, patch)
      const previous = session.trainerId !== patch.trainerId && db.trainers.find(item => item.id === session.trainerId)
      const earlier = slotText(session)
      if (previous) notifyRemovedTrainer(db, session)

      Object.assign(session, {
        scheduleState: 'scheduled',
        date: patch.date,
        from: patch.from,
        to: patch.to,
        trainerId: patch.trainerId,
        detailsUpdatedAt: new Date().toISOString(),
      })
      if (session.outcome) session.outcome.durationMinutes = sessionDurationMinutes(session)
      const slot = `${formatDate(session.date)} · ${session.from}–${session.to}`
      if (previous) {
        const client = db.clients.find(item => item.id === session.clientId)
        noticeId = appendSavedEditMessage(db, {
          sessionId, clientId: session.clientId, trainerId: replacement.id, kind: 'session_transfer', actorName: staff.name,
          trainerIds: oversightRecipients(db, client, session),
          title: `Session reassigned · ${client.name}`, body: [slot, previous.name + ' → ' + replacement.name, ...(earlier === slot ? [] : [earlier + ' → ' + slot])].join('\n'),
        })
      } else noticeId = appendSessionEdit(db, session, 'Session details saved', `${earlier} → ${slot}\nUpdated by ${staff.name}`)
    })

    return { ...state.sessions.find(item => item.id === sessionId), messageId: noticeId }
  },

  async requestTimeChange(sessionId, actor, patch) {
    await delay()
    requireValidSchedule(patch)
    let outcome = 'applied', noticeId

    const state = mutateSessionRecords(actor, 'session.requestTimeChange', db => {
      const session = requireEditableSession(db, sessionId)
      const trainer = requireAssignedTrainer(db, session, actor)
      const client = db.clients.find(item => item.id === session.clientId)
      const previous = scheduleSnapshot(session)
      if (hasSessionDebit(db.packageCreditTransactions ?? [], session.id)) throw new Error('Debited sessions cannot change their booking.')
      const next = { date: patch.date, from: patch.from, to: patch.to, scheduleState: 'scheduled' }
      const pending = db.messages.find(item => item.status === 'pending' && item.request?.sessionId === session.id)
      if (pending) {
        if (pending.request.type === 'session_time' && pending.request.trainerId === trainer.id && JSON.stringify(pending.request.next) === JSON.stringify(next)) { outcome = 'requested'; return }
        throw new Error('Resolve the pending session request before changing its booking.')
      }
      if (['date', 'from', 'to'].every(key => session[key] === next[key]) && !isOpenSession(session)) return
      const timeError = sessionTimeChangeError(session, next, businessClock(new Date(), db.settings.timeZone))
      if (timeError) throw new Error(timeError)
      requireSessionSlotAvailable(db, session, next)

      if (trainer.approvalNeeded?.sessionTime !== false) throw new Error('Manage Schedules is disabled.')

      Object.assign(session, next, { detailsUpdatedAt: new Date().toISOString() })
      if (session.outcome) session.outcome.durationMinutes = sessionDurationMinutes(session)
      noticeId = messageId('session-time-direct')
      db.messages.push({
        id: noticeId,
        createdAt: new Date().toISOString(),
        recipientRole: 'owner',
        sessionId: session.id,
        clientId: session.clientId,
        trainerId: trainer.id,
        recipientTrainerId: trainer.id, title: `Session time updated: ${client?.name ?? session.id}`,
        body: `${slotText(previous)} → ${slotText(next)}\nUpdated by ${trainer.name}`,
        kind: 'session_time_update',
        readBy: {},
      })
    })

    return { outcome, messageId: noticeId, session: state.sessions.find(item => item.id === sessionId) }
  },

  async requestTrainerChange(sessionId, actor, replacementTrainerId) {
    await delay()
    let outcome = 'applied', noticeId

    const state = mutateSessionRecords(actor, 'session.requestTrainerChange', db => {
      const session = requireEditableSession(db, sessionId)
      const trainer = requireAssignedTrainer(db, session, actor)
      const replacement = db.trainers.find(item => item.id === replacementTrainerId && item.status !== 'inactive')
      const client = db.clients.find(item => item.id === session.clientId)
      if (!replacement || replacement.id === trainer.id) throw new Error('Choose another active trainer.')
      requireSessionSlotAvailable(db, session, { trainerId: replacement.id })

      if (trainer.approvalNeeded?.trainerReassignment !== false) throw new Error('Manage Schedules is disabled.')

      const removalId = notifyRemovedTrainer(db, session)
      session.trainerId = replacement.id
      session.detailsUpdatedAt = new Date().toISOString()
      const transferId = appendSavedEditMessage(db, {
        sessionId, clientId: session.clientId, trainerId: replacement.id, kind: 'session_transfer', actorName: trainer.name,
        trainerIds: oversightRecipients(db, client, session),
        title: `Session reassigned · ${client?.name ?? session.id}`,
        body: `${slotText(session)}\n${trainer.name} → ${replacement.name}\nUpdated by ${trainer.name}`,
      })
      noticeId = removalId ?? transferId
    })

    return { outcome, messageId: noticeId, session: state.sessions.find(item => item.id === sessionId) }
  },

  async saveExercisePlan(sessionId, items, actor) {
    await delay()
    const state = mutateSessionRecords(actor, 'session.saveExercisePlan', db => {
      const session = requireEditableSession(db, sessionId)
      requireSessionActor(db, session, actor)
      const validation = validateExercisePlan(items, session.exercisePlan)
      if (validation) throw new Error(validation)
      const before = session.exercisePlan ?? []
      session.exercisePlan = normalizeExercisePlan(items)
      session.status = items.length ? 'planned' : 'not_planned'
      if (!items.length) delete session.copiedFromSessionId
      session.planUpdatedAt = new Date().toISOString()
      planNotice(db, session, before, actor)
    })

    return state.sessions.find(session => session.id === sessionId)
  },

  previousPlanFor(sessionId, actor) {
    const db = mockDb.read()
    const session = requireSession(db, sessionId)
    requireSessionActor(db, session, actor)
    return clone(previousPlan(db, session, actor)?.exercisePlan ?? [])
  },

  async copyPreviousPlan(sessionId, actor, reviewed) {
    await delay()

    const state = mutateSessionRecords(actor, 'session.copyPreviousPlan', db => {
      const session = requireEditableSession(db, sessionId)
      requireSessionActor(db, session, actor)
      const source = previousPlan(db, session, actor)
      if (!source) throw new Error('No previous exercise plan is available.')

      if (reviewed && JSON.stringify(reviewed.items) !== JSON.stringify(source.exercisePlan)) {
        throw staleEdit('The previous plan changed')
      }
      const before = session.exercisePlan ?? []
      session.exercisePlan = clone(source.exercisePlan).map((item, index) => ({
        ...item,
        videoAttached: false,
        video: null,
        id: `exercise-${session.id}-copy-${index + 1}`,
      }))
      if (session.status !== 'completed') session.status = 'planned'
      session.planUpdatedAt = new Date().toISOString()
      session.copiedFromSessionId = source.id
      planNotice(db, session, before, actor, true)
    })

    return state.sessions.find(session => session.id === sessionId)
  },

  async saveOutcome(sessionId, outcome, actor) {
    await delay()

    const state = mutateSessionRecords(actor, 'session.saveOutcome', db => {
      const session = requireSession(db, sessionId)
      requireSessionActor(db, session, actor)
      requireActiveSessionClient(db.clients.find(item => item.id === session.clientId), session)
      if (!validText(outcome.trainerComments ?? '', 20000, { multiline: true })) throw new Error('Enter personal notes of up to 20,000 characters.')
      session.outcome = {
        durationMinutes: sessionDurationMinutes(session),
        trainerComments: outcome.trainerComments?.trim() ?? '',
      }
      if (outcome.exerciseResults) session.exerciseResults = validateExerciseResults(outcome.exerciseResults)
      updateClientProgress(db, session.clientId)
    })

    return state.sessions.find(session => session.id === sessionId)
  },

  async saveClientSummary(sessionId, summary, actor, reviewed) {
    await delay()
    if (reviewed) mockDb.reload()

    const state = mutateSessionRecords(actor, 'session.saveClientSummary', db => {
      const session = requireSession(db, sessionId)
      requireSessionActor(db, session, actor)
      requireActiveSessionClient(db.clients.find(item => item.id === session.clientId), session)
      if (!validText(summary, 20000, { required: true, multiline: true })) throw new Error('Enter a client-facing summary of up to 20,000 characters.')
      if (reviewed && reviewed.expected !== summaryReview(session)) throw staleEdit('The session changed')
      session.clientSummary = summary.trim()
    })

    return state.sessions.find(session => session.id === sessionId)
  },

  async markWhatsAppOpened(sessionId, actor) {
    await delay(20)

    const state = mutateSessionRecords(actor, 'session.markWhatsAppOpened', db => {
      const session = requireSession(db, sessionId)
      requireSessionActor(db, session, actor)
      requireActiveSessionClient(db.clients.find(item => item.id === session.clientId), session)
      requireTrainingDate(db, session)
      session.whatsappOpenedAt = new Date().toISOString()
      session.whatsappOpenCount = (session.whatsappOpenCount ?? 0) + 1
    })

    return state.sessions.find(session => session.id === sessionId)
  },

  async signoff(sessionId, signoff, actor, reviewed) {
    await delay()
    if (reviewed) mockDb.reload()
    if (!['client', 'trainer'].includes(signoff?.kind) || !validText(signoff.signerName, 200, { required: true }) || !validSignature(signoff.signature)) throw new Error('Enter the signer name and draw the signature.')
    let result
    mutateSessionRecords(actor, 'session.signoff', db => {
      const session = requireSession(db, sessionId)
      requireActiveSessionClient(db.clients.find(item => item.id === session.clientId), session)
      const staff = requireSessionActor(db, session, actor)
      requireSigningTime(db, session)
      if (session.status === 'cancelled') throw new Error('This session cannot be signed again.')
      if (signoff.kind === 'trainer' && staff.role !== 'trainer') throw new Error('Only the assigned trainer can sign off this session.')
      const signerName = signoff.kind === 'trainer' ? staff.name : signoff.signerName.trim()
      const previous = currentSessionSignoffs(session).find(row => row.kind === signoff.kind)
      if (previous?.signerName === signerName && JSON.stringify(previous.signature) === JSON.stringify(signoff.signature)) { result = previous; return }
      requireSigningReview(db, session, reviewed)
      if (previous && signoff.kind === 'client') throw staleEdit('The client has already signed')
      result = { id: messageId('signature'), kind: signoff.kind, signerName, signature: structuredClone(signoff.signature),
        content: sessionSigningContent(session), recordedAt: new Date().toISOString(), recordedBy: staff }
      session.signoffHistory = [...(session.signoffHistory ?? []), result]
    })
    return result
  },

  async acknowledge(sessionId, acknowledgement, actor, reviewed) {
    await delay()
    if (reviewed) mockDb.reload()

    if (!['signature', 'late_no_show'].includes(acknowledgement.method)) {
      throw new Error('Choose a valid acknowledgement method.')
    }
    if (acknowledgement.method === 'signature' && !validText(acknowledgement.signerName, 200, { required: true })) {
      throw new Error('Enter the client or representative name.')
    }

    if (acknowledgement.method === 'signature' && !validSignature(acknowledgement.signature)) throw new Error('Draw the client signature before completing the session.')

    if (!validText(acknowledgement.note ?? '', 10000, { multiline: true })) throw new Error('Enter a note of up to 10,000 characters.')
    const input = acknowledgementInput(acknowledgement)
    const current = mockDb.read()
    const existing = requireSession(current, sessionId)
    requireActiveSessionClient(current.clients.find(item => item.id === existing.clientId), existing)
    requireSessionActor(current, existing, actor)
    requireSigningTime(current, existing)
    if (acknowledgementUnchanged(existing.acknowledgement, input)) {
      return { session: existing, transactions: (current.packageCreditTransactions ?? []).filter(item => item.sessionId === sessionId) }
    }
    requireSigningReview(current, existing, reviewed)
    requireAcknowledgementTransition(existing.acknowledgement, input)
    requireAcknowledgementRevision(existing, acknowledgement)

    const state = mutateSessionRecords(actor, 'session.acknowledge', db => {
      const session = requireSession(db, sessionId)
      requireActiveSessionClient(db.clients.find(item => item.id === session.clientId), session)
      const recordedBy = requireSessionActor(db, session, actor)
      requireAcknowledgementTransition(session.acknowledgement, input)
      requireAcknowledgementRevision(session, acknowledgement)
      const correcting = session.acknowledgement?.method === 'late_no_show'
      if (correcting) {
        const original = session.signoffHistory?.findLast(row => row.kind === 'trainer' &&
          Date.parse(row.recordedAt) <= Date.parse(session.acknowledgement.recordedAt))
        if (!original || acknowledgement.trainerSignature !== undefined) throw new Error('Keep the original trainer signature when correcting a no-show.')
        session.signoffHistory.push({
          id: messageId('signature'), kind: 'client', signerName: input.signerName,
          signature: structuredClone(input.signature), content: sessionSigningContent(session),
          recordedAt: new Date().toISOString(), recordedBy,
        })
      } else if (acknowledgement.trainerSignature !== undefined) {
        if (recordedBy.role !== 'trainer') throw new Error('Only the assigned trainer can sign off this session.')
        if (!validSignature(acknowledgement.trainerSignature)) throw new Error('Draw the trainer signature before completing the session.')
        session.signoffHistory = [...(session.signoffHistory ?? []), {
          id: messageId('signature'), kind: 'trainer', signerName: recordedBy.name,
          signature: structuredClone(acknowledgement.trainerSignature), content: sessionSigningContent(session),
          recordedAt: new Date().toISOString(), recordedBy,
        }]
      }
      const signatures = currentSessionSignoffs(session)
      if (input.method === 'late_no_show' && signatures.some(row => row.kind === 'client')) throw new Error('The client has signed. Review the session before completing it.')
      if (!correcting && !signatures.some(row => row.kind === 'trainer')) throw new Error('The assigned trainer must sign before completion.')
      if (input.method === 'signature' && !signatures.some(row => row.kind === 'client' && row.signerName === input.signerName && JSON.stringify(row.signature) === JSON.stringify(input.signature))) throw new Error('Save the client signature for the current session before completion.')
      const client = db.clients.find(item => item.id === session.clientId)
      requireSigningTime(db, session)
      if (!client) throw new Error('Session client not found.')
      ensureClientPackageReferences(db, client)
      const purchasedPackage = packageForRecord(client, session)
      if (!purchasedPackage) throw new Error('This session needs a package assignment before completion.')

      db.packageCreditTransactions ??= []
      const alreadyDebited = hasSessionDebit(db.packageCreditTransactions, session.id)

      if (!alreadyDebited) {
        if (purchasedPackage.used >= purchasedPackage.total) throw new Error('No remaining package credits.')
        db.packageCreditTransactions.push({
          id: db.packageCreditTransactions.some(item => item.id === `credit-${session.id}`) ? messageId(`credit-${session.id}`) : `credit-${session.id}`,
          type: 'session_debit',
          sessionId: session.id,
          clientId: client.id,
          packageId: purchasedPackage.id,
          amount: -1,
          createdAt: new Date().toISOString(),
        })

        purchasedPackage.used = Math.min(purchasedPackage.total, purchasedPackage.used + 1)
        if (purchasedPackage.used === purchasedPackage.total) purchasedPackage.fullyUsedAt = new Date().toISOString()
        appendRenewalMessage(db, client, new Date().toISOString(), purchasedPackage)
      }

      session.status = 'completed'
      if (acknowledgement.method === 'signature' && !session.exerciseResults) {
        session.exerciseResults = validateExerciseResults(exerciseResultsFor(session))
      }
      const previous = session.acknowledgement
      const entry = { ...structuredClone(input), recordedAt: new Date().toISOString(), recordedBy }
      session.acknowledgementHistory = [...(session.acknowledgementHistory ?? (previous ? [structuredClone(previous)] : [])), entry]
      session.acknowledgement = structuredClone(entry)
      updateClientProgress(db, session.clientId)
      const [kind, title] = correcting ? ['session_corrected', 'Attendance corrected']
        : input.method === 'signature' ? ['session_completed', 'Session completed'] : ['session_no_show', 'Late / No-show']
      const trainer = db.trainers.find(row => row.id === session.trainerId)
      const lines = [`${formatDate(session.date)} · ${session.from}–${session.to}`, `Trainer · ${trainer.name}`]
      if (session.sessionNumber) lines.push(`Session · ${session.sessionNumber}`)
      if (correcting) lines.push('Late / No-show changed to Completed.')
      appendSavedEditMessage(db, {
        kind, title: `${title} · ${client.name}`, body: lines.join('\n'), actorName: recordedBy.name,
        trainerIds: oversightRecipients(db, client, session),
        sessionId: session.id, trainerId: session.trainerId, clientId: client.id,
      })
    })

    return {
      session: state.sessions.find(session => session.id === sessionId),
      transactions: state.packageCreditTransactions.filter(item => item.sessionId === sessionId),
    }
  },
}
