import { validInterval } from '../utils/scheduleTime.js'
import { validSessionDate } from '../app/sessionRules.js'
import { adminMessageAllowed } from '../app/adminProjection.js'
import { ApiError } from './apiClient.js'
import { reconciledCommand } from './apiCommand.js'

const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const uuid = value => typeof value === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value)
const version = value => Number.isSafeInteger(value) && value >= 0
const timestamp = value => typeof value === 'string' && Number.isFinite(Date.parse(value))
const fail = () => { throw new ApiError('API_RESPONSE', 'The personal message could not be verified. Reload before continuing.') }
const clock = value => { if (typeof value !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d(:00)?$/.test(value)) fail(); return value.slice(0, 5) }

function messageReadState(value, strict = true) {
  if (!value || !uuid(value.id) || !version(value.version) || typeof value.read !== 'boolean'
    || (value.read ? !timestamp(value.readAt) || value.version === 0 : value.readAt !== null)
    || (strict && Object.keys(value).some(key => !['id', 'version', 'read', 'readAt'].includes(key)))) fail()
  return { id: value.id, version: value.version, read: value.read, readAt: value.readAt }
}

function proposal(value) {
  if (!value || !uuid(value.id) || !uuid(value.trainer_id) || !version(value.version) || !value.version
    || !version(value.expected_version) || !value.expected_version
    || !['session_time', 'session_trainer', 'session_postpone', 'fixed_weekly_schedule', 'trainer_availability'].includes(value.kind)
    || !['pending', 'approved', 'rejected', 'cancelled', 'superseded'].includes(value.status)
    || !['client_id', 'purchase_id', 'session_id', 'replacement_trainer_id'].every(key => value[key] === null || uuid(value[key]))
    || typeof value.resolution_note !== 'string' || (value.status === 'pending' ? value.resolved_at !== null : !timestamp(value.resolved_at))
    || Object.keys(value).some(key => !['id', 'version', 'kind', 'status', 'trainer_id', 'client_id', 'purchase_id', 'session_id', 'expected_version', 'replacement_trainer_id', 'old_date', 'old_start', 'old_end', 'new_date', 'new_start', 'new_end', 'resolved_at', 'resolution_note', 'resolved_by', 'slots'].includes(key))
    || !Array.isArray(value.slots)) fail()
  if (value.resolved_by != null && !validActor(value.resolved_by)) fail()
  if (value.status === 'pending' && value.resolved_by != null) fail()
  const slots = value.slots.map(slot => {
    if (!slot || Object.keys(slot).some(key => !['side', 'slot_identity', 'weekday', 'starts_at', 'ends_at'].includes(key)) || !['old', 'new'].includes(slot.side) || !uuid(slot.slot_identity) || !Number.isInteger(slot.weekday) || !days[slot.weekday]) fail()
    const from = clock(slot.starts_at), to = clock(slot.ends_at)
    if (!validInterval(from, to)) fail()
    return { side: slot.side, id: slot.slot_identity, day: days[slot.weekday], from, to }
  })
  const result = { type: value.kind, trainerId: value.trainer_id, clientId: value.client_id, clientPackageId: value.purchase_id, sessionId: value.session_id }
  if (value.kind === 'trainer_availability') {
    for (const [side, field] of [['old', 'oldAvailability'], ['new', 'newAvailability']]) result[field] = Object.fromEntries(days.map(day => [day, slots.filter(slot => slot.side === side && slot.day === day).map(slot => [slot.from, slot.to])]))
  } else if (value.kind === 'fixed_weekly_schedule') {
    if (!value.client_id || !value.purchase_id) fail()
    result.oldSlots = slots.filter(slot => slot.side === 'old')
    result.newSlots = slots.filter(slot => slot.side === 'new')
    if (!result.oldSlots.length || result.oldSlots.length !== result.newSlots.length) fail()
  } else {
    if (!value.session_id || !value.client_id || !value.purchase_id) fail()
    if (value.kind === 'session_postpone') {
      if (!validSessionDate(value.old_date) || [value.new_date, value.new_start, value.new_end].some(field => field !== null)) fail()
      const before = { scheduleState: 'scheduled', date: value.old_date, from: clock(value.old_start), to: clock(value.old_end) }
      if (!validInterval(before.from, before.to)) fail()
      result.previous = before
      result.changes = [{ sessionId: value.session_id, before, next: { scheduleState: 'open', date: '', from: '', to: '' } }]
    } else if (value.kind === 'session_time') {
      if (!validSessionDate(value.new_date)) fail()
      const previousOpen = [value.old_date, value.old_start, value.old_end].every(field => field === null)
      if (!previousOpen && !validSessionDate(value.old_date)) fail()
      result.previous = previousOpen ? { scheduleState: 'open', date: '', from: '', to: '' } : { date: value.old_date, from: clock(value.old_start), to: clock(value.old_end) }
      result.next = { date: value.new_date, from: clock(value.new_start), to: clock(value.new_end) }
      if ((!previousOpen && !validInterval(result.previous.from, result.previous.to)) || !validInterval(result.next.from, result.next.to)) fail()
    } else {
      if (!value.replacement_trainer_id || value.replacement_trainer_id === value.trainer_id) fail()
      result.previousTrainerId = value.trainer_id
      result.replacementTrainerId = value.replacement_trainer_id
    }
  }
  return result
}

