import { ApiError } from './apiClient.js'

export function requireSessionVersion(version, expectedVersion) {
  if (version !== expectedVersion) throw new ApiError('VERSION_CONFLICT', 'Review the latest session details before continuing.', 409)
}

// The original action may have disappeared after a successful write. When a
// different booking is opened, check its predecessors by private receipt only.
export async function pendingSession(command, session, id) {
  const generation = session.sessionGeneration
  for (const input of command.pendingInputs(generation)) {
    if (input.sessionId === id) continue
    await checkOtherSession(() => command.reconcile(generation, {
      scope: input.sessionId, receiptSession: async () => session,
    }))
  }
  return command.pendingInput(generation, id)
}

export async function checkOtherSession(check) {
  try { await check() }
  catch (error) {
    // A separate booking's missing or unavailable receipt must not block this
    // review. Authentication failures still belong to the portal.
    if (error.status === 401 || ['SESSION_CHANGED', 'SESSION_EXPIRED', 'SESSION_RECHECK', 'DAILY_MFA_REQUIRED', 'CSRF_REJECTED'].includes(error.code)) throw error
  }
}
