import { validVerificationCode } from '../app/staffAuthentication.js'
import { validStaffEmail } from '../app/contact.js'
import { ApiError } from './apiClient.js'
import { reconciledCommand } from './apiCommand.js'
import { interruptedWrite } from './confirmReceipt.js'

const uuid = value => typeof value === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value)
function emailChangeState(value) {
  if (!value || !uuid(value.id) || typeof value.email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.email) || !['requested', 'sending', 'pending', 'verifying', 'completed', 'superseded'].includes(value.state) || typeof value.signedOut !== 'boolean' || (value.signedOut && value.state !== 'completed') || Object.keys(value).some(key => !['id', 'email', 'state', 'signedOut'].includes(key))) throw new ApiError('API_RESPONSE', 'The email verification state could not be verified. Check its status before continuing.')
  return value
}

export function emailCommands(http, actionSession, readSession = actionSession) {
  // A request receipt includes completed and superseded states. Profiles opened
  // later may only have a pending-status GET. An empty status is never proof.
  const reservations = new Map()
  let reservationGeneration
  const remember = (change, generation, path, receipt = false) => {
    if (!change || !http.confirmReceipt || generation !== http.generation()) return change
    if (reservationGeneration !== generation) { reservations.clear(); reservationGeneration = generation }
    const previous = reservations.get(change.id)
    if (['completed', 'superseded'].includes(change.state)) reservations.delete(change.id)
    else reservations.set(change.id, { state: change.state, ...(previous?.receipt && !receipt
      ? { path: previous.path, receipt: true } : { path, receipt }) })
    return change
  }
  const reserve = config => {
    // Each command retains one key across deliberate retries.
    const accepted = (change, _input, generation, key) => remember(change, generation, config.receiptPath + '/' + key, true)
    const save = reconciledCommand(http, actionSession, { ...config, needKey: true,
      committed: accepted, reconciled: accepted })
    const submit = async ({ retryOnly, ...input }, generation) => {
      if (!validStaffEmail(input.email)) throw new ApiError('INVALID_REQUEST', 'Enter a valid email address.')
      if (!Number.isSafeInteger(input.expectedVersion) || input.expectedVersion < 1) throw new ApiError('INVALID_REQUEST', 'Review the current profile before changing the email address.')
      if (input.supersedes !== undefined) checkedId(input.supersedes)
      if (input.id !== undefined) checkedId(input.id)
      return save({ ...input, email: input.email.trim().toLowerCase() }, generation, { retryOnly })
    }
    return Object.assign(submit, { recovery: save })
  }
  const request = reserve({
    scopeFor: input => input.id, label: 'Trainer email', roles: ['owner', 'admin', 'trainer'], path: input => `/api/trainers/${input.id}/email-change`, receiptPath: '/api/trainer-email-requests',
    bodyFor: ({ id: _id, ...body }) => body,
    validate(value, input) {
      const state = emailChangeState(value)
      if (state.email !== input.email) throw new ApiError('API_RESPONSE', 'The pending email does not match this request.')
      return state
    },
  })
  const personalEmail = (role, label) => reserve({
    label, roles: [role], path: () => `/api/${role}-profile/email-change`, receiptPath: `/api/${role}-email-requests`,
    validate(value, input) {
      const state = emailChangeState(value)
      if (state.email !== input.email.trim().toLowerCase()) throw new ApiError('API_RESPONSE', 'The pending email does not match this request.')
      return state
    },
  })
  const checkedId = id => {
    if (!uuid(id)) throw new ApiError('INVALID_REQUEST', 'Reload the email verification request.')
    return id
  }
  const requestManagedAdminEmailChange = reserve({
    scopeFor: input => input.id, label: 'Admin login email', roles: ['owner'],
    path: input => `/api/staff/admins/${checkedId(input.id)}/email-change`,
    receiptPath: '/api/managed-admin-email-requests',
    bodyFor: ({ id: _id, ...body }) => body,
    validate(value, input) {
      const state = emailChangeState(value)
      if (state.email !== input.email.trim().toLowerCase() || state.signedOut) throw new ApiError('API_RESPONSE', 'We couldn’t confirm the Admin email request.')
      return state
    },
  })
  const pendingForSession = async (input, { sessionGeneration }, trainer = false, readPriority = 'foreground') => {
    const path = trainer ? `/api/trainers/${checkedId(input.id)}/email-change` : '/auth/email-change'
    const response = await http.get(path, { expectedGeneration: sessionGeneration, sessionBound: true, readPriority })
    return remember(pendingEmailState(response), sessionGeneration, path)
  }
  const act = async (action, input, generation) => {
    const id = checkedId(input.id)
    if (action === 'verify' && !validVerificationCode(input.code)) throw new ApiError('INVALID_CODE', 'Enter the six-digit verification code.')
    let sessionGeneration
    try { sessionGeneration = (await actionSession(generation)).sessionGeneration }
    catch (error) {
      // No email action reached the provider. An earlier unresolved attempt stays unresolved.
      throw Object.assign(error, { commandPending: false })
    }
    const original = reservationGeneration === sessionGeneration && reservations.get(id)
    let value
    try {
      value = await http.post(`/auth/email-change/${id}/${action}`, action === 'verify' ? { code: input.code } : {}, {
        csrf: true, expectedGeneration: sessionGeneration,
        accept(value) {
          const state = emailChangeState(value)
          if (state.id !== id || (action === 'cancel' && state.state !== 'superseded')) throw new ApiError('API_RESPONSE', 'The email verification request changed.')
          if (state.signedOut) http.clear()
          return state
        },
      })
    } catch (error) {
      if (!original || (!interruptedWrite(error) && error.code !== 'AUTH_BUSY')) throw error
      // A resend can start and finish in 'pending'. Only a transition proves
      // delivery. Never replay a code or call the provider's reconciliation POST.
      let sending = original.state === 'requested' || original.state === 'sending'
      const receipt = await http.confirmReceipt(async signal => {
        let response
        try {
          response = await http.get(original.path, { expectedGeneration: sessionGeneration,
            sessionBound: true, authenticated: false, readPriority: 'recovery', signal })
        } catch (failure) {
          if (failure.code === 'not_found') return { found: false }
          throw failure
        }
        const current = original.receipt ? emailChangeState(response) : pendingEmailState(response)
        if (current?.id !== id) return { found: false }
        if (current.state === 'sending') sending = true
        const found = action === 'cancel' ? current.state === 'superseded'
          : current.state === 'completed' || (action === 'send' && sending && current.state === 'pending')
        return { found, result: current }
      }, () => sessionGeneration === http.generation())
      if (!receipt) throw error
      value = receipt.result
    }
    return original ? remember(value, sessionGeneration, original.path, original.receipt) : value
  }
  return {
    requestManagedAdminEmailChange,
    async pendingManagedAdminEmailChange({ id }, generation) {
      const { user, sessionGeneration } = await readSession(generation)
      if (user.role !== 'owner') throw new ApiError('forbidden', 'Only the Owner can change an Admin login email.', 403)
      const path = `/api/staff/admins/${checkedId(id)}/email-change`
      const response = await http.get(path, { expectedGeneration: sessionGeneration, sessionBound: true })
      return remember(pendingEmailState(response), sessionGeneration, path)
    },
    requestOwnerEmailChange: personalEmail('owner', 'Owner email'),
    requestAdminEmailChange: personalEmail('admin', 'Admin email'),
    request: Object.assign(({ id, patch, expectedVersion, retryOnly }, generation) => {
      if (!patch || !Object.keys(patch).every(key => ['email', 'supersedes'].includes(key)) || typeof patch.email !== 'string' || !Number.isSafeInteger(expectedVersion) || expectedVersion < 1) throw new ApiError('INVALID_REQUEST', 'Review the new email and reload the trainer before saving.')
      const correction = patch.supersedes === undefined ? {} : { supersedes: checkedId(patch.supersedes) }
      return request({ id: checkedId(id), email: patch.email, expectedVersion, ...correction, retryOnly }, generation)
    }, { recovery: request.recovery }),
    pendingEmailForSession: (session, readPriority) => pendingForSession({}, session, false, readPriority),
    pendingEmailChange: async (input, generation) => pendingForSession(input, await readSession(generation)),
    pendingTrainerEmailChange: async (input, generation) => pendingForSession(input, await readSession(generation), true),
    sendEmailCode: (input, generation) => act('send', input, generation),
    verifyEmailChange: (input, generation) => act('verify', input, generation),
    cancelEmailChange: (input, generation) => act('cancel', input, generation),
    reconcileEmailChange: (input, generation) => act('reconcile', input, generation),
  }
}

export function pendingEmailState(response) {
  if (!response || Object.keys(response).length !== 1 || !Object.hasOwn(response, 'change')) throw new ApiError('API_RESPONSE', 'The pending email could not be loaded.')
  return response.change === null ? null : emailChangeState(response.change)
}
