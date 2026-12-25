import { mutateSessionRecords } from './sessionMutation.js'
import { applyClientReactivationDates } from '../app/clientReactivation.js'
import { canAddClient, hasPackagePermission, managesOperations, canEditClientGeneral, canManageClientPackage, editsClientDetails, canEditClientCoachingNotes } from '../app/permissions.js'
import { applyTrainerReassignment } from '../app/trainerReassignment.js'
import { clientAssignedToTrainer, clientPackages, clientPackageTrainers, deletablePackageSessions, ensureClientPackageReferences, requireActiveClient } from '../app/clientPackages.js'
import { deactivatePurchase, restoreClientPurchases, restorePurchase } from '../app/packageLifecycle.js'
import { businessClock } from '../app/clock.js'
import { saveClientAssessment } from './mockAssessments.js'
import { flushExerciseVideoDeletions, queueExerciseVideoDeletion } from './exerciseVideoRetention.js'
import { buildPackageRenewal } from '../app/packageRenewal.js'
import { PROGRESS_REPORT_ACTIONS } from '../app/progress.js'
import { formatDate } from '../utils/date.js'
import { requireSessionSlotAvailable } from '../app/bookingAvailability.js'
import { selectedPackage } from '../app/packages.js'
import { applyWeeklySchedule, requireActiveActor, sameSlots, weeklyScheduleChanges } from '../app/scheduleChanges.js'
import { delay, mockDb } from './mockDb.js'
import { appendSavedEditMessage, savedFields } from './editMessage.js'
import {
  buildClientRecord,
  clientPersonalDetails,
  clientProfileDraft,
  clientStepErrors,
  buildClientSessions,
  nextClientId,
  scheduleFitsWindows,
  validClientNote,
  validateClientDraft,
} from '../app/clientOnboarding.js'

function clientRecipients(client, trainers) {
  return clientPackages(client).length
    ? clientPackageTrainers(client, trainers).map(row => row.id)
    : [client.trainerId].filter(Boolean)
}

function messageId(prefix) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

function copySlots(slots) {
  return (slots ?? []).map(slot => ({ ...slot }))
}

function describeSlots(slots) {
  return (slots ?? [])
    .map(slot => `${slot.day} · ${slot.from}–${slot.to}`)
    .join(', ') || 'None'
}

function deleteUpcomingForPackage(db, client, purchased, staff) {
  const removed = deletablePackageSessions(client, purchased.id, db.sessions, db.packageCreditTransactions ?? [], businessClock(new Date(), db.settings.timeZone))
  if (!removed.length) return []
  const ids = new Set(removed.map(session => session.id))
  const at = new Date().toISOString()
  for (const session of removed) for (const exercise of session.exercisePlan ?? []) {
    if (exercise.videoAttached) queueExerciseVideoDeletion(db, session.id, exercise.id, exercise.video?.id)
  }
  db.sessions = db.sessions.filter(session => !ids.has(session.id))
  purchased.deletedUpcomingSessions = [...(purchased.deletedUpcomingSessions ?? []), ...ids]
  purchased.sessionDeletionHistory = [...(purchased.sessionDeletionHistory ?? []), { at, by: { id: staff.id, name: staff.name }, sessionIds: [...ids] }]
  const requests = new Set(db.messages.filter(message => ids.has(message.request?.sessionId) && message.status === 'pending').map(message => message.id))
  for (const message of db.messages) if (requests.has(message.id) || requests.has(message.requestId)) {
    Object.assign(message, { status: 'rejected', decidedAt: at, decidedBy: staff.id, decisionReason: 'Session deleted from inactive package.' })
  }
  return removed
}

