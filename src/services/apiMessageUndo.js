import { ApiError } from './apiClient.js'
import { reconciledCommand, settledRequest } from './apiCommand.js'

const uuid = value => typeof value === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value)
const digest = value => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value)
const failure = () => { throw new ApiError('API_RESPONSE', 'We couldn’t confirm the Undo.') }

/** Route typed message actions and retain one original Undo across transport loss. */
export function messageUndoCommands(http, actionSession) {
  let busy = false
  const reviewFor = async (actionId, id, generation) => {
    const review = await http.get(`/api/package-actions/${actionId}/undo-review`, { expectedGeneration: generation })
    if (review?.id !== actionId || review.messageId !== id || !digest(review.expected) || !Number.isFinite(Date.parse(review.expiresAt))) failure()
    return review
  }
  const save = reconciledCommand(http, actionSession, {
    label: 'Package deletion Undo', roles: ['owner', 'admin'],
    path: input => `/api/package-actions/${input.actionId}/undo`, receiptPath: '/api/package-undos',
    bodyFor: input => ({ expected: input.expected }),
    async beforeRetry(input, generation) {
      const review = await reviewFor(input.actionId, input.id, generation)
      if (review.expected !== input.expected || !(Date.parse(review.expiresAt) > Date.now())) {
        throw new ApiError('state_conflict', 'This Undo is no longer available.', 409)
      }
    },
    validate(value, input) {
      if (!uuid(value?.id) || value.status !== 'undone' || !Number.isFinite(Date.parse(value.undoneAt))
        || value.actionId !== undefined && value.actionId !== input.actionId) failure()
      return value
    },
  })
  const undo = async (input, generation) => {
    if (busy) throw new ApiError('SAVE_PENDING', 'The original Undo is still running.')
    busy = true
    try {
      const current = await actionSession(generation)
      if (!uuid(input?.id)) throw new ApiError('INVALID_REQUEST', 'Choose a message to undo.', 422)
      if (!['owner', 'admin'].includes(current.user.role) || current.user.approvalNeeded?.clientPackages) throw new ApiError('forbidden', 'Package deletion Undo is unavailable.', 403)
      const pending = save.pendingInput(current.sessionGeneration)
      if (pending) {
        if (pending.id !== input.id) throw new ApiError('SAVE_UNCERTAIN', 'A previous Undo is still unconfirmed.')
        if (!input.receiptOnly) return await save(pending, generation, { retryOnly: true })
        const recovered = await save.reconcile(generation)
        if (recovered) return recovered.result
        // Once the Undo button expires there is no deliberate retry left to
        // release its hold. Only the server can confirm loss of eligibility.
        if (Date.parse(pending.expiresAt) <= Date.now()) {
          try { await reviewFor(pending.actionId, pending.id, current.sessionGeneration) }
          catch (error) {
            if (!['state_conflict', 'not_found', 'forbidden'].includes(error.code)) throw error
            save.retireForGrantLoss(current.sessionGeneration)
            throw new ApiError(error.code, 'This Undo is no longer available.', error.status)
          }
        }
        throw new ApiError('SAVE_UNCERTAIN', 'We couldn’t confirm the Undo.')
      }
      if (input.retryOnly) throw settledRequest()
      if (input.receiptOnly) throw new ApiError('SAVE_UNCERTAIN', 'The original Undo is no longer available to check.')
      const messages = await http.get('/api/messages', { expectedGeneration: generation })
      if (!Array.isArray(messages)) failure()
      const message = messages.find(row => row.id === input.id)
      if (message?.undo?.kind !== 'package_deletion' || !uuid(message.undo.id)) throw new ApiError('OPERATION_UNAVAILABLE', 'Undo is unavailable for this message.')
      const review = await reviewFor(message.undo.id, input.id, generation)
      return await save({ id: input.id, actionId: review.id, expected: review.expected, expiresAt: review.expiresAt }, generation)
    } finally { busy = false }
  }
  // Only the original message may offer recovery, even after an inbox refresh.
  undo.pendingId = generation => save.pendingInput(generation)?.id
  return undo
}
