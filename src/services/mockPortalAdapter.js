import { canExchangeForms, canResetAuthenticator, managesOperations, canViewRemuneration, canViewTrainerRates } from '../app/permissions.js'
import { adminProjection } from '../app/adminProjection.js'
import { renewalStatus } from '../app/renewals.js'
import { businessClock } from '../app/clock.js'
import { payCycle } from '../app/remuneration.js'
import { authService, MOCK_SESSION_KEY } from './authService.js'
import { bindSessionMutationActor, mutationForMessage } from './sessionMutation.js'
import { mockDb, delay, requireDemoAuthenticatorSetup } from './mockDb.js'
import { mockPolicy, mockAccountPassword } from '../data/mockPolicy.js'
import { exerciseLibraryService } from './exerciseLibraryService.js'
import { remunerationService } from './remunerationService.js'
import { pruneExpiredExerciseVideos } from './exerciseVideoRetention.js'

import { mockAssessments } from './mockAssessments.js'
import { mockPortalOperations } from './mockPortalOperations.js'
import { portalRequest, authRequest } from './portalContracts.js'
import { authorizePortalRequest } from './portalAuthorization.js'
import { messageForUser, messageVisibleTo } from '../app/messageInbox.js'

const accountOperations = {
  signIn: input => authService.signIn(input),
  signOut: () => authService.signOut(),
  switchDemoIdentity: ({ userId }) => authService.switchDemoIdentity(userId),
  changePassword: input => authService.changePassword(input),
}

function resetActor(role) {
  const actor = authService.requireCurrent()
  if (!canResetAuthenticator(actor, role)) {
    throw Object.assign(new Error('You cannot reset this authenticator.'), { status: 403 })
  }
  return actor.id
}

