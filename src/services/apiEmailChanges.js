import { ApiError } from './apiClient.js'
import { reconciledCommand } from './apiCommand.js'

const uuid = value => typeof value === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value)
function emailChangeState(value) {
  if (!value || !uuid(value.id) || typeof value.email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.email) || !['requested', 'sending', 'pending', 'verifying', 'completed', 'superseded'].includes(value.state) || typeof value.signedOut !== 'boolean' || (value.signedOut && value.state !== 'completed') || Object.keys(value).some(key => !['id', 'email', 'state', 'signedOut'].includes(key))) throw new ApiError('API_RESPONSE', 'The email verification state could not be verified. Check its status before continuing.')
  return value
}

export function emailCommands(http, actionSession, readSession = actionSession) {
  const request = reconciledCommand(http, actionSession, {
    label: 'Trainer email', roles: ['owner', 'admin', 'trainer'], path: input => `/api/trainers/${input.id}/email-change`, receiptPath: '/api/trainer-email-requests',
    bodyFor: ({ id: _id, ...body }) => body,
    validate(value, input) {
      const state = emailChangeState(value)
      if (state.email !== input.email) throw new ApiError('API_RESPONSE', 'The pending email does not match this request.')
      return state
    },
  })
  const personalEmail = (role, label) => reconciledCommand(http, actionSession, {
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
  const requestManagedAdminEmailChange = reconciledCommand(http, actionSession, {
    label: 'Admin login email', roles: ['owner'],
    path: input => `/api/staff/admins/${checkedId(input.id)}/email-change`,
    receiptPath: '/api/managed-admin-email-requests',
    bodyFor: ({ id: _id, ...body }) => body,
    validate(value, input) {
      const state = emailChangeState(value)
      if (state.email !== input.email.trim().toLowerCase() || state.signedOut) throw new ApiError('API_RESPONSE', 'Check the original Admin email request.')
      return state
    },
  })
  const pendingForSession = async (input, { sessionGeneration }, trainer = false, readPriority = 'foreground') => {
    const response = await http.get(trainer ? `/api/trainers/${checkedId(input.id)}/email-change` : '/auth/email-change', { expectedGeneration: sessionGeneration, sessionBound: true, readPriority })
    return pendingEmailState(response)
  }
  const act = async (action, input, generation) => {
    const id = checkedId(input.id)
    if (action === 'verify' && !/^[0-9]{6}$/.test(input.code)) throw new ApiError('INVALID_CODE', 'Enter the six-digit verification code.')
    const { sessionGeneration } = await actionSession(generation)
    return http.post(`/auth/email-change/${id}/${action}`, action === 'verify' ? { code: input.code } : {}, {
      csrf: true, expectedGeneration: sessionGeneration,
      accept(value) {
        const state = emailChangeState(value)
        if (state.id !== id || (action === 'cancel' && state.state !== 'superseded')) throw new ApiError('API_RESPONSE', 'The email verification request changed.')
        if (state.signedOut) http.clear()
        return state
      },
    })
  }
  return {
    requestManagedAdminEmailChange,
    async pendingManagedAdminEmailChange({ id }, generation) {
      const { user, sessionGeneration } = await readSession(generation)
      if (user.role !== 'owner') throw new ApiError('forbidden', 'Only the Owner can change an Admin login email.', 403)
      return pendingEmailState(await http.get(`/api/staff/admins/${checkedId(id)}/email-change`, { expectedGeneration: sessionGeneration, sessionBound: true }))
    },
    requestOwnerEmailChange: personalEmail('owner', 'Owner email'),
    requestAdminEmailChange: personalEmail('admin', 'Admin email'),
    request({ id, patch, expectedVersion }, generation) {
      if (!patch || !Object.keys(patch).every(key => ['email', 'supersedes'].includes(key)) || typeof patch.email !== 'string' || !Number.isSafeInteger(expectedVersion) || expectedVersion < 1) throw new ApiError('INVALID_REQUEST', 'Review the new email and reload the trainer before saving.')
      const email = patch.email.trim().toLowerCase()
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ApiError('INVALID_REQUEST', 'Enter a valid email address.')
      const correction = patch.supersedes === undefined ? {} : { supersedes: checkedId(patch.supersedes) }
      return request({ id: checkedId(id), email, expectedVersion, ...correction }, generation)
    },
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