export function personalMessage(value, user) {
  const state = messageReadState(value, false)
  const links = ['clientId', 'purchaseId', 'sessionId', 'trainerId', 'requestId', 'exerciseId', 'packageId', 'contentId']
  const keys = ['id', 'version', 'read', 'readAt', 'recipientUserId', 'kind', 'title', 'body', 'createdAt', 'actorId', 'actorName', ...links, 'remunerationCycle', 'request', 'renewalStatus', 'renewalDismissal', 'undo', 'reversedAt']
  if (Object.keys(value).some(key => !keys.includes(key)) || value.recipientUserId !== user.id
    || !uuid(value.actorId) || !['kind', 'title', 'actorName'].every(key => typeof value[key] === 'string' && value[key].trim())
    || typeof value.body !== 'string' || !timestamp(value.createdAt) || !links.every(key => value[key] === null || uuid(value[key]))
    || (value.remunerationCycle !== null && !/^\d{4}-(0[1-9]|1[0-2])$/.test(value.remunerationCycle))
    || (value.kind === 'renewal' ? !['active', 'renewed', 'removed'].includes(value.renewalStatus) : value.renewalStatus !== null)
    || (user.role === 'admin' && !adminMessageAllowed(value, user))) fail()
  if (value.renewalStatus === 'removed' ? !validDismissal(value.renewalDismissal) : value.renewalDismissal !== null) fail()
  if (value.reversedAt != null && (!timestamp(value.reversedAt) || !value.requestId)) fail()
  if (value.undo != null && (!uuid(value.undo.id) || !['package_deletion', 'session_change'].includes(value.undo.kind) || !Number.isSafeInteger(value.undo.count) || value.undo.count < (value.undo.kind === 'package_deletion' ? 1 : 0) || !timestamp(value.undo.expiresAt) || !['available', 'undone', 'expired'].includes(value.undo.status) || value.undo.kind === 'package_deletion' && !['owner', 'admin'].includes(user.role))) fail()
  if (value.requestId ? value.request?.id !== value.requestId : value.request !== null) fail()
  const undo = value.undo?.kind === 'package_deletion' && !user.approvalNeeded?.clientPackages ? value.undo : null
  return { ...value, ...state, ...(value.undo && { undo }), ...(value.request ? { request: proposal(value.request), status: value.reversedAt ? 'reversed' : value.request.status, requestVersion: value.request.version, ...(value.request.status === 'cancelled' && value.request.resolved_by ? { cancelledAt: value.request.resolved_at, cancelledBy: value.request.resolved_by } : {}) } : {}) }
}

const validActor = value => value && uuid(value.id) && typeof value.name === 'string' && value.name.trim() && Object.keys(value).every(key => ['id', 'name'].includes(key))

function cancellationState(value) {
  if (!value || !uuid(value.id) || !version(value.version) || !value.version || value.status !== 'cancelled' || !timestamp(value.at) || !validActor(value.by) || Object.keys(value).some(key => !['id', 'version', 'status', 'at', 'by'].includes(key))) fail()
  return value
}

export function resolutionState(value) {
  if (!value || !uuid(value.id) || !version(value.version) || !value.version || !['approved', 'rejected'].includes(value.status) || !timestamp(value.at) || !validActor(value.by) || Object.keys(value).some(key => !['id', 'version', 'status', 'at', 'by'].includes(key))) fail()
  return value
}

