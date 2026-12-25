import { getProtectedMedia } from './apiLibraryMedia.js'
import { ApiError } from './apiClient.js'
import { reconciledCommand } from './apiCommand.js'
import { ADMIN_APPROVAL_FIELDS } from '../app/adminApprovals.js'

const uuid = value => typeof value === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value)
export function verifiedAdminRequest(value) {
  if (!value || !uuid(value.id) || !uuid(value.actorId) || !Number.isSafeInteger(value.version) || value.version < 1 ||
      typeof value.actorName !== 'string' || !value.actorName.trim() || typeof value.operation !== 'string' ||
      !ADMIN_APPROVAL_FIELDS.some(([area]) => area === value.area) || !value.body || typeof value.body !== 'object' || Array.isArray(value.body) ||
      !['pending', 'approved', 'rejected', 'cancelled'].includes(value.status) || !Number.isFinite(Date.parse(value.createdAt)) ||
      (value.status === 'pending' ? value.resolvedAt !== null || value.resolvedBy !== null : !Number.isFinite(Date.parse(value.resolvedAt)) || !uuid(value.resolvedBy))) {
    throw new ApiError('API_RESPONSE', 'The approval request could not be verified.')
  }
  return value
}

export function adminRequestCommands(http, actionSession, fetchImpl = globalThis.fetch) {
  const sameAttempt = (generation, input) => {
    const pending = decide.pendingInput(generation, input.id)
    return pending?.decision === input.decision && pending.expectedVersion === input.expectedVersion
  }
  const decide = reconciledCommand(http, actionSession, {
    scopeFor: input => input.id,
    label: 'Admin approval', path: input => `/api/admin-requests/${input.id}/decision`,
    receiptPath: '/api/admin-requests/decisions', bodyFor: input => ({ expectedVersion: input.expectedVersion, decision: input.decision }),
    validate(value, input) {
      const result = verifiedAdminRequest(value)
      if (result.id !== input.id || result.version !== input.expectedVersion + 1 || result.status !== input.decision) {
        throw new ApiError('API_RESPONSE', 'We couldn’t confirm the approval decision.')
      }
      return result
    },
  })
  return {
    async decide(request, generation) {
      const { retryOnly, ...input } = request ?? {}
      if (!uuid(input.id) || !Number.isSafeInteger(input.expectedVersion) || input.expectedVersion < 1 || !['approved', 'rejected', 'cancelled'].includes(input.decision)) throw new ApiError('INVALID_REQUEST', 'Review the original request before deciding.', 422)
      try {
        const { user } = await actionSession(generation)
        if (input.decision !== 'cancelled' && user.role !== 'owner') throw new ApiError('forbidden', 'Only the Owner can approve or reject Admin requests.', 403)
      } catch (error) {
        if (error instanceof Error) error.commandPending = sameAttempt(generation, input)
        throw error
      }
      return decide(input, generation, { retryOnly })
    },
    async attachment({ id }, generation) {
      if (!uuid(id)) throw new ApiError('INVALID_REQUEST', 'Review the original proposal.', 422)
      await actionSession(generation)
      return getProtectedMedia(http, fetchImpl, `/api/admin-requests/${id}/attachment`, generation, () => {
        if (http.generation() !== generation) throw new ApiError('SESSION_CHANGED', 'Your sign-in changed.')
      })
    },
    pending: (generation, id) => decide.pendingInput(generation, id),
    async recover(generation, subject, readCurrent) {
      let selected
      for (const attempt of decide.pendingInputs(generation)) {
        const { id, expectedVersion } = attempt
        const retire = () => {
          if (sameAttempt(generation, attempt)) decide.retireForGrantLoss(generation, id)
        }
        try {
          const receipt = await decide.reconcile(generation, { scope: id, retireDeniedReceipt: true })
          if (receipt || !sameAttempt(generation, attempt)) continue
          // A different actor may have closed this proposal. Only a fresh,
          // authorized subject read can establish that after a missing receipt.
          const value = await readCurrent(id)
          const current = value.items[0]
          if (current.status !== 'pending' || current.version > expectedVersion) retire()
          if (id === subject) selected = value
        } catch (error) {
          if (error.resourceDenied) retire()
          // A temporary receipt outage leaves the same reviewed proposal
          // readable. A retry still checks its receipt before any new POST.
          const unavailable = ['NETWORK_ERROR', 'SAVE_UNCERTAIN'].includes(error.code) || error.status === 429 || error.status >= 500
          if ((id === subject && !unavailable) || [401, 423].includes(error.status) ||
              ['SESSION_CHANGED', 'SESSION_EXPIRED', 'SESSION_RECHECK', 'DAILY_MFA_REQUIRED'].includes(error.code)) throw error
        }
      }
      return selected
    },
  }
}