function notifyDeletion(db, client, purchased, staff, removed, deactivate) {
  const count = removed.length
  const undo = deactivate ? 'Undo restores the package and all deleted sessions together within 24 hours.' : 'Undo is available in Messages for 24 hours.'
  appendSavedEditMessage(db, {
    kind: 'package_updated', clientId: client.id, trainerId: purchased.trainerId ?? client.trainerId,
    trainerIds: [...new Set(removed.map(row => row.trainerId))], actorName: staff.name, actorId: staff.id,
    title: `${deactivate ? 'Package deactivated' : 'Package sessions deleted'} · ${client.name}`,
    body: `${count} upcoming session${count === 1 ? '' : 's'} deleted.\nCredits and expiry remain unchanged. Valid until ${formatDate(purchased.endDate)}.\n${deactivate ? 'Deactivated' : 'Deleted'} by ${staff.name}${count ? '\n' + undo : ''}`,
  })
}

const packageTerms = item => `${item.total} session${item.total === 1 ? '' : 's'} · ${item.validityDays} days`

const addedBy = staff => `${staff.name} (${staff.role[0].toUpperCase()}${staff.role.slice(1)})`
function purchaseMessage(staff, purchased, trainer) {
  return `${packageTerms(purchased)}\n${formatDate(purchased.startDate)} – ${formatDate(purchased.endDate)}\nAdded by ${addedBy(staff)}\nPackage Trainer · ${trainer.name}`
}

function notifyOwner(db, client, staff, trainer) {
  const terms = client.package ? purchaseMessage(staff,client.package,trainer) : `Package pending\nCreated by ${addedBy(staff)}`
  db.messages ??= []
  db.messages.push({
    id: messageId('client-created-owner'), createdAt: new Date().toISOString(),
    recipientRole: 'owner', clientId: client.id, trainerId: client.trainerId,
    title: `${client.package ? 'New client and package' : 'New client'} · ${client.name}`, body: terms,
    ...(!client.package && staff.role === 'trainer' ? { recipientUserId: staff.id } : {}),
    kind: 'client_created', readBy: {},
  })
}

