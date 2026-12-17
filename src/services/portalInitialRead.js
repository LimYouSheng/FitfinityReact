import { canViewRemuneration } from '../app/permissions.js'
import { shiftCalendarDate } from '../app/calendar.js'
import { ApiError } from './apiClient.js'
import { pendingEmailState } from './apiEmailChanges.js'
import { normalizeOwnerProfile } from './apiOwnerProfile.js'
import { adminPageKey, adminPageQuery, normalizeAdmins } from './apiPortalAdmins.js'
import { approvalKey, approvalQuery, normalizeApprovals } from './apiPortalApprovals.js'
import { catalogueKey, catalogueQuery, normalizeCatalogue } from './apiPortalCatalogue.js'
import { contentPageKey, contentPageQuery, normalizeContent } from './apiPortalContent.js'
import { portalContext } from './apiPortalContext.js'
import { directoryPageKey, directoryQuery, normalizeDirectory } from './apiPortalDirectory.js'
import { inboxPageKey, inboxQuery, normalizeInbox } from './apiPortalInbox.js'
import { payPageKey, payPageQuery, normalizePay } from './apiPortalPay.js'
import { normalizeSessionPage, sessionPageKey, sessionPageQuery, preparedSessions } from './apiPortalSessionPage.js'
import { normalizeSummary } from './apiPortalSummary.js'
import { normalizePortalView, portalViewKey } from './apiPortalViews.js'
import { preparedRoster } from './portalPreparedRoster.js'

const fail = () => { throw new ApiError('API_RESPONSE', 'The initial views could not be verified.') }

// Use exactly the same validation and cache keys as an individual page read.
export function initialRead(http, value, generation, assessments) {
  const identity = http.acceptSession(value?.context?.identity, { adopt: false })
  if (identity.dailyMfa && identity.dailyMfa.state !== 'ready') throw new ApiError('DAILY_MFA_REQUIRED', 'Verify your authenticator to continue.', 423)
  if (identity.sessionGeneration !== generation || identity.readCaching !== true) fail()
  const { user } = identity
  const context = portalContext(value.context, user)
  const owner = user.role === 'owner'
  const manager = owner || user.role === 'admin'
  const holder = owner || user.role === 'trainer'
  const entries = new Map()
  const optional = (name, allowed, key, normalize) => {
    if (allowed) entries.set(key, normalize(value[name]))
    else if (value[name] != null) fail()
  }
  optional('profile', owner, 'ownProfile', data => normalizeOwnerProfile(data, user.id))
  optional('email', holder || context.trainerEmailWrites, 'ownEmail', pendingEmailState)
  entries.set('summary', normalizeSummary(http, value.summary))
  if (!Array.isArray(value.weeks) || value.weeks.length !== 4) fail()
  for (const [week, data] of value.weeks.entries()) {
    const start = shiftCalendarDate(context.businessDate, week * 7)
    const query = { view: 'calendar', start, end: shiftCalendarDate(start, 6) }
    entries.set(portalViewKey(query), normalizePortalView(http, data, query, generation))
  }
  const sessions = normalizeSessionPage(http, value.sessions, sessionPageQuery({}))
  entries.set(sessionPageKey({}), sessions)
  for (const [key, child] of preparedSessions(http, value.sessions, sessions, generation)) entries.set(key, child)
  for (const resource of ['clients', 'trainers']) {
    const query = directoryQuery({ resource })
    const page = normalizeDirectory(http, value[resource], query)
    entries.set(directoryPageKey(query), page)
    const children = preparedRoster(http, resource, value[resource].prepared, page, user, assessments, generation)
    for (const [key, child] of children) entries.set(key, child)
  }
  const pay = payPageQuery({ cycle: context.currentPayCycle })
  optional('pay', canViewRemuneration(user) && context.currentPayCycle, payPageKey(pay), data => normalizePay(http, data, pay))
  for (const input of [{ resource: 'packages' }, { resource: 'exercises', status: 'active' }]) {
    const { resource, ...query } = catalogueQuery(input)
    optional(resource, resource === 'packages' ? (context.canAddClient || context.canManagePackages) : context.exerciseLibraryWorkflows,
      catalogueKey(input), data => normalizeCatalogue(http, data, query, resource))
  }
  optional('admins', owner, adminPageKey({}), data => normalizeAdmins(http, data, adminPageQuery({})))
  optional('inbox', context.personalMessages, inboxPageKey({}), data => normalizeInbox(http, data, inboxQuery({})))
  optional('approvals', manager, approvalKey({}), data => normalizeApprovals(http, data, approvalQuery({})))
  optional('content', manager && context.contentWorkflows, contentPageKey({}), data => normalizeContent(http, data, contentPageQuery({})))
  for (const [page, details, exercises] of [[value.exercises, value.exerciseDetails, true], [value.content, value.contentDetails, false]]) {
    if (!Array.isArray(details) || details.length !== (page?.items.length ?? 0)) fail()
    for (const [index, item] of details.entries()) {
      const summary = page.items[index]
      if (item?.id !== summary.id || item.version !== summary.version) fail()
      const query = { subject: item.id }
      const data = { ...page, ...query, items: [item], page: 1, pageCount: 1, total: 1, status: '' }
      if (exercises) entries.set(catalogueKey({ ...query, resource: 'exercises' }), normalizeCatalogue(http, data, query, 'exercises'))
      else entries.set(contentPageKey(query), normalizeContent(http, data, query))
    }
  }
  return { context, identity, entries }
}
