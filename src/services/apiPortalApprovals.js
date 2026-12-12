import { ApiError } from './apiClient.js'
import { verifiedAdminRequest } from './apiAdminRequests.js'
import { LIST_PAGE_SIZE } from '../app/pagination.js'
import { portalResourcePolicy } from './portalResourcePolicy.js'

export const approvalQuery = input => input.subject ? { subject: input.subject } : { page: input.page ?? 1 }
export const approvalKey = input => `${input.subject ? 'details/approvals' : 'approvals'}/${new URLSearchParams(approvalQuery(input))}`

/** Actual Admin proposals are distinct from message notifications about them. */
export function portalApprovals(http, reads, revision) {
  return async (input, generation, { speculative = false, force = false } = {}) => {
    const query = approvalQuery(input)
    const path = `/api/portal/approvals?${new URLSearchParams(query)}`
    if (!speculative) http.promoteRead?.(path, generation)
    return reads.read(approvalKey(query), generation, revision(), async ({ speculative: background }) => {
      let value
      try { value = await http.get(path, { expectedGeneration: generation, sessionBound: true, readPriority: background ? 'speculative' : 'foreground' }) }
      catch (error) { if (query.subject && [403, 404].includes(error.status)) error.resourceDenied = true; throw error }
      return normalizeApprovals(http, value, query)
    }, undefined, { speculative, force, maxAge: portalResourcePolicy.approvals.freshFor })
  }
}

export function normalizeApprovals(http, value, query) {
  const identity = http.acceptSession(value?.identity, { adopt: false })
  if (identity.dailyMfa && identity.dailyMfa.state !== 'ready') throw new ApiError('DAILY_MFA_REQUIRED', 'Verify your authenticator to continue.', 423)
  const fail = () => { throw new ApiError('API_RESPONSE', 'Approval requests could not be verified.') }
  if (!['owner', 'admin'].includes(identity.user.role) || value.subject !== (query.subject ?? null) || !Number.isSafeInteger(value.total) || value.total < 0 || value.pageCount !== Math.max(1, Math.ceil(value.total / LIST_PAGE_SIZE)) || value.page !== Math.min(query.page ?? 1, value.pageCount) || !Array.isArray(value.items)) fail()
  const items = value.items.map(verifiedAdminRequest)
  if (items.length !== Math.min(LIST_PAGE_SIZE, value.total - (value.page - 1) * LIST_PAGE_SIZE) || new Set(items.map(row => row.id)).size !== items.length || (query.subject && (items.length !== 1 || items[0].id !== query.subject)) || (identity.user.role === 'admin' && items.some(row => row.actorId !== identity.user.id))) fail()
  return { items, currentPage: value.page, pageCount: value.pageCount, total: value.total }
}
