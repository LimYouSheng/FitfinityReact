import { mutateSessionRecords } from './sessionMutation.js'
import { canManageTrainerGrants, managesOperations, canEditTrainerRates } from '../app/permissions.js'
import { adminProjection } from '../app/adminProjection.js'
import { sessionIsInactive } from '../app/clientPackages.js'
import { requireActiveActor, sameAvailability, validateAvailability } from '../app/scheduleChanges.js'
import { delay, mockDb, requireDemoAuthenticatorSetup, staleRecord, trainerPermissions } from './mockDb.js'
import { activeTrainers, trainerSelectableForAvailability } from '../app/status.js'
import { appendSavedEditMessage, savedFields } from './editMessage.js'
import { buildTrainerRecord, nextTrainerId, normalizeTrainerEmail, trainerProfileDraft, trainerStepErrors, validateTrainerDraft } from '../app/trainerOnboarding.js'
import { requireSessionSlotAvailable } from '../app/bookingAvailability.js'
import { TRAINER_PERMISSIONS, APPROVAL_FIELDS, isTrainerGrant } from '../app/constants.js'

const selfFields = ['phone', 'birthday', 'gender', 'trainerType', 'qualifications']
const profileFields = [...selfFields, 'name', 'email', 'publicProfile']

// Legacy demo profiles begin at revision one. Compare inside the same mutation as the save.
function advanceProfile(trainer, expectedVersion) {
  const version = trainer.version ?? 1
  if (expectedVersion !== undefined && expectedVersion !== version) throw staleRecord('Trainer details changed.')
  trainer.version = version + 1
}

function messageId(prefix) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

