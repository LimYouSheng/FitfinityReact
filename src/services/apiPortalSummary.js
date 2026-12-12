import { ApiError } from './apiClient.js'
import { personalMessage } from './apiMessages.js'

export async function portalSummary(http, session) {
  const value = await http.get('/api/portal/summary', { expectedGeneration: session.sessionGeneration, sessionBound: true })
  return normalizeSummary(http, value)
}

export function normalizeSummary(http, value) {
  const identity = http.acceptSession(value?.identity, { adopt: false })
  if (identity.dailyMfa && identity.dailyMfa.state !== 'ready') throw new ApiError('DAILY_MFA_REQUIRED', 'Verify your authenticator to continue.', 423)
  if (!['unread', 'renewalCount', 'approvalCount'].every(key => Number.isSafeInteger(value[key]) && value[key] >= 0) || !Array.isArray(value.renewals) || value.renewals.length > 3 || value.renewals.length > value.renewalCount) throw new ApiError('API_RESPONSE', 'The Home summary could not be verified.')
  if (value.observedAt !== undefined && (typeof value.observedAt !== 'string' || !Number.isFinite(Date.parse(value.observedAt)))) throw new ApiError('API_RESPONSE', 'The count observation could not be verified.')
  const renewals = value.renewals.map(row => personalMessage(row, identity.user))
  if (new Set(renewals.map(row => row.id)).size !== renewals.length || renewals.some(row => row.kind !== 'renewal' || row.renewalStatus !== 'active')) throw new ApiError('API_RESPONSE', 'The renewal summary could not be verified.')
  return { observedAt: value.observedAt === undefined ? undefined : Date.parse(value.observedAt), unread: value.unread, renewalCount: value.renewalCount, approvalCount: value.approvalCount, renewals }
}