const validDismissal = value => value && timestamp(value.at) && uuid(value.by?.id) && typeof value.by.name === 'string' && value.by.name.trim()
  && Object.keys(value).every(key => ['at', 'by'].includes(key)) && Object.keys(value.by).every(key => ['id', 'name'].includes(key))

export function renewalState(value) {
  if (!value || !uuid(value.id) || !['removed', 'renewed'].includes(value.renewalStatus)
    || Object.keys(value).some(key => !['id', 'renewalStatus', 'renewalDismissal', 'undo', 'reversedAt'].includes(key))
    || (value.renewalStatus === 'removed' ? !validDismissal(value.renewalDismissal) : value.renewalDismissal !== null)) fail()
  return value
}

/** Always recheck the single recipient-scoped row, even for very large inboxes. */
export async function readMessageSubject(http, id, session) {
  const value = await http.get(`/api/portal/inbox?subject=${id}`, { expectedGeneration: session.sessionGeneration, sessionBound: true })
  const identity = http.acceptSession(value?.identity, { adopt: false })
  if (identity.dailyMfa && identity.dailyMfa.state !== 'ready') throw new ApiError('DAILY_MFA_REQUIRED', 'Verify your authenticator to continue.', 423)
  if (value?.subject !== id || !Array.isArray(value.items) || value.items.length !== 1 || value.items[0]?.id !== id) fail()
  const item = personalMessage(value.items[0], identity.user)
  if (item.kind === 'renewal' && value.context != null) {
    const { canDismissRenewal, renewalClientVersion } = value.context
    if (canDismissRenewal !== (renewalClientVersion !== null) ||
        (canDismissRenewal && (!version(renewalClientVersion) || !renewalClientVersion))) fail()
    return { ...item, canDismissRenewal, renewalClientVersion }
  }
  return item
}