export const trainerService = {
  async create(draft, actor) {
    await delay(180)
    let createdId

    const state = mutateSessionRecords(actor, 'trainer.create', db => {
      const manager = db.users.find(user => user.id === actor?.id)
      if (!managesOperations(actor) || !managesOperations(manager) || manager.role !== actor.role || (manager.status ?? 'active') !== 'active') {
        throw new Error('Only an active owner or Admin can create a trainer.')
      }
      if (!canManageTrainerGrants(manager) && APPROVAL_FIELDS.some(([field]) =>
        field === 'healthFormExchange' ? draft.approvalNeeded?.[field] === false :
          isTrainerGrant(field) ? draft.approvalNeeded?.[field] : draft.approvalNeeded?.[field] !== true
      )) throw new Error('Trainer permissions are restricted.')
      if (!canEditTrainerRates(manager) && Object.hasOwn(draft, 'rates')) throw new Error('Trainer pay rates are restricted.')
      const source = !canEditTrainerRates(manager) ? { ...draft, rates: { ...db.settings.trainerRates } } : draft
      const errors = validateTrainerDraft(source)
      if (errors.length) throw new Error(errors[0])
      const email = normalizeTrainerEmail(source.email)
      if ([...db.trainers, ...db.users].some(record => normalizeTrainerEmail(record.email) === email)) {
        throw new Error('This email already belongs to a trainer or staff account. Use a different email or reactivate the existing trainer.')
      }
      createdId = nextTrainerId(db.trainers, db.users)
      const trainer = buildTrainerRecord(source, createdId)
      trainer.approvalNeeded = trainerPermissions(trainer.approvalNeeded)
      trainer.awaitingFirstSignIn = true
      db.trainers.push(trainer)
      requireDemoAuthenticatorSetup(db, 'trainer', trainer.id)
      // Development identity only, so owner/trainer flows can be exercised before auth.
      db.users.push({ id: `u-${trainer.id}`, role: 'trainer', status: 'active', trainerId: trainer.id, name: trainer.name, email: trainer.email, profile: 'Trainer' })
      db.messages ??= []
      const createdAt = new Date().toISOString()
      db.messages.push({
        id: messageId('trainer-created-owner'), createdAt, recipientRole: 'owner', trainerId: trainer.id,
        title: `New trainer created: ${trainer.name}`,
        body: trainer.awaitingAvailability
          ? 'Trainer profile, rates and permissions saved. Availability is pending.'
          : 'Trainer profile, rates, availability and permissions saved.',
        kind: 'trainer_created', readBy: {},
      }, {
        id: messageId('trainer-created-self'), createdAt, recipientTrainerId: trainer.id, trainerId: trainer.id,
        title: 'Welcome to OneFitfinity',
        body: trainer.awaitingAvailability
          ? 'Add your availability to start receiving session assignments.'
          : 'Your profile is ready for client assignments.',
        kind: 'trainer_created', readBy: {},
      })
    })
    const created = state.trainers.find(trainer => trainer.id === createdId)
    return actor.role === 'admin' ? adminProjection(created, state.users.find(user => user.id === actor.id)) : created
  },

  async saveAvailability(id, blocks, actor, expectedVersion) {
    await delay(180)
    const nextAvailability = validateAvailability(blocks)
    let outcome = 'applied'
    const state = mutateSessionRecords(actor, 'trainer.saveAvailability', db => {
      const stored = requireActiveActor(db, actor)
      const trainer = db.trainers.find(item => item.id === id)
      if (stored.role !== 'trainer' || stored.trainerId !== id || trainer?.status !== 'active') {
        throw new Error('Only the active trainer can change their own availability.')
      }
      advanceProfile(trainer, expectedVersion)
      if (sameAvailability(trainer.availability, nextAvailability)) throw new Error('Change your availability before saving.')
      if (trainer.approvalNeeded?.availability !== false) throw new Error('Manage Schedules is disabled.')
      const describe = availability => Object.entries(availability).flatMap(([day, slots]) => slots.map(([from, to]) => `${day} ${from}–${to}`)).join(', ') || 'None'
      const previous = describe(trainer.availability)
      trainer.availability = nextAvailability
      if (Object.values(trainer.availability).some(slots => slots.length)) trainer.awaitingAvailability = false
      appendSavedEditMessage(db, { trainerId: id, title: `Availability updated · ${trainer.name}`,
        body: `${previous} → ${describe(nextAvailability)}\nUpdated by ${trainer.name}\nExisting bookings keep their scheduled times.`, kind: 'availability_update' })
    })
    return { outcome, trainer: state.trainers.find(item => item.id === id) }
  },

  async getAll() {
    await delay()
    return mockDb.read().trainers
  },

  async getActive() {
    await delay()
    return activeTrainers(mockDb.read().trainers)
  },

  async getById(id) {
    await delay()
    return mockDb.read().trainers.find(trainer => trainer.id === id) ?? null
  },

  isSelectableForAvailability(trainer) {
    return trainerSelectableForAvailability(trainer)
  },

  async update(id, patch, actor, expectedVersion) {
    await delay(180)
    const state = mutateSessionRecords(actor, 'trainer.update', db => {
      const staff = requireActiveActor(db, actor)
      if (Object.keys(patch).some(key => ![...profileFields, 'rates'].includes(key))) {
        throw new Error('Unsupported trainer profile field. Use the dedicated action for approvals, availability or status.')
      }
      if (Object.hasOwn(patch, 'rates') && !canEditTrainerRates(staff)) {
        throw new Error('Trainer pay rates are restricted.')
      }
      const trainer = db.trainers.find(item => item.id === id)
      if (!trainer) throw new Error('Trainer not found')
      if (!managesOperations(staff) && (staff.role !== 'trainer' || staff.trainerId !== id || trainer.status !== 'active' || Object.keys(patch).some(field => !selfFields.includes(field)))) {
        throw new Error('Only the active assigned trainer can edit their profile; name changes require the owner or Admin.')
      }
      advanceProfile(trainer, expectedVersion)
      const changes = { ...patch }
      if (profileFields.some(key => Object.hasOwn(changes, key))) {
        const errors = trainerStepErrors(trainerProfileDraft({ ...trainer, ...changes }, db.settings), 'general', { requireComplete: false, existingEmail: trainer.email })
        if (Object.keys(errors).length) throw new Error(Object.values(errors)[0])
        if (Object.hasOwn(changes, 'email')) {
          changes.email = normalizeTrainerEmail(changes.email)
          if (db.trainers.some(item => item.id !== id && normalizeTrainerEmail(item.email) === changes.email) || db.users.some(item => item.trainerId !== id && normalizeTrainerEmail(item.email) === changes.email)) throw new Error('This email already belongs to a trainer or staff account.')
          for (const user of db.users.filter(item => item.trainerId === id)) user.email = changes.email
        }
      }
      if (Object.hasOwn(changes, 'rates')) {
        const errors = trainerStepErrors(changes, 'rates')
        if (Object.keys(errors).length) throw new Error(Object.values(errors)[0])
      }
      if (Object.hasOwn(changes, 'name')) {
        if (typeof changes.name !== 'string' || !changes.name.trim()) throw new Error('Enter a trainer name.')
        changes.name = changes.name.trim()
        for (const user of db.users.filter(item => item.trainerId === id)) user.name = changes.name
      }
      const fields = Object.fromEntries(Object.entries(changes).filter(([key, value]) => key !== 'email' && JSON.stringify(value) !== JSON.stringify(trainer[key])))
      const rates = Object.keys(changes.rates ?? {}).filter(key => changes.rates[key] !== trainer.rates?.[key])
      Object.assign(trainer, changes)
      if (!Object.keys(fields).length) return
      appendSavedEditMessage(db, {
        trainerId: trainer.id,
        title: Object.hasOwn(patch, 'rates') ? `Session rates updated · ${trainer.name}` : `Trainer details saved: ${trainer.name}`,
        body: `Changed · ${rates.length ? rates.map(key => key === 'peak' ? 'Peak' : 'Off-peak').join(', ') : savedFields(fields)}\nUpdated by ${staff.name}`,
        kind: Object.hasOwn(patch, 'rates') ? 'trainer_rates' : 'trainer_profile',
      })
    })
    const updated = state.trainers.find(trainer => trainer.id === id)
    return actor?.role === 'admin' ? adminProjection(updated, state.users.find(user => user.id === actor.id)) : updated
  },

  async updateAutonomy(id, approvalNeeded, actor, expectedVersion) {
    await delay(180)
    const state = mutateSessionRecords(actor, 'trainer.updateAutonomy', db => {
      const staff = requireActiveActor(db, actor)
      if (!canManageTrainerGrants(staff)) throw new Error('Trainer permissions are restricted.')
      if (!approvalNeeded || Object.keys(approvalNeeded).length !== APPROVAL_FIELDS.length ||
          APPROVAL_FIELDS.some(([field]) => typeof approvalNeeded[field] !== 'boolean')) throw new Error('Set all Trainer permissions.')
      const trainer = db.trainers.find(item => item.id === id)
      if (!trainer) throw new Error('Trainer not found')
      advanceProfile(trainer, expectedVersion)
      const previous = trainerPermissions(trainer.approvalNeeded)
      trainer.approvalNeeded = trainerPermissions(approvalNeeded)
      const details = TRAINER_PERMISSIONS.filter(([key]) => previous[key] !== trainer.approvalNeeded[key])
        .map(([key, label]) => `${label} · ${(isTrainerGrant(key) ? trainer.approvalNeeded[key] : !trainer.approvalNeeded[key]) ? 'Enabled' : 'Disabled'}`)
      if (!details.length) return
      appendSavedEditMessage(db, {
        trainerId: trainer.id,
        kind: 'trainer_permissions', title: `Permissions updated · ${trainer.name}`,
        body: [...details, `Updated by ${staff.name}`].join('\n'),
      })
    })
    return state.trainers.find(trainer => trainer.id === id)
  },

  async deactivate(id, replacements = {}, actor) {
    await delay(220)

    const state = mutateSessionRecords(actor, 'trainer.deactivate', db => {
      const staff = requireActiveActor(db, actor)
      if (!managesOperations(staff)) throw new Error('Only the owner or Admin can deactivate a trainer.')
      const trainer = db.trainers.find(item => item.id === id)
      if (!trainer) throw new Error('Trainer not found')

      const remaining = db.sessions.filter(session =>
        session.trainerId === id &&
        !sessionIsInactive(db.clients.find(client => client.id === session.clientId), session) &&
        !['completed', 'cancelled'].includes(session.status)
      )

      const changes = remaining.map(session => {
        const replacementId = replacements[session.id]
        if (replacementId === null) return { ...session, trainerId: null }
        const replacement = db.trainers.find(item => item.id === replacementId)

        if (!replacement || replacement.id === id || replacement.status !== 'active') {
          throw new Error('Choose an active trainer or Assign Later for each remaining session.')
        }
        return { ...session, trainerId: replacement.id }
      })
      const changedById = new Map(changes.map(session => [session.id, session]))
      const calendar = { ...db, sessions: db.sessions.map(session => changedById.get(session.id) ?? session) }
      for (const session of changes) requireSessionSlotAvailable(calendar, session)

      for (const session of remaining) {
        const replacementId = changedById.get(session.id).trainerId
        session.trainerId = replacementId

      }
      for (const replacementId of new Set(remaining.map(row => row.trainerId).filter(Boolean))) {
        const rows = remaining.filter(row => row.trainerId === replacementId)
        db.messages.push({ id: messageId('reassign'), createdAt: new Date().toISOString(),
          recipientTrainerId: replacementId, trainerId: replacementId,
          ...(rows.length === 1 ? { sessionId: rows[0].id } : {}),
          title: `${rows.length} session${rows.length === 1 ? '' : 's'} reassigned to you`,
          body: `Assigned by ${staff.name}\nReview your upcoming sessions.`, kind: 'assignment', readBy: {} })
      }

      const deferred = remaining.filter(row => row.trainerId === null).length
      advanceProfile(trainer)
      trainer.status = 'inactive'
      trainer.deactivatedAt = new Date().toISOString()

      db.users
        .filter(user => user.trainerId === id)
        .forEach(user => { user.status = 'inactive' })

      db.messages.push({
        id: messageId('trainer-off'),
        createdAt: new Date().toISOString(),
        recipientRole: 'owner',
        trainerId: trainer.id,
        title: `Trainer deactivated · ${trainer.name}`,
        body: deferred ? `${remaining.length - deferred} reassigned, ${deferred} ${deferred === 1 ? 'needs a trainer' : 'need a trainer'}.\nDeactivated by ${staff.name}` : `${remaining.length} upcoming session${remaining.length === 1 ? '' : 's'} reassigned.\nDeactivated by ${staff.name}`,
        kind: 'trainer_status',
        readBy: {},
      })
    })

    return state.trainers.find(trainer => trainer.id === id)
  },

  async reactivate(id, actor) {
    await delay(180)
    const state = mutateSessionRecords(actor, 'trainer.reactivate', db => {
      const staff = requireActiveActor(db, actor)
      if (!managesOperations(staff)) throw new Error('Only the owner or Admin can reactivate trainers.')
      const trainer = db.trainers.find(item => item.id === id)
      if (!trainer) throw new Error('Trainer not found')

      advanceProfile(trainer)
      trainer.status = 'active'
      delete trainer.deactivatedAt

      db.users
        .filter(user => user.trainerId === id)
        .forEach(user => { user.status = 'active' })

      db.messages.push({
        id: messageId('trainer-on'), recipientTrainerId: trainer.id,
        createdAt: new Date().toISOString(),
        recipientRole: 'owner',
        trainerId: trainer.id,
        title: `Trainer reactivated · ${trainer.name}`,
        body: `Reactivated by ${staff.name}`,
        kind: 'trainer_status',
        readBy: {},
      })
    })

    return state.trainers.find(trainer => trainer.id === id)
  },
}