export const mockPortalAdapter = {
  ...mockAssessments,
  async authenticatorStatus({ role, profileId }) {
    resetActor(role)
    return mockDb.read().pendingAuthenticatorSetup?.includes(role + '/' + profileId) ? 'setup_pending' : 'available'
  },
  async resetAuthenticator({ role, profileId, code }) {
    const actorId = resetActor(role)
    if (code !== '123456') throw Object.assign(new Error('Use demo code 123456.'), { status: 400 })
    await delay()
    if (resetActor(role) !== actorId) throw Object.assign(new Error('Account changed.'), { status: 403 })
    mockDb.mutate(db => {
      if (db.pendingAuthenticatorSetup?.includes(role + '/' + profileId)) {
        throw Object.assign(new Error('Authenticator setup is pending.'), { status: 409 })
      }
      const account = db.users.find(row => row.role === role && (role === 'trainer' ? row.trainerId : row.id) === profileId)
      if (!account) throw Object.assign(new Error('Account unavailable.'), { status: 404 })
      requireDemoAuthenticatorSetup(db, role, profileId)
      const actor = db.users.find(row => row.id === actorId)
      const createdAt = new Date().toISOString()
      for (const user of db.users.filter(row => row.role === 'owner' || [account.id, actorId].includes(row.id))) {
        db.messages.push({ id: crypto.randomUUID(), createdAt, kind: 'authenticator_reset', recipientUserId: user.id,
          title: `Authenticator reset · ${account.name}`, body: `Reset by ${actor.name}. Set up an authenticator at the next sign-in.`,
          readBy: user.id === actorId ? { [actorId]: { readAt: createdAt } } : {} })
      }
    })
    return { completedAt: new Date().toISOString(), simulated: true }
  },
  async load() {
    await delay(20)
    mockDb.reload()
    await pruneExpiredExerciseVideos(new Date(), { background: true })
    const db = mockDb.read()
    const user = authService.current()
    const policy = structuredClone(db.settings ?? mockPolicy)
    if (user?.role === 'admin') {
      if (!canViewTrainerRates(user)) delete policy.trainerRates
      if (!canViewRemuneration(user)) delete policy.remuneration
    }
    const accounts = db.users.filter(item => (item.status ?? 'active') === 'active').map(({ id, name }) => ({ id, name }))
    if (!user) return { user: null, capabilities: { demoControls: true }, policy, accounts, demoPassword: mockAccountPassword, data: null }
    // Report audit entries are fetched through the owner-only history operation.
    delete db.progressReportEvents
    delete db.progressMigrationArchive
    delete db.adminChanges
    delete db.staffInvitations
    // Give a requester their original proposal without making the UI fetch owner-only messages.
    // Existing receipts acquire this read projection without rewriting stored history.
    const requests = new Map(db.messages.filter(message => message.recipientRole === 'owner' && message.request).map(message => [message.id, message]))
    db.messages = db.messages.filter(message => messageVisibleTo(user, message) &&
      (message.kind !== 'session_plan' || db.sessions.some(row => row.id === message.sessionId && row.trainerId === user.trainerId))).map(message => {
      const original = requests.get(message.requestId)
      if (user.role !== 'trainer' || message.recipientTrainerId !== user.trainerId || original?.request.trainerId !== user.trainerId) return message
      return { ...message, request: structuredClone(original.request), status: original.status,
        ...(original.cancelledAt ? { cancelledAt: original.cancelledAt, cancelledBy: structuredClone(original.cancelledBy) } : {}) }
    }).map(message => ({ ...messageForUser(message, user), ...(message.kind === 'renewal' ? { renewalStatus: renewalStatus(message, db.clients.find(client => client.id === message.clientId)) } : {}), ...(messageVisibleTo(user, message) && message.mutationId ? { undo: mutationForMessage(db, message, user) } : {}) }))
    delete db.sessionMutations
    const pendingAvailability = new Set(db.messages.filter(message => message.status === 'pending' &&
      message.request?.type === 'trainer_availability' && Object.values(message.request.newAvailability ?? {}).some(slots => slots.length))
      .map(message => message.request.trainerId))
    for (const trainer of db.trainers) {
      if (trainer.awaitingAvailability) trainer.availabilityPendingApproval = pendingAvailability.has(trainer.id)
    }
    const data = { ...db, ...(!canViewRemuneration(user) ? {} : { remunerationViews: remunerationService.list(user).map(view => ({ ...view, cycle: payCycle(view.key, policy.remuneration) })) }), contentEntries: managesOperations(user) ? db.contentEntries ?? [] : [], exerciseLibrary: exerciseLibraryService.getAll(user) }
    return { user: { ...user, ...(user.role === 'trainer' && { canManageSchedules: db.trainers.find(t => t.id === user.trainerId)?.approvalNeeded?.availability === false }), healthFormExchange: canExchangeForms(user, db.trainers) }, capabilities: { demoControls: true, clientAssessmentWorkflows: true }, policy, accounts, demoPassword: mockAccountPassword, data: user.role === 'admin' ? adminProjection(data, user) : data }
  },
  async session(request) {
    const { operation, input } = authRequest(request, 'mock')
    return accountOperations[operation](input)
  },
  async invoke(request) {
    const actor = authService.requireCurrent()
    const scope = localStorage.getItem(MOCK_SESSION_KEY)
    bindSessionMutationActor(actor, () => {
      if (localStorage.getItem(MOCK_SESSION_KEY) !== scope || authService.requireCurrent().id !== actor.id) throw Object.assign(new Error('Your session changed. Refresh before trying again.'), { code: 'SESSION_CHANGED' })
    })
    const resolved = portalRequest(request, 'mock')
    authorizePortalRequest(resolved, actor, mockDb.read())
    const { service, operation, input } = resolved
    let result = await mockPortalOperations[service][operation](input, { actor })
    if (service === 'requestService') result = messageForUser(result, actor)
    return actor.role === 'admin' ? adminProjection(result, actor) : result
  },
  async reset() {
    authService.requireCurrent()
    const { settings } = mockDb.read()
    mockDb.reset(businessClock(new Date(), settings.timeZone).date)
    return this.load()
  },
}