export function messageCommands(http, actionSession) {
  const save = reconciledCommand(http, actionSession, {
    scopeFor: input => input.id,
    label: 'Message read state', roles: ['owner', 'admin', 'trainer'],
    path: input => `/api/messages/${input.id}/read-state`, receiptPath: '/api/message-read-saves',
    bodyFor: ({ expectedVersion, read }) => ({ expectedVersion, read }),
    validate(value, input) {
      const result = messageReadState(value)
      if (result.id !== input.id || result.version !== input.expectedVersion + 1 || result.read !== input.read) fail()
      return result
    },
  })
  const dismiss = reconciledCommand(http, actionSession, {
    scopeFor: input => input.id,
    label: 'Renewal dismissal', roles: ['owner', 'admin', 'trainer'],
    path: input => `/api/messages/${input.id}/dismiss-renewal`, receiptPath: '/api/renewal-dismissal-saves',
    bodyFor: ({ expectedClientVersion }) => ({ expectedClientVersion }),
    validate(value, input) { const result = renewalState(value); if (result.id !== input.id) fail(); return result },
  })
  const cancel = reconciledCommand(http, actionSession, {
    scopeFor: input => input.id,
    label: 'Request cancellation', roles: ['trainer'],
    path: input => `/api/requests/${input.id}/cancel`, receiptPath: '/api/request-cancellations',
    bodyFor: ({ expectedVersion }) => ({ expectedVersion }),
    validate(value, input) { const result = cancellationState(value); if (result.id !== input.id || ![input.expectedVersion, input.expectedVersion + 1].includes(result.version)) fail(); return result },
  })
  const resolve = reconciledCommand(http, actionSession, {
    scopeFor: input => input.id,
    label: 'Request decision', roles: ['owner', 'admin'],
    path: input => `/api/requests/${input.id}/resolve`, receiptPath: '/api/request-resolutions',
    bodyFor: ({ expectedVersion, decision }) => ({ expectedVersion, decision }),
    validate(value, input) {
      const result = resolutionState(value)
      if (result.id !== input.id || result.version !== input.expectedVersion + 1 || result.status !== input.decision) fail()
      return result
    },
  })
  // A private receipt can be absent when a different operator has already
  // settled the message. Retire only the specific attempt we just checked.
  const subject = (command, pending) => command === save || command === dismiss ? pending.id : pending.messageId
  const superseded = (command, pending, item) => {
    if (command === save) return item.id === pending.id && item.version > pending.expectedVersion
    if (command === dismiss) return item.id === pending.id && item.kind === 'renewal' &&
      (item.renewalStatus !== 'active' || item.canDismissRenewal === false || item.renewalClientVersion > pending.expectedClientVersion)
    return item.requestId === pending.id && (item.status !== 'pending' || item.requestVersion > pending.expectedVersion)
  }
  const retireOriginal = (command, pending, generation) => {
    if (JSON.stringify(command.pendingInput(generation, pending.id)) === JSON.stringify(pending)) {
      command.retireForGrantLoss(generation, pending.id)
    }
  }
  const reconcile = async (session, command, pending, passive = false) => {
    const generation = session.sessionGeneration
    const result = await command.reconcile(generation, { scope: pending.id, receiptSession: async () => session })
    if (result || !command.hasPending(generation, pending.id)) return
    const id = subject(command, pending)
    if (!id) return
    let current
    try { current = await readMessageSubject(http, id, session) }
    catch (error) {
      if (error.status !== 404 || error.code !== 'not_found') throw error
      retireOriginal(command, pending, generation)
      if (!passive) throw error
      return
    }
    if (superseded(command, pending, current)) retireOriginal(command, pending, generation)
  }
  const submit = async (command, { retryOnly, ...input }, generation) => {
    const pending = command.pendingInput(generation, input.id)
    if (pending && !retryOnly && input.expectedClientVersion > pending.expectedClientVersion) {
      const session = await actionSession(generation)
      if (session.readCaching) await reconcile(session, command, pending)
    }
    return command(input, generation, { retryOnly })
  }
  const commands = {
    resolve(input, generation) {
      if (!uuid(input.id) || (input.messageId !== undefined && !uuid(input.messageId)) || !version(input.expectedVersion) || !input.expectedVersion || !['approved', 'rejected'].includes(input.decision)) throw new ApiError('INVALID_REQUEST', 'Reload the request before deciding it.')
      return submit(resolve, input, generation)
    },
    cancel(input, generation) {
      if (!uuid(input.id) || (input.messageId !== undefined && !uuid(input.messageId)) || !version(input.expectedVersion) || !input.expectedVersion) throw new ApiError('INVALID_REQUEST', 'Reload the request before cancelling it.')
      return submit(cancel, input, generation)
    },
    dismiss(input, generation) {
      if (!uuid(input.id) || !version(input.expectedClientVersion) || !input.expectedClientVersion) throw new ApiError('INVALID_REQUEST', 'Reload the client before removing this renewal follow-up.')
      return submit(dismiss, input, generation)
    },
    async save({ id, expectedVersion }, read, generation) {
      if (!uuid(id) || !version(expectedVersion)) throw new ApiError('INVALID_REQUEST', 'Reload the message before changing its read state.')
      const pending = save.pendingInput(generation, id)
      if (pending && pending.expectedVersion < expectedVersion) await reconcile(await actionSession(generation), save, pending)
      return save({ id, expectedVersion, read }, generation)
    },
    // Reuse only the current aggregate's identity; HTTP reads still enforce its generation.
    async reconcileForSession(session) {
      if (session.sessionGeneration !== http.generation()) throw new ApiError('SESSION_CHANGED', 'Your sign-in changed. Reload before continuing.')
      const unresolved = []
      for (const command of [save, dismiss, resolve, cancel]) {
        for (const pending of command.pendingInputs(session.sessionGeneration)) {
          try {
            if (session.readCaching) await reconcile(session, command, pending, true)
            else if (!await command.reconcile(session.sessionGeneration, { scope: pending.id, receiptSession: async () => session })) {
              unresolved.push({ command, pending })
            }
          } catch (error) {
            // A receipt outage must not settle a write or block other messages.
            if (!['NETWORK_ERROR', 'SAVE_UNCERTAIN'].includes(error.code) && error.status !== 429 && !(error.status >= 500)) throw error
          }
        }
      }
      return unresolved
    },
    async readForSession(session) {
      const unresolved = await commands.reconcileForSession(session)
      const value = await http.get('/api/messages', { expectedGeneration: session.sessionGeneration })
      if (!Array.isArray(value) || value.length > 2000) fail()
      const messages = value.map(row => personalMessage(row, session.user))
      if (new Set(messages.map(row => row.id)).size !== messages.length) fail()
      for (const { command, pending } of unresolved) {
        const current = messages.find(row => row.id === subject(command, pending))
        if (!current) continue
        const item = command === dismiss ? { ...current,
          renewalClientVersion: session.clients?.find(client => client.id === current.clientId)?.version,
        } : current
        if (superseded(command, pending, item)) retireOriginal(command, pending, session.sessionGeneration)
      }
      return { messages }
    },
  }
  return commands
}