export const clientService = {
  async getAll() {
    await delay()
    return mockDb.read().clients
  },

  async getById(id) {
    await delay()
    return mockDb.read().clients.find(client => client.id === id) ?? null
  },

  async create(draft, actor) {
    await delay(180)

    const validationErrors = validateClientDraft(draft)
    if (validationErrors.length) throw new Error(validationErrors[0])

    let createdId = null
    const state = mutateSessionRecords(actor, 'client.create', db => {
      const staff = requireActiveActor(db, actor)
      if (!canAddClient(staff, db.trainers)) throw new Error('Client creation is not enabled for your account.')
      if (!draft.pendingOnly && !hasPackagePermission(staff, db.trainers)) throw new Error('Manage Client Packages is disabled for your account.')
      if (actor.role === 'trainer' && (draft.trainerId !== actor.trainerId || draft.people.some(person => person.healthNotes?.trim() || Object.keys(person.assessments ?? {}).length))) throw new Error('Create clients for your own assignment without health records.')
      if (draft.pendingOnly) {
        createdId = nextClientId(db.clients)
        db.clients.push({ ...clientPersonalDetails(draft, db.settings), id: createdId, status: 'active',
          type: draft.type, requiresIntake: true, trainerId: actor.role === 'trainer' ? actor.trainerId : null,
          remarks: draft.remarks?.trim() ?? '', clientPreferences: [], fixedWeeklySchedule: [], package: null,
          additionalPackages: [], packageHistory: [] })
        notifyOwner(db, db.clients.at(-1), staff)
        return
      }
      const trainer = db.trainers.find(item =>
        item.id === draft.trainerId && (item.status ?? 'active') === 'active'
      )
      if (!trainer) throw new Error('Selected trainer is not active.')
      if (!scheduleFitsWindows(trainer, draft.clientPreferences, draft.fixedWeeklySchedule, draft.sessionsPerWeek)) {
        throw new Error('Review the fixed weekly schedule against the selected trainer and client availability.')
      }

      if (draft.startDate <= businessClock(new Date(), db.settings.timeZone).date) throw new Error('Choose a future availability date.')
      createdId = nextClientId(db.clients)
      const client = buildClientRecord(draft, createdId, selectedPackage(db, draft), db.settings)
      db.clients.push(client)
      db.sessions ??= []
      const sessions = buildClientSessions(client)
      if (sessions.length !== client.package.total) throw new Error('The schedule must fit every session within package validity. Review the weekly schedule.')
      const calendar = { ...db, sessions: [...db.sessions, ...sessions] }
      for (const session of sessions) requireSessionSlotAvailable(calendar, session)
      db.sessions.push(...sessions)
      db.messages ??= []
      const terms = purchaseMessage(staff, client.package, trainer).split('\nPackage Trainer · ')[0]
      notifyOwner(db, client, staff, trainer)

      db.messages.push({
        id: messageId('client-assigned-trainer'),
        createdAt: new Date().toISOString(),
        recipientTrainerId: trainer.id,
        clientId: client.id,
        trainerId: trainer.id,
        title: `New client and package · ${client.name}`,
        body: staff.role === 'trainer' ? terms.split('\nAdded by')[0] + '\nYou added this package' : terms,
        kind: 'client_assignment',
        readBy: {},
      })
    })

    return state.clients.find(client => client.id === createdId)
  },

  async renewPackage(id, draft, actor) {
    await delay(180)
    const state = mutateSessionRecords(actor, 'client.renewPackage', db => {
      const staff = requireActiveActor(db, actor)
      const client = requireActiveClient(db.clients.find(item => item.id === id))
      if (!canManageClientPackage(staff, client, db.trainers) || (!managesOperations(staff) && draft.trainerId !== staff.trainerId)) throw new Error('Ask the owner to enable Manage Client Packages for your assigned clients.')
      if (!/^[a-zA-Z0-9_-]{1,120}$/.test(draft.requestId ?? '')) throw new Error('A renewal request ID is required.')
      const packageId = `client-package-${id}-${draft.requestId}`
      const existing = clientPackages(client).find(item => item.id === packageId)
      const request = JSON.stringify(draft)
      if (existing) {
        if (existing.renewalRequest !== request) throw new Error('This renewal request ID has already been used.')
        return
      }
      if (client.package?.id !== draft.expectedPackageId || client.trainerId !== draft.expectedTrainerId || !sameSlots(client.fixedWeeklySchedule, draft.expectedSchedule)) throw new Error('The client package, trainer or schedule changed. Reopen Add Package to review it.')
      const { purchasedPackage, sessions } = buildPackageRenewal(db, client, draft, packageId)
      if (!client.package) {
        client.package = { ...purchasedPackage, renewalRequest: request }
        client.trainerId = purchasedPackage.trainerId
        client.fixedWeeklySchedule = purchasedPackage.fixedWeeklySchedule
        client.clientPreferences = purchasedPackage.clientPreferences
        client.startDate = purchasedPackage.startDate
      } else ensureClientPackageReferences(db, client)
      if (client.package.id !== packageId) client.additionalPackages = [...(client.additionalPackages ?? []), { ...purchasedPackage, renewalRequest: request, createdAt: new Date().toISOString() }]
        .sort((a, b) => a.startDate.localeCompare(b.startDate))
      db.sessions.push(...sessions)
      appendSavedEditMessage(db, { clientId: id, trainerId: purchasedPackage.trainerId,
        kind: 'package_added', actorId: staff.id, actorName: staff.name, title: `Package added · ${client.name}`,
        body: purchaseMessage(staff, purchasedPackage, db.trainers.find(row => row.id === purchasedPackage.trainerId)) })
    })
    return { ...state.clients.find(client => client.id === id), purchaseId: `client-package-${id}-${draft.requestId}` }
  },

  async deactivatePackage(id, { packageId, deleteUpcomingSessions = false }, actor) {
    await delay(180)
    const state = mutateSessionRecords(actor, 'client.deactivatePackage', db => {
      const staff = requireActiveActor(db, actor)
      if (!managesOperations(staff) && !db.trainers.some(row => row.id === staff.trainerId && row.status === 'active' && row.approvalNeeded?.managePackages === true)) throw new Error('Ask the owner to enable Manage Client Packages for your assigned clients.')
      const client = requireActiveClient(db.clients.find(item => item.id === id))
      const purchased = clientPackages(client).find(item => item.id === packageId)
      if (!purchased) throw new Error('Package not found.')
      if (!canManageClientPackage(staff, client, db.trainers, purchased, db.sessions)) throw new Error('Ask the owner to enable Manage Client Packages for your assigned clients.')
      if (purchased.status === 'inactive') return
      if (typeof deleteUpcomingSessions !== 'boolean') throw new Error('Choose whether to delete upcoming sessions.')
      deactivatePurchase(purchased, staff, new Date().toISOString(), 'package')
      const removed = deleteUpcomingSessions ? deleteUpcomingForPackage(db, client, purchased, staff) : []
      notifyDeletion(db, client, purchased, staff, removed, true)
    })
    await flushExerciseVideoDeletions()
    return state.clients.find(client => client.id === id)
  },

  async reactivatePackage(id, { packageId, dates = {}, expected }, actor) {
    await delay(180)
    const state = mutateSessionRecords(actor, 'client.reactivatePackage', db => {
      const staff = requireActiveActor(db, actor)
      const client = requireActiveClient(db.clients.find(item => item.id === id))
      const purchased = clientPackages(client).find(item => item.id === packageId)
      if (!purchased) throw new Error('Package not found.')
      if (!canManageClientPackage(staff, client, db.trainers, purchased, db.sessions)) throw new Error('Ask the owner to enable Manage Client Packages for your assigned clients.')
      if (purchased.status !== 'inactive') return
      if (!expected) throw new Error('Reopen package reactivation to review its sessions.')
      const at = new Date().toISOString()
      applyClientReactivationDates(db, client, { dates, expected }, staff, at, packageId)
      restorePurchase(purchased, at, { id: staff.id, name: staff.name })
      appendSavedEditMessage(db, { clientId: id, trainerId: purchased.trainerId ?? client.trainerId,
        title: `Package reactivated · ${client.name}`, body: `Credits and expiry remain unchanged.\nDeleted sessions were not restored.\nReactivated by ${staff.name}` })
    })
    return state.clients.find(client => client.id === id)
  },

  async deletePackageSessions(id, { packageId }, actor) {
    await delay(180)
    const state = mutateSessionRecords(actor, 'client.deletePackageSessions', db => {
      const staff = requireActiveActor(db, actor)
      if (!managesOperations(staff) && !db.trainers.some(row => row.id === staff.trainerId && row.status === 'active' && row.approvalNeeded?.managePackages === true)) throw new Error('Ask the owner to enable Manage Client Packages for your assigned clients.')
      const client = db.clients.find(item => item.id === id)
      if (!client) throw new Error('Client not found.')
      const purchased = clientPackages(client).find(item => item.id === packageId)
      if (!purchased || purchased.status !== 'inactive') throw new Error('Deactivate the package before deleting its upcoming sessions.')
      if (!canManageClientPackage(staff, client, db.trainers, purchased, db.sessions)) throw new Error('Ask the owner to enable Manage Client Packages for your assigned clients.')
      const removed = deleteUpcomingForPackage(db, client, purchased, staff)
      if (removed.length) notifyDeletion(db, client, purchased, staff, removed, false)
    })
    await flushExerciseVideoDeletions()
    return state.clients.find(client => client.id === id)
  },

  async reassignTrainer(id, draft, actor) {
    await delay(180)
    const state = mutateSessionRecords(actor, 'client.reassignTrainer', db => {
      const staff = requireActiveActor(db, actor)
      if (!managesOperations(staff)) throw new Error('Only the owner or Admin can permanently reassign trainers.')
      const client = requireActiveClient(db.clients.find(item => item.id === id))
      applyTrainerReassignment(db, client, draft, staff)
    })
    return state.clients.find(item => item.id === id)
  },

  async update(id, patch, actor) {
    await delay(180)

    const state = mutateSessionRecords(actor, 'client.update', db => {
      const client = db.clients.find(item => item.id === id)
      if (!client) throw new Error('Client not found')
      requireActiveClient(client)
      const staff = requireActiveActor(db, actor)
      const contactOnly = !managesOperations(staff) && editsClientDetails(patch)
      if (contactOnly) {
        if (!canEditClientGeneral(staff, client, db.trainers)) throw new Error('The owner must allow contact edits for assigned clients.')
        if (patch.remarks || 'healthNotes' in patch || 'notes' in patch) throw new Error('Use the separate coaching notes editor.')
      } else if (!managesOperations(staff) && (!canEditClientCoachingNotes(staff, client) || !db.trainers.some(item => item.id === staff.trainerId && item.status === 'active'))) throw new Error('This client is unavailable for your account.')
      const fields = ['name', 'phone', 'email', 'birthday', 'gender', 'emergencyContact', 'healthNotes', 'remarks', 'notes', 'people']
      if (!patch || Object.keys(patch).some(key => !fields.includes(key))) throw new Error('Use the dedicated package, schedule or client status action for these changes.')
      if (['remarks', 'healthNotes', 'notes'].some(key => Object.hasOwn(patch, key) && !validClientNote(patch[key]))) {
        throw new Error('Enter up to 10,000 characters without unsupported control characters.')
      }
      const personalFields = ['name', 'phone', 'email', 'birthday', 'gender', 'emergencyContact']
      if (client.type === 'Couple' && !Object.hasOwn(patch, 'people') && personalFields.some(key => Object.hasOwn(patch, key))) throw new Error('Edit each couple client’s personal details separately.')
      let changes = { ...patch }
      if (Object.hasOwn(changes, 'people')) {
        const draft = { ...client, ...changes, type: client.type }
        if (!Array.isArray(draft.people) || draft.people.length !== (client.type === 'Couple' ? 2 : 1)) throw new Error('Review each client’s personal details.')
        draft.people = draft.people.map((person, index) => {
          if (contactOnly && person.healthNotes) throw new Error('Use the separate coaching notes editor.')
          const assessments = client.people?.[index]?.assessments ?? {}
          if (person.assessments !== undefined && JSON.stringify(person.assessments) !== JSON.stringify(assessments)) throw new Error('Saved assessments cannot be changed through a contact edit.')
          return { ...person, assessments }
        })
        const errors = clientStepErrors(draft, 'general', { requireComplete: false })
        if (Object.keys(errors).length) throw new Error(Object.values(errors)[0])
        changes = { ...changes, ...clientPersonalDetails(draft, db.settings) }
        // Coaching notes can be updated independently. A contact-only edit must
        // not replace them with an older per-person summary on couple records.
        const previousPeople = clientProfileDraft(client, db.settings).people
        if (client.type === 'Couple' && changes.people.every((person, index) => person.healthNotes === previousPeople[index].healthNotes)) changes.healthNotes = client.healthNotes
      } else if (client.type === 'Individual' && ['name', 'phone', 'email', 'birthday', 'gender', 'emergencyContact', 'healthNotes'].some(key => Object.hasOwn(changes, key))) {
        const draft = clientProfileDraft({ ...client, ...changes }, db.settings)
        const errors = clientStepErrors(draft, 'general', { requireComplete: false })
        if (Object.keys(errors).length) throw new Error(Object.values(errors)[0])
        changes = { ...changes, ...clientPersonalDetails(draft, db.settings) }
      }
      if (Object.hasOwn(changes, 'name')) {
        if (typeof changes.name !== 'string' || !changes.name.trim()) throw new Error('Enter a client name.')
        changes.name = changes.name.trim()
        if (client.type === 'Individual' && client.people?.length === 1) client.people[0].name = changes.name
      }
      if (contactOnly) {
        delete changes.remarks
        delete changes.healthNotes
        if (changes.people) {
          const existing = clientProfileDraft(client, db.settings).people
          changes.people.forEach((person, index) => { person.healthNotes = existing[index].healthNotes })
        }
      }
      const changedFields = Object.fromEntries(Object.entries(changes).filter(([key, value]) => JSON.stringify(client[key]) !== JSON.stringify(value)))
      Object.assign(client, changes)
      if (!Object.keys(changedFields).length) return
      const notes = Object.keys(patch).every(key => ['notes', 'remarks', 'healthNotes'].includes(key))
      appendSavedEditMessage(db, {
        clientId: client.id,
        trainerIds: clientRecipients(client, db.trainers),
        kind: notes ? 'client_notes' : 'client_details', management: !notes,
        title: notes ? `Coaching notes updated · ${client.name}` : `Client details saved: ${client.name}`,
        body: `${notes ? '' : 'Changed · ' + savedFields(changedFields) + '\n'}Updated by ${staff.name}`,
      })
    })

    return state.clients.find(client => client.id === id)
  },

  saveAssessment: saveClientAssessment,

  async recordProgressReportAction(id, { id: actionId, kind, packageId }, actor) {
    await delay(180)
    const state = mutateSessionRecords(actor, 'client.recordProgressReportAction', db => {
      const staff = requireActiveActor(db, actor)
      const client = db.clients.find(item => item.id === id)
      if (!client || (!managesOperations(staff) && !clientAssignedToTrainer(client, staff.trainerId))) throw new Error('This client is unavailable for your account.')
      if (typeof actionId !== 'string' || !/^[a-zA-Z0-9_-]{1,120}$/.test(actionId) || !Object.hasOwn(PROGRESS_REPORT_ACTIONS, kind)) throw new Error('A valid progress report action is required.')
      db.progressReportEvents ??= []
      const existing = db.progressReportEvents.find(event => event.id === actionId)
      const reportPackageId = packageId === undefined ? (existing ? existing.packageId ?? null : client.package.id) : packageId
      if (reportPackageId !== null && !clientPackages(client).some(item => item.id === reportPackageId && (managesOperations(staff) || item.trainerId === staff.trainerId))) throw new Error('Report package not found.')
      if (existing) {
        if (existing.clientId !== id || existing.kind !== kind || (existing.packageId ?? null) !== (reportPackageId ?? null) || existing.by.id !== staff.id) throw new Error('This report action ID has already been used.')
        return
      }
      if (kind === 'csv_export') throw new Error('New progress reports must be exported as PDF.')
      const at = new Date().toISOString()
      db.progressReportEvents.push({ id: actionId, clientId: id, packageId: reportPackageId, kind, at, by: { id: staff.id, name: staff.name } })
    })
    return state.progressReportEvents.find(event => event.id === actionId)
  },

  async progressReportHistory(id, actor, packageId) {
    await delay()
    const db = mockDb.read()
    const staff = requireActiveActor(db, actor)
    if (!managesOperations(staff)) throw new Error('Report history is available to the owner or Admin.')
    if (!db.clients.some(client => client.id === id)) throw new Error('Client not found')
    return (db.progressReportEvents ?? []).filter(event => event.clientId === id && (packageId === undefined || (event.packageId ?? null) === packageId))
      .sort((a, b) => b.at.localeCompare(a.at) || b.id.localeCompare(a.id))
  },

  async saveFixedWeeklySchedule(id, slots, actor) {
    await delay(180)

    let outcome = 'applied'

    const state = mutateSessionRecords(actor, 'client.saveFixedWeeklySchedule', db => {
      const client = db.clients.find(item => item.id === id)
      if (!client) throw new Error('Client not found')

      const staff = requireActiveActor(db, actor)
      const nextSlots = copySlots(slots)
      const previousSlots = copySlots(client.fixedWeeklySchedule)
      weeklyScheduleChanges(db, client, nextSlots)
      if (sameSlots(previousSlots, nextSlots)) throw new Error('Change a weekly day or time before saving.')

      if (!managesOperations(staff)) {
        if (staff.role !== 'trainer' || staff.trainerId !== client.trainerId) {
          throw new Error('Only the assigned trainer can edit this client schedule.')
        }
        const trainer = db.trainers.find(item => item.id === staff.trainerId)
        if (!trainer || trainer.status !== 'active') throw new Error('Assigned trainer is not active.')
        if (trainer.approvalNeeded?.fixedWeeklySchedule !== false) throw new Error('Manage Schedules is disabled.')
      }
      const count = applyWeeklySchedule(db, client, nextSlots)
      appendSavedEditMessage(db, {
        clientId: client.id,
        trainerId: client.trainerId,
        title: `Weekly schedule updated · ${client.name}`,
        body: `${describeSlots(previousSlots)}\n→ ${describeSlots(nextSlots)}\n${count} session${count === 1 ? '' : 's'} moved.\nUpdated by ${staff.name}`,
        kind: 'schedule_update',
      })
    })

    return {
      outcome,
      client: state.clients.find(client => client.id === id),
    }
  },

  async deactivate(id, actor) {
    await delay(180)

    const state = mutateSessionRecords(actor, 'client.deactivate', db => {
      const staff = requireActiveActor(db, actor)
      if (!managesOperations(staff)) throw new Error('Only the owner or Admin can deactivate clients.')
      const client = db.clients.find(item => item.id === id)
      if (!client) throw new Error('Client not found')
      if (client.status === 'inactive') return

      client.status = 'inactive'
      const recipientTrainerIds = clientRecipients(client, db.trainers)
      client.deactivatedAt = new Date().toISOString()
      client.deactivatedBy = { id: staff.id, name: staff.name }
      for (const purchased of clientPackages(client)) deactivatePurchase(purchased, staff, client.deactivatedAt, 'client')

      db.messages.push({
        id: messageId('client-off'),
        createdAt: client.deactivatedAt,
        recipientTrainerIds,
        clientId: client.id,
        trainerId: client.trainerId,
        title: `${client.name} deactivated`,
        body: `${client.name} has been deactivated by ${staff.name} and is available in your client list for viewing only.`,
        kind: 'client_status',
        readBy: {},
      })

      db.messages.push({
        id: messageId('client-owner'),
        createdAt: new Date().toISOString(),
        recipientRole: 'owner',
        clientId: client.id,
        trainerId: client.trainerId,
        title: `${client.name} deactivated`,
        body: 'The client and their packages are inactive and remain viewable in Clients. Open the client’s Package tab to review Past Packages and, if needed, delete unacknowledged upcoming sessions. Reactivating the client restores packages disabled with this client and their retained sessions. Packages deactivated separately stay inactive; Recent session deletions can be undone from their Message within 24 hours.',
        kind: 'client_status',
        readBy: {},
      })
    })

    return state.clients.find(client => client.id === id)
  },

  async reactivate(id, actor, options = {}) {
    await delay(180)

    const state = mutateSessionRecords(actor, 'client.reactivate', db => {
      const client = db.clients.find(item => item.id === id)
      if (!client) throw new Error('Client not found')

      const staff = requireActiveActor(db, actor)
      if (!managesOperations(staff)) throw new Error('Only the owner or Admin can reactivate clients.')
      if (client.status !== 'inactive') return
      const at = new Date().toISOString()
      applyClientReactivationDates(db, client, options, staff, at)
      client.status = 'active'
      client.reactivatedAt = at
      client.reactivatedBy = { id: staff.id, name: staff.name }
      restoreClientPurchases(client, client.reactivatedAt, client.reactivatedBy)
      delete client.deactivatedAt

      db.messages.push({
        id: messageId('client-on'), recipientRole: 'owner',
        createdAt: new Date().toISOString(),
        recipientTrainerIds: clientRecipients(client, db.trainers),
        clientId: client.id,
        trainerId: client.trainerId,
        title: `${client.name} reactivated`,
        body: `${client.name} is active again and has returned to your assigned client list.`,
        kind: 'client_status',
        readBy: {},
      })
    })

    return state.clients.find(client => client.id === id)
  },
}
