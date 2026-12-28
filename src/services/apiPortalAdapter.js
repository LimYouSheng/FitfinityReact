import { validAdminUpdate, validStaffDetails } from '../app/adminOnboarding.js'
import { validLoginEmail, validCurrentPassword, validNewPassword, validRecoveryCode, validVerificationCode } from '../app/staffAuthentication.js'
import { interruptedWrite } from './confirmReceipt.js'
import { reconciledCommand } from './apiCommand.js'
import { adminAllows, managesOperations, canResetAuthenticator, canManageRemuneration, canViewRemuneration, canEditTrainerRates, canManageTrainerGrants } from '../app/permissions.js'
import { initialRead } from './portalInitialRead.js'
import { recordReturnEvent } from '../app/returnDiagnostics.js'
import { createSessionPagePreparation } from './portalSessionPagePreparation.js'
import { preparedRoster } from './portalPreparedRoster.js'
import { prepareInitialDetails } from './portalInitialDetails.js'
import { portalContext } from './apiPortalContext.js'
import { portalApprovals, approvalKey } from './apiPortalApprovals.js'
import { portalCatalogue, catalogueKey } from './apiPortalCatalogue.js'
import { portalClientReads } from './apiPortalClientReads.js'
import { portalPay, portalPayDetail, payPageKey } from './apiPortalPay.js'
import { portalContent, contentPageKey } from './apiPortalContent.js'
import { portalSessionPage, sessionPageKey } from './apiPortalSessionPage.js'
import { portalInbox, inboxPageKey } from './apiPortalInbox.js'
import { portalAdmins, adminPageKey } from './apiPortalAdmins.js'
import { portalDirectory, directoryPageKey } from './apiPortalDirectory.js'
import { businessClock } from '../app/clock.js'
import { PORTAL_READ_FAILED, portalReadScope } from './portalReadEvents.js'
import { portalSummary } from './apiPortalSummary.js'
import { portalResourcePolicy } from './portalResourcePolicy.js'
import { calendarDays, calendarSelection, shiftCalendarDate } from '../app/calendar.js'
import { portalViews, portalViewKey } from './apiPortalViews.js'
import { createPortalReadScheduler } from './portalReadScheduler.js'
import { createPortalReadState } from './portalReadState.js'
import { assessmentPdfCommands } from './apiAssessmentPdfs.js'
import { canAddClient, coverOnly } from '../app/permissions.js'
import { reportEmailCommands } from './apiReportEmail.js'
import { ownerProfileCommands } from './apiOwnerProfile.js'
import { reportSharingCommands } from './apiReportSharing.js'
import { adminManagementCommands } from './apiAdminManagement.js'
import { adminRequestCommands } from './apiAdminRequests.js'
import { profileRecoveryCommands, recoverStatus } from './apiProfileRecovery.js'
import { sessionMediaCommands } from './apiSessionMedia.js'
import { packageActionCommands } from './apiPackageActions.js'
import { messageUndoCommands } from './apiMessageUndo.js'
import { exerciseLibraryCommands } from './apiExerciseLibrary.js'
import { sessionHandoffCommands } from './apiSessionHandoffs.js'
import { remunerationCommands } from './apiRemuneration.js'
import { progressReportCommands } from './apiProgressReports.js'
import { sessionAcknowledgementCommands } from './apiSessionAcknowledgements.js'
import { sessionSummaryCommands } from './apiSessionSummaries.js'
import { sessionOutcomeCommands, readClientProgress, clientProgressKey } from './apiSessionOutcomes.js'
import { sessionPlanCommands } from './apiSessionPlans.js'
import { sessionChangeCommands } from './apiSessionChanges.js'
import { sessionPostponementCommands } from './apiSessionPostponement.js'
import { sessionBookingCommands } from './apiSessionBooking.js'
import { sessionCalendar, readSessionDetail, readLimitedSessionClient } from './apiSessionReads.js'
import { clientWeeklyScheduleCommands } from './apiClientWeeklySchedule.js'
import { trainerDeactivationCommands } from './apiTrainerDeactivation.js'
import { clientAssignmentCommands } from './apiClientAssignment.js'
import { trainerAvailabilityCommands } from './apiTrainerAvailability.js'
import { clientReactivationCommands, packageReactivationCommands } from './apiClientReactivation.js'
import { clientDeactivationCommands } from './apiClientDeactivation.js'
import { messageCommands } from './apiMessages.js'
import { contentCommands } from './apiContent.js'
import { assessmentCommands } from './apiAssessments.js'
import { trainerSelectableForAvailability } from '../app/status.js'
import { clientCreationCommands } from './apiClientCreation.js'
import { trainerCreationCommands } from './apiTrainerCreation.js'
import { clientRenewalCommands } from './apiClientRenewal.js'
import { emailCommands } from './apiEmailChanges.js'
import { trainerReactivationCommands } from './apiTrainerReactivation.js'
import { trainerDetailCommands } from './apiTrainerDetails.js'
import { trainerRateCommands } from './apiTrainerRates.js'
import { clientNoteCommands, withClientNotes } from './apiClientNotes.js'
import { clientDetailCommands } from './apiClientDetails.js'
import { trainerApprovalCommands } from './apiTrainerApprovals.js'
import { packageCommands } from './apiPackages.js'
import { ApiError, createApiClient } from './apiClient.js'
import { containsTrainerAccess, patchTrainerPermissions } from './trainerAccess.js'
import { mutationReads } from './portalMutationReads.js'
import { directorySnapshot } from './apiDirectory.js'
import { portalRequest, authRequest } from './portalContracts.js'

export function createApiPortalAdapter(options = {}) {
  let alertBaseline
  let sessionPagePreparation
  const transport = createApiClient(options)
  let writeRevision = 0
  let authorityRevision = 0
  const scheduler = createPortalReadScheduler()
  let readActivity = { visible: !globalThis.document?.hidden, connected: globalThis.navigator?.onLine !== false, ready: true }
  const http = { ...transport, confirmReceipt: options.confirmReceipt,
    get(path, options = {}) {
      if (path.startsWith('/api/') || path === '/auth/email-change') options = { ...options, sessionBound: true }
      if (options.readPriority === 'recovery' || (!path.startsWith('/api/') && path !== '/auth/email-change')) return transport.get(path, options)
      return scheduler.run(({ speculative }) => {
        if (speculative && (!readActivity.visible || !readActivity.connected || !readActivity.ready || globalThis.document?.hidden || globalThis.navigator?.onLine === false)) throw new ApiError('READ_DEFERRED', 'Background loading is paused.')
        return transport.get(path, options)
      }, { speculative: options.readPriority === 'speculative', inbox: path.startsWith('/api/portal/inbox?'), key: `${options.expectedGeneration}/${path}` })
    },
    reconcileMutation(path, expected) {
      if (expected !== transport.generation() || !cachingEnabled(expected)) return
      const matches = mutationReads(path)
      if (!matches) return
      writeRevision++
      reads.invalidate(expected, matches)
      if (matches(cachedDirectory?.readCaching ? 'context' : 'directory')) cachedDirectory = undefined
    },
    promoteRead(path, expected) { scheduler.promote(`${expected}/${path}`) },
    clear() { alertBaseline = null; sessionPagePreparation?.clear(); transport.clear(); scheduler.clear(); reads.clear(); cachedDirectory = undefined }, async post(...args) {
    if (args[0].startsWith('/auth/daily-mfa/')) return transport.post(...args)
    const startedGeneration = transport.generation()
    const matches = mutationReads(args[0])
    if (!matches) return transport.post(...args)
    writeRevision++
    reads.invalidate(startedGeneration, matches)
    if (matches(cachedDirectory?.readCaching ? 'context' : 'directory')) cachedDirectory = undefined
    try { return await transport.post(...args) }
    // Even an interrupted response may have committed. A later refresh must not
    // reuse a snapshot that began before this command settled.
    finally { if (transport.generation() === startedGeneration) { writeRevision++; reads.invalidate(startedGeneration, matches); if (matches(cachedDirectory?.readCaching ? 'context' : 'directory')) cachedDirectory = undefined } }
  } }
  const reads = createPortalReadState(http.generation, { authority: () => authorityRevision })
  const readSessionPage = portalSessionPage(http, reads, () => 0, () => cachedDirectory && businessClock(new Date(Date.parse(cachedDirectory.serverAt) + Date.now() - directoryReceivedAt)).date)
  const readValidatedView = portalViews(http, reads, () => 0)
  // Session commands retain their original intent during an uncertain save.
  // Only the server's current direct booking decision may retire that intent.
  const sessionIntents = []
  const readView = async (query, generation, options) => {
    try { return await readValidatedView(query, generation, options) }
    catch (error) {
      if (query.view === 'session' && query.subject && error.resourceDenied &&
          http.generation() === generation && currentIdentity?.sessionGeneration === generation && currentIdentity.user.role === 'trainer') {
        await Promise.all(sessionIntents.map(intent => intent.retire(query.subject, generation)))
      }
      throw error
    }
  }
  const sessionHttp = { ...http,
    trackSessionIntent: intent => sessionIntents.push(intent),
    async verifySessionAccess(subject, generation) {
      if (currentIdentity?.sessionGeneration === generation && currentIdentity.user.role === 'trainer' && currentIdentity.readCaching) {
        await readView({ view: 'session', subject }, generation, { force: true })
      }
    },
  }
  const readDirectory = portalDirectory(http, reads, () => 0)
  const readInbox = portalInbox(http, reads, () => 0)
  const readCatalogue = portalCatalogue(http, reads, () => 0)
  const readApprovals = portalApprovals(http, reads, () => 0)
  const readPay = portalPay(http, reads, () => 0, () => cachedDirectory && businessClock(new Date(Date.parse(cachedDirectory.serverAt) + Date.now() - directoryReceivedAt)).date)
  const readContentPage = portalContent(http, reads, () => 0)
  const readAdmins = portalAdmins(http, reads, () => 0)
  let cachedDirectory
  let directoryGeneration
  let directoryReceivedAt = 0
  let policyPromise
  let loading
  let identityRead
  let currentIdentity
  let identityValidatedAt = 0
  let identityAuthority = -1
  let warming
  let initialGeneration
  let preparedGeneration
  const preparedViews = {}
  const activeReadOwners = new Set()
  // Only mounted directory profiles are eligible. A cover-only profile,
  // revoked child data and a different reader still use immediate withdrawal.
  const recheckProfile = (key, page) =>
    key.startsWith('details/trainers/resource=trainers&') ||
    (key.startsWith('details/clients/resource=clients&') && !coverOnly(currentIdentity?.user, page?.items?.[0]))
  const rememberReadIdentity = (value, currentContext = false) => {
    if (value.sessionGeneration === http.generation()) {
      const previous = currentIdentity
      if (previous?.sessionGeneration === value.sessionGeneration && (previous.user.trainerId !== value.user.trainerId || previous.user.selfProfileAuthority !== value.user.selfProfileAuthority)) {
        const sameReader = previous.user.id === value.user.id && previous.user.role === value.user.role && previous.user.trainerId === value.user.trainerId
        reads.invalidate(value.sessionGeneration, name => (!currentContext && name === 'context') || containsTrainerAccess(name),
          { withhold: true, recheck: sameReader ? recheckProfile : undefined })
        cachedDirectory = undefined
      }
      currentIdentity = value
      identityValidatedAt = Date.now()
      identityAuthority = authorityRevision
    }
    return value
  }
  const retainedIdentity = (forRecovery = false) => {
    const elapsed = Date.now() - identityValidatedAt
    const identity = currentIdentity
    const serverNow = Date.parse(identity?.dailyMfa?.serverTime) + elapsed
    const now = Number.isFinite(serverNow) ? serverNow : Date.now()
    if (identity && (forRecovery || identity.readCaching === true) && identity.sessionGeneration === http.generation() && identityAuthority === authorityRevision
      && elapsed >= 0 && now < Date.parse(identity.expiresAt)
      && (!identity.dailyMfa || identity.dailyMfa.state === 'ready' && now < Date.parse(identity.dailyMfa.nextCheckAt))) return identity
    return null
  }
  const loadIdentity = async (reuse = false) => {
    const identity = reuse && Date.now() - identityValidatedAt < portalResourcePolicy.context.freshFor && retainedIdentity()
    if (identity) return identity
    // Overlapping page loads share verification, including its account transition.
    // Mutations still verify their own rendered session and cannot adopt this result.
    if (identityRead?.generation === http.generation() && identityRead.authority === authorityRevision) return identityRead.promise
    const read = { generation: http.generation(), authority: authorityRevision, promise: http.session() }
    identityRead = read
    try {
      const value = await read.promise
      return rememberReadIdentity(value)
    }
    finally { if (identityRead === read) identityRead = null }
  }
  const policy = () => {
    if (!policyPromise) policyPromise = http.get('/auth/policy', { authenticated: false }).then(value => {
      if (value?.password?.minimumLength !== 15 || value.password.maximumLength !== 128 || value.password.spacesAllowed !== false || value?.mfa?.required !== true || value.mfa.method !== 'totp') throw new ApiError('API_RESPONSE', 'The staff sign-in policy could not be verified.')
      return value
    }).catch(error => { policyPromise = null; throw error })
    return policyPromise
  }
  const assertSession = expected => {
    if (expected !== http.generation()) throw new ApiError('SESSION_CHANGED', 'Your sign-in changed. Reload your account before continuing.')
  }
  const actionSession = async (expected, bootstrap = false, allowDailyLock = false) => {
    assertSession(expected)
    const session = bootstrap
      ? await http.get('/auth/session', { authenticated: false, expectedGeneration: expected, accept: result => ({ ...http.remember(result), sessionGeneration: http.generation() }) })
      : await http.session()
    if (!allowDailyLock && session.dailyMfa && session.dailyMfa.state !== 'ready') {
      throw new ApiError('DAILY_MFA_REQUIRED', 'Verify your authenticator to continue.', 423)
    }
    // A preflight may discover a different cookie. It cannot adopt that login for an old action.
    assertSession(expected)
    return session
  }
  const createAdmin = reconciledCommand(http, actionSession, {
    label: 'Admin creation', roles: ['owner'], resumeProvisioning: true,
    definitiveRejection: error => error.status >= 400 && error.status < 500 && !['DAILY_MFA_REQUIRED', 'INVITATION_BUSY'].includes(error.code),
    path: () => '/api/staff/admins', receiptPath: '/api/staff/admin-creations',
    keyFor: input => input.requestKey, bodyFor: input => input.body,
    validate(result) {
      if (result?.role !== 'admin' || !['pending', 'sending', 'sent', 'unknown'].includes(result.invitation) || !['id', 'name', 'email'].every(key => typeof result[key] === 'string' && result[key]) || Object.keys(result).some(key => !['id', 'name', 'email', 'role', 'invitation'].includes(key))) throw new ApiError('API_RESPONSE', 'Account setup could not be verified.')
      return result
    },
    complete: result => ['sent', 'unknown'].includes(result.invitation),
  })
  const readSession = async expected => {
    assertSession(expected)
    const session = await loadIdentity(true)
    assertSession(expected)
    if (session.dailyMfa && session.dailyMfa.state !== 'ready') throw new ApiError('DAILY_MFA_REQUIRED', 'Verify your authenticator to continue.', 423)
    return session
  }
  const readProfileDirectory = (query, expectedGeneration, options = {}) => {
    const identity = currentIdentity?.sessionGeneration === expectedGeneration ? currentIdentity : null
    const selfAuthority = identity?.readCaching === true && identity.user.role === 'trainer' && query.resource === 'trainers' && query.subject === identity.user.trainerId ? identity.user.selfProfileAuthority : null
    // A retained cover may have expired while another device was completing
    // or transferring the booking. Verify before showing the profile on Back.
    const cover = query.resource === 'clients' && query.subject && reads.value(directoryPageKey(query), expectedGeneration)?.scope?.temporaryCover
    return readDirectory(query, expectedGeneration, { ...options, selfAuthority, force: Boolean(options.force || cover) })
  }
  const adminManagement = adminManagementCommands(http, actionSession, readSession)
  const saveTrainerRates = trainerRateCommands(http, actionSession)
  const sessionPostponement = sessionPostponementCommands(sessionHttp, actionSession)
  const sessionPlans = sessionPlanCommands(sessionHttp, actionSession)
  const sessionMedia = sessionMediaCommands(sessionHttp, actionSession, options.fetchImpl)
  const sessionHandoffs = sessionHandoffCommands(sessionHttp, actionSession)
  const exerciseLibrary = exerciseLibraryCommands(http, actionSession, options.fetchImpl)
  const remuneration = remunerationCommands(http, actionSession, (_receipt, generation) => reads.invalidate(generation, name => name.startsWith('remuneration/') || name.startsWith('details/remuneration/') || name.startsWith('inbox/') || name === 'summary'))
  const readPayDetail = portalPayDetail(reads, () => 0, remuneration.detail, () => cachedDirectory && businessClock(new Date(Date.parse(cachedDirectory.serverAt) + Date.now() - directoryReceivedAt)).date)
  const progressReports = progressReportCommands(http, actionSession)
  const sessionAcknowledgements = sessionAcknowledgementCommands(sessionHttp, actionSession)
  const sessionSummaries = sessionSummaryCommands(sessionHttp, actionSession)
  const sessionOutcomes = sessionOutcomeCommands(sessionHttp, actionSession)
  const sessionChanges = sessionChangeCommands(sessionHttp, actionSession)
  const sessionBooking = sessionBookingCommands(http, actionSession)
  const clientWeeklySchedule = clientWeeklyScheduleCommands(http, actionSession)
  const trainerDeactivation = trainerDeactivationCommands(http, actionSession)
  const trainerReactivation = trainerReactivationCommands(http, actionSession)
  const saveTrainerDetails = trainerDetailCommands(http, actionSession)
  const { request: requestEmailChange, ...emailMethods } = emailCommands(http, actionSession, readSession)
  const ownerProfile = ownerProfileCommands(http, actionSession, (value, input, expected) => reads.commit('ownProfile', expected, 0, value, input.expectedVersion))
  const saveTrainerApprovals = trainerApprovalCommands(http, actionSession, (saved, input, expected) => {
    reads.patch(expected, (key, page) => patchTrainerPermissions(key, page, input.expectedVersion, saved))
  })
  const saveClientNotes = clientNoteCommands(http, actionSession)
  const saveClientDetails = clientDetailCommands(http, actionSession)
  const clientReactivation = clientReactivationCommands(http, actionSession)
  const clientDeactivation = clientDeactivationCommands(http, actionSession)
  const trainerAvailability = trainerAvailabilityCommands(http, actionSession)
  const personalMessages = messageCommands(http, actionSession)
  const content = contentCommands(http, actionSession, (_receipt, generation) => reads.invalidate(generation, name => name.startsWith('content/') || name.startsWith('details/content/')))
  const reportSharing = reportSharingCommands(http, actionSession)
  const reportEmail = reportEmailCommands(http, actionSession)
  const adminRequests = adminRequestCommands(http, actionSession, options.fetchImpl)
  const savePackage = packageCommands(http, actionSession)
  const withGrant = (getSession, grant) => async generation => {
    const session = await getSession(generation)
    if (session.user.role === 'trainer' && (directoryGeneration !== generation || !cachedDirectory?.[grant])) {
      const permission = grant === 'canExchangeHealthForms' ? 'Manage Health Forms' : grant === 'canManagePackages' ? 'Manage Client Packages' : 'Add and Edit Clients'
      throw new ApiError('forbidden', `This action requires ${permission}. Ask the owner to check your permissions.`, 403)
    }
    return session
  }
  const clientAssessments = assessmentCommands(http, withGrant(actionSession, 'canExchangeHealthForms'), readSession)
  const assessmentPdfs = assessmentPdfCommands(http, actionSession, readSession, generation =>
    directoryGeneration === generation && cachedDirectory?.canExchangeHealthForms === true)
  const clientReads = portalClientReads(http, reads, readSession, () => 0, clientAssessments, progressReports, assessmentPdfs)
  const clientCreation = clientCreationCommands(http, actionSession)
  const clientAssignment = clientAssignmentCommands(http, actionSession)
  const trainerCreation = trainerCreationCommands(http, actionSession)
  const clientRenewal = clientRenewalCommands(http, withGrant(actionSession, 'canManagePackages'))
  const messageUndo = messageUndoCommands(http, actionSession)
  const packageActions = packageActionCommands(http, withGrant(actionSession, 'canManagePackages'))
  const packageReactivation = packageReactivationCommands(http, withGrant(actionSession, 'canManagePackages'))
  // Writes invalidate the directory. A receipt belongs to the initiating login,
  // so read it before reloading the directory and never infer denial from a cache miss.
  const recoverPurchase = async (command, generation) => {
    if (!command.recovery.hasPending(generation)) return null
    return command.recovery.reconcile(generation, { receiptSession: readSession, retireDeniedReceipt: true })
  }
  const submitStaffUpdate = async (command, { retryOnly, ...input }, generation) => {
    try { return await command(input, generation, { retryOnly }) }
    catch (error) {
      if (error.code === 'SAVE_UNCERTAIN' && !error.commandPending) {
        throw new ApiError('SAVE_UNCERTAIN', 'Return to the original staff member and finish the unconfirmed save first.', 409)
      }
      throw error
    }
  }
  const additionalRecovery = {
    ownerProfile: { label: 'Owner Profile', command: ownerProfile.save },
    trainerReactivation: { label: 'Trainer Reactivation', command: trainerReactivation.recovery },
    remuneration: { label: 'Remuneration', command: remuneration.recovery },
    trainerEmail: { label: 'Trainer Email', command: requestEmailChange.recovery },
    adminEmail: { label: 'Admin Email', command: emailMethods.requestManagedAdminEmailChange.recovery },
    ownerEmail: { label: 'Owner Email', command: emailMethods.requestOwnerEmailChange.recovery },
    personalAdminEmail: { label: 'Admin Email', command: emailMethods.requestAdminEmailChange.recovery },
  }
  const profileRecovery = profileRecoveryCommands({
    ...additionalRecovery,
    admins: { label: 'Admin Account', command: adminManagement.update },
    notes: { label: 'Notes', command: saveClientNotes.recovery },
    clientDetails: { label: 'Client Information', command: saveClientDetails.recovery },
    trainerDetails: { label: 'Trainer Information', command: saveTrainerDetails.recovery },
    trainerRates: { label: 'Trainer Rates', command: saveTrainerRates.recovery },
    trainerApprovals: { label: 'Trainer Permissions', command: saveTrainerApprovals.recovery },
    packages: { label: 'Package Setup', command: savePackage },
  })
  const ownProfile = (generation, fresh = false) => { http.promoteRead('/api/owner-profile', generation); return reads.read('ownProfile', generation, 0, async () => ownerProfile.readForSession(await readSession(generation)), undefined, { maxAge: fresh ? 0 : portalResourcePolicy.ownProfile.freshFor }) }
  const ownEmail = (generation, fresh = false) => { http.promoteRead('/auth/email-change', generation); return reads.read('ownEmail', generation, 0, async () => emailMethods.pendingEmailForSession(await readSession(generation)), undefined, { maxAge: fresh ? 0 : portalResourcePolicy.ownEmail.freshFor }) }
  const cachingEnabled = expected => expected === http.generation() && (currentIdentity?.sessionGeneration === expected && currentIdentity.readCaching === true || directoryGeneration === expected && cachedDirectory?.readCaching)
  const cachedDetail = (key, expected, fetch, fresh = false) => cachingEnabled(expected) ? reads.read(key, expected, 0, async () => {
    try { return await fetch() }
    catch (error) { if ([403, 404].includes(error.status) && error.code !== 'CSRF_REJECTED') error.resourceDenied = true; throw error }
  }, undefined, { maxAge: fresh ? 0 : portalResourcePolicy.details.freshFor, supersedePending: fresh }) : fetch()
  const clearSession = result => { http.clear(); return result }
  const methods = {
    ...emailMethods,
    async pendingEmailChange(input, expected) {
      return cachingEnabled(expected) ? ownEmail(expected, input.fresh === true) : emailMethods.pendingEmailChange(input, expected)
    },
    async pendingTrainerEmailChange(input, expected) {
      return cachedDetail(`details/trainers/${input.id}/email-change`, expected, () => emailMethods.pendingTrainerEmailChange(input, expected), input.fresh)
    },
    async signIn({ identifier, password }) {
      if (!validLoginEmail(identifier) || !validCurrentPassword(password)) throw new ApiError('AUTH_FAILED', 'Incorrect email or password.', 422)
      http.clear()
      return validateChallenge(await http.post('/auth/sign-in', { email: identifier.trim(), password }))
    },
    async challenge(answer) {
      if (Object.hasOwn(answer, 'newPassword')) {
        if (!validNewPassword(answer.newPassword)) throw new ApiError('PASSWORD_POLICY', 'Use 15–128 characters without whitespace.', 422)
      } else if (!validVerificationCode(answer.code)) throw new ApiError('INVALID_CODE', 'Enter the six-digit authenticator code.', 422)
      return http.post('/auth/challenge', answer, { accept: result => {
        if (!result.user) return validateChallenge(result)
        const signedIn = http.remember(result)
        initialGeneration = http.generation()
        return signedIn
      } })
    },
    async forgotPassword({ identifier }) {
      if (!validLoginEmail(identifier)) throw new ApiError('INVALID_REQUEST', 'Enter a valid email address.', 422)
      http.clear()
      return http.post('/auth/forgot-password', { email: identifier.trim() })
    },
    async resetPassword({ code, newPassword, confirmation }) {
      if (confirmation !== undefined && newPassword !== confirmation) throw new ApiError('PASSWORD_POLICY', 'The new passwords do not match.', 422)
      if (!validRecoveryCode(code)) throw new ApiError('INVALID_CODE', 'Enter the recovery code from your email.', 422)
      if (!validNewPassword(newPassword)) throw new ApiError('PASSWORD_POLICY', 'Use 15–128 characters without whitespace.', 422)
      return http.post('/auth/reset-password', { code, newPassword }, { accept: clearSession })
    },
    async changePassword({ currentPassword, newPassword, confirmation }, expected) {
      if (confirmation !== undefined && newPassword !== confirmation) throw new ApiError('PASSWORD_POLICY', 'The new passwords do not match.', 422)
      if (!validCurrentPassword(currentPassword)) throw new ApiError('INVALID_REQUEST', 'Enter your current password using up to 256 characters.', 422)
      if (!validNewPassword(newPassword) || newPassword === currentPassword) throw new ApiError('PASSWORD_POLICY', 'Choose a different password of 15–128 characters without whitespace.', 422)
      const session = await actionSession(expected)
      return http.post('/auth/change-password', { currentPassword, newPassword }, { csrf: true, expectedGeneration: session.sessionGeneration, accept: clearSession })
    },
    async signOut(_input, expected) {
      try {
        // Bootstrap works even after access expiry; logout never needs a refresh.
        const session = await actionSession(expected, true)
        return await http.post('/auth/sign-out', { allSessions: false }, { csrf: true, expectedGeneration: session.sessionGeneration, accept: clearSession })
      } catch (error) {
        if (error.code !== 'SESSION_EXPIRED') throw error
        return { signedOut: true }
      }
    },
  }
  sessionPagePreparation = createSessionPagePreparation({
    reads, scope: () => `${http.generation()}/${authorityRevision}/${writeRevision}`,
    available: () => Boolean(retainedIdentity()) && readActivity.visible && readActivity.connected && readActivity.ready && !globalThis.document?.hidden && globalThis.navigator?.onLine !== false,
    readDetail: (subject, expected) => readView({ view: 'session', subject }, expected, { speculative: true }),
    onFailure(error, expected) {
      if ((expected !== http.generation() && error.code !== 'SESSION_EXPIRED') || !currentIdentity) return
      if (error.code === 'NETWORK_ERROR') { readActivity.connected = false; scheduler.pause() }
      if (['NETWORK_ERROR', 'DAILY_MFA_REQUIRED', 'SESSION_EXPIRED', 'SESSION_RECHECK', 'SESSION_CHANGED', 'CSRF_REJECTED'].includes(error.code)) {
        if (error.code !== 'NETWORK_ERROR') { readActivity.ready = false; scheduler.pause() }
        globalThis.window?.dispatchEvent(new CustomEvent(PORTAL_READ_FAILED, { detail: { error, scope: portalReadScope(currentIdentity.user, expected) } }))
      }
    },
  })
  return {
    endLocalSession() { http.clear() },
    setReadActivity(activity) {
      if (activity.owner) {
        if (activity.active) activeReadOwners.add(activity.owner)
        else {
          activeReadOwners.delete(activity.owner)
          reads.retain(activity.owner, [], http.generation())
          if (warming?.owner === activity.owner) {
            if (preparedGeneration !== warming.generation) reads.retain(preparedViews, [], warming.generation)
            reads.retireSpeculation(warming.generation, warming.requests); warming = null
          }
        }
      }
      if (activity.connected === true && !readActivity.connected && warming?.failure === 'NETWORK_ERROR') warming = null
      readActivity = { ...readActivity, ...activity }
      scheduler.pause(!readActivity.visible || !readActivity.connected || !readActivity.ready)
      sessionPagePreparation.resume()
    },
    observeRead({ key, onChange }, { expectedGeneration = http.generation() } = {}) {
      const retainedEvent = retained => ({ retained, serverTime: cachedDirectory ? Date.parse(cachedDirectory.serverAt) + Date.now() - directoryReceivedAt : null })
      const unsubscribe = reads.subscribe(key, expectedGeneration, event => {
        if (event) onChange(event)
        else {
          const retained = reads.retained(key, expectedGeneration)
          onChange(retained ? retainedEvent(retained) : undefined)
        }
      })
      const retained = reads.retained(key, expectedGeneration)
      if (retained) onChange(retainedEvent(retained))
      return unsubscribe
    },
    peekRecovery({ resource, id, sessionId, packageId, field, action }, { expectedGeneration = http.generation() } = {}) {
      if (resource === 'update') return expectedGeneration === http.generation() && http.hasUnconfirmedSave()
      if (resource === 'progressReportPending') return expectedGeneration === http.generation() && Boolean(progressReports.pendingInput(expectedGeneration, id, packageId))
      if (expectedGeneration !== http.generation() || !retainedIdentity(true)) return null
      const actor = currentIdentity.user
      if (Object.hasOwn(additionalRecovery, resource)) {
        const manager = managesOperations(actor)
        const allowed = {
          ownerProfile: actor.role === 'owner', ownerEmail: actor.role === 'owner',
          adminEmail: id && actor.role === 'owner', personalAdminEmail: actor.role === 'admin',
          trainerEmail: id && (actor.trainerId === id || (manager && adminAllows(actor, 'trainerDetails'))),
          trainerReactivation: id && manager && adminAllows(actor, 'trainerLifecycle'),
          remuneration: id && canManageRemuneration(actor),
        }
        return allowed[resource] ? additionalRecovery[resource].command.pendingInput(expectedGeneration, id) : null
      }
      if (id && actor.role === 'trainer' && actor.trainerId === id) {
        if (resource === 'trainerAvailability') return trainerAvailability.recovery.pendingInput(expectedGeneration, id)
        if (resource === 'trainerDetails') return saveTrainerDetails.recovery.pendingInput(expectedGeneration, id)
      }
      if (id && managesOperations(currentIdentity.user)) {
        const user = currentIdentity.user
        const retained = command => {
          const input = command.pendingInput(expectedGeneration, id)
          return input?.id === id ? input : null
        }
        if (resource === 'admins' && user.role === 'owner') return retained(adminManagement.update)
        if (resource === 'trainerDetails' && adminAllows(user, 'trainerDetails')) return retained(saveTrainerDetails.recovery)
        if (resource === 'trainerRates' && canEditTrainerRates(user)) return retained(saveTrainerRates.recovery)
        if (resource === 'trainerApprovals' && canManageTrainerGrants(user)) return retained(saveTrainerApprovals.recovery)
      }
      if (id && resource === 'clientNotes') return saveClientNotes.pendingInput(expectedGeneration, id, field)
      if (id && resource === 'clientDetails') return saveClientDetails.recovery.pendingInput(expectedGeneration, id)
      if (resource === 'weeklySchedule' && id) {
        const pending = clientWeeklySchedule.pendingInput(expectedGeneration, id)
        return pending?.id === id ? pending : null
      }
      if (resource === 'progressReportConfirmed' && id) return progressReports.confirmed({ id, action }, expectedGeneration)
      if (resource === 'progressReport' && id) {
        return progressReports.pendingInput(expectedGeneration, id, packageId)?.action ?? null
      }
      if (resource === 'session' && sessionId) {
        const retained = command => {
          const input = command.pendingInput(expectedGeneration, sessionId)
          return input?.sessionId === sessionId ? input : null
        }
        return {
          plan: retained(sessionPlans), outcome: retained(sessionOutcomes), summary: retained(sessionSummaries),
          change: currentIdentity.user.role === 'trainer' ? retained(sessionChanges) : null,
        }
      }
      if (resource === 'messageUndo' && ['owner', 'admin', 'trainer'].includes(currentIdentity.user.role)) return { pendingId: messageUndo.pendingId(expectedGeneration, id) }
      if (!['owner', 'admin'].includes(currentIdentity.user.role)) return null
      if (resource === 'booking') return sessionBooking.pendingInput(expectedGeneration, sessionId)
      if (resource === 'exerciseDraft' || resource === 'packageDraft') {
        const draft = (resource === 'exerciseDraft' ? exerciseLibrary : savePackage).pendingInput(expectedGeneration, id)
        return draft && (draft.id ?? 'new') === id ? draft : null
      }
      if (resource === 'exercises') return { pending: exerciseLibrary.hasPending(expectedGeneration) }
      if (resource === 'content') return { pending: content.pending(expectedGeneration, id) }
      if (resource === 'approvals') return { pending: adminRequests.pending(expectedGeneration, id) }
      return null
    },
    peekRead({ key }, { expectedGeneration = http.generation() } = {}) {
      if (expectedGeneration !== http.generation() || !retainedIdentity()) return null
      const retained = reads.retained(key, expectedGeneration)
      const age = retained && Date.now() - retained.validatedAt
      // Freshness schedules IO; verified retained values remain displayable during refresh.
      return retained && age >= 0 ? retained : null
    },
    retainReads({ owner, keys }, { expectedGeneration = http.generation() } = {}) { reads.retain(owner, keys, expectedGeneration, { mounted: true }) },
    async readCataloguePage({ revalidate, ...query }, { expectedGeneration = http.generation() } = {}) { return readCatalogue(query, expectedGeneration, { force: revalidate === true }) },
    async readPayPage({ revalidate, ...query }, { expectedGeneration = http.generation() } = {}) { return readPay(query, expectedGeneration, { force: revalidate === true }) },
    async readPayDetail({ revalidate, ...query }, { expectedGeneration = http.generation() } = {}) { return readPayDetail(query, expectedGeneration, { force: revalidate === true }) },
    async readContentPage({ revalidate, ...query }, { expectedGeneration = http.generation() } = {}) { return readContentPage(query, expectedGeneration, { force: revalidate === true }) },
    async readAdminPage({ revalidate, ...query }, { expectedGeneration = http.generation() } = {}) { return readAdmins(query, expectedGeneration, { force: revalidate === true }) },
    async readMessageAlerts({ cursor, recheckAssignments }, { expectedGeneration = http.generation() } = {}) {
      if (!cursor && alertBaseline?.generation === expectedGeneration && expectedGeneration === http.generation()) return alertBaseline.page
      const result = await http.get('/api/portal/alerts' + (cursor ? '?' + new URLSearchParams({ cursor }) : ''), { expectedGeneration, sessionBound: true })
      if (http.generation() !== expectedGeneration || !Array.isArray(result?.messages) || !result.cursor) throw new ApiError('API_RESPONSE', 'Check your messages.')
      alertBaseline = { generation: expectedGeneration, page: { ...result, messages: [] } }
      const assignment = currentIdentity?.user.role === 'trainer' && (recheckAssignments || result.messages.length > 0)
      if (result.messages.length || recheckAssignments) {
        // A quiet wake can revoke a booking even when the recipient's inbox
        // has no new rows. Do not wait for a draft to close to check access.
        writeRevision++
        reads.invalidate(expectedGeneration, (name, value) => result.messages.length > 0 ||
          name.startsWith('view/session/') || name.startsWith('sessions/') || name.startsWith('view/calendar/') ||
          value?.scope?.temporaryCover, { assignment, recheck: assignment ? recheckProfile : undefined })
        if (result.messages.length) cachedDirectory = undefined
      }
      return result
    },
    async openMessageSocket(_input, { expectedGeneration = http.generation() } = {}) {
      const grant = await transport.post('/api/portal/socket', {},
        { expectedGeneration, csrf: true, idempotencyKey: crypto.randomUUID() })
      if (http.generation() !== expectedGeneration || !grant?.ticket || !grant.url?.startsWith('wss://')) throw new ApiError('API_RESPONSE', 'Check your connection.')
      return grant
    },
    async updateDevice(input, { expectedGeneration = http.generation() } = {}) {
      const result = await transport.post('/api/portal/device' + (input.binding ? '/remove' : ''), input,
        { expectedGeneration, csrf: true, idempotencyKey: crypto.randomUUID() })
      if (http.generation() !== expectedGeneration || !result?.binding) throw new ApiError('API_RESPONSE', 'Check your notification settings.')
      return result
    },
    async readInboxPage(query, { expectedGeneration = http.generation() } = {}) {
      const value = await readInbox(query, expectedGeneration)
      return { ...value, validatedAt: reads.states(expectedGeneration)[inboxPageKey(query)]?.validatedAt }
    },
    async readSessionPage(query, { expectedGeneration = http.generation() } = {}) {
      const value = await readSessionPage(query, expectedGeneration, { prepare: cachingEnabled(expectedGeneration) })
      if (cachingEnabled(expectedGeneration)) sessionPagePreparation.prepare(sessionPageKey(query), value, expectedGeneration)
      return { ...value, validatedAt: reads.states(expectedGeneration)[sessionPageKey(query)]?.validatedAt }
    },
    async readDirectoryPage({ revalidate, ...query }, { expectedGeneration = http.generation() } = {}) { return readProfileDirectory(query, expectedGeneration, { force: revalidate === true }) },
    async readPortalView({ revalidate = false, ...query }, { expectedGeneration = http.generation() } = {}) { return readView(query, expectedGeneration, { force: revalidate }) },
    async authenticatorStatus({ role, profileId }, { expectedGeneration = http.generation() } = {}) {
      const result = await http.get('/auth/authenticator/status/' + encodeURIComponent(role) + '/' + encodeURIComponent(profileId), { expectedGeneration })
      assertSession(expectedGeneration)
      if (!['available', 'setup_pending', 'unconfirmed', 'unavailable'].includes(result)) {
        throw new ApiError('API_RESPONSE', 'Unable to confirm authenticator status.')
      }
      return result
    },
    async resetAuthenticator(input, { expectedGeneration = http.generation() } = {}) {
      const session = await actionSession(expectedGeneration).catch(error => {
        // A failed preflight cannot have submitted the reset.
        throw new ApiError('RESET_NOT_SENT', error.message, error.status || 503)
      })
      if (!canResetAuthenticator(session.user, input.role)) throw new ApiError('RESET_FORBIDDEN', 'You cannot reset this authenticator.', 403)
      if (!validVerificationCode(input.code)) throw new ApiError('INVALID_CODE', 'Enter the six-digit authenticator code.', 422)
      const result = await http.post('/auth/authenticator/reset', input, { csrf: true, expectedGeneration })
      assertSession(expectedGeneration)
      return result
    },
    async verifyDailyMfa(input, { expectedGeneration = http.generation() } = {}) {
      if (!validVerificationCode(input.code)) throw new ApiError('INVALID_CODE', 'Enter the six-digit authenticator code.', 422)
      await actionSession(expectedGeneration, false, true)
      let result
      try {
        result = await http.post('/auth/daily-mfa/verify', input, { csrf: true, expectedGeneration })
        if (!Number.isFinite(Date.parse(result?.verifiedAt))) throw new ApiError('API_RESPONSE', 'Verification response could not be verified.')
      } catch (error) {
        if (!http.confirmReceipt || !interruptedWrite(error)) throw error
        const receipt = await http.confirmReceipt(async signal => {
          const session = await http.get('/me', { expectedGeneration, authenticated: false, signal,
            accept: value => http.acceptSession(value, { adopt: false }) })
          return { found: session.dailyMfa?.state === 'ready' }
        }, () => expectedGeneration === http.generation())
        if (!receipt) throw error
        result = { sessionReady: true }
      }
      authorityRevision++
      http.advanceAuthority()
      return result
    },
    async recoverProfileSaves({ kind, statusChange } = {}, { expectedGeneration = http.generation() } = {}) {
      if (statusChange) {
        // Package setup already participates in idle profile recovery. Share
        // its exact confirmed result instead of starting another receipt read.
        if (kind === 'packages') return { recovered: savePackage.confirmed(expectedGeneration, statusChange) }
        const commands = { admins: adminManagement.update, exercises: exerciseLibrary }
        return recoverStatus(Object.hasOwn(commands, kind) && commands[kind], expectedGeneration, statusChange)
      }
      return profileRecovery.read(expectedGeneration, kind)
    },
    async readContent(input, { expectedGeneration = http.generation() } = {}) {
      if (!input?.recoveryOnly) return content.read(expectedGeneration, input?.id)
      const identity = currentIdentity?.sessionGeneration === expectedGeneration ? currentIdentity : undefined
      return content.recover(expectedGeneration, identity, input.id)
    },
    async readAdminAttachment(input, { expectedGeneration = http.generation() } = {}) { return adminRequests.attachment(input, expectedGeneration) },
    async reviewReportEmail(input, { expectedGeneration = http.generation() } = {}) { return reportEmail.review(input, expectedGeneration) },
    async sendReportEmail(input, { expectedGeneration = http.generation() } = {}) { return reportEmail.send(input, expectedGeneration) },
    async recoverReportEmail(input, { expectedGeneration = http.generation() } = {}) { return reportEmail.recover(input, expectedGeneration) },
    async retryReportEmail(input, { expectedGeneration = http.generation() } = {}) { return reportEmail.retry(input, expectedGeneration) },
    async prepareReportSharing(input, { expectedGeneration = http.generation() } = {}) { return reportSharing.prepare(input, expectedGeneration) },
    async retryReportSharing(input, { expectedGeneration = http.generation() } = {}) { return reportSharing.retry(input, expectedGeneration) },
    async readAdminRequests(input = {}, { expectedGeneration = http.generation() } = {}) {
      const force = Boolean(input.force || adminRequests.pending(expectedGeneration, input.subject))
      const reviewed = await adminRequests.recover(expectedGeneration, input.subject,
        id => readApprovals({ subject: id }, expectedGeneration, { force: true }))
      const pending = adminRequests.pending(expectedGeneration, input.subject)
      const value = reviewed ?? await readApprovals(input, expectedGeneration, { force })
      const selected = pending ? value.items.find(row => row.id === pending.id) ?? (await readApprovals({ subject: pending.id }, expectedGeneration)).items[0] : null
      return { ...value, pending, selected }
    },
    async decideAdminRequest(input, { expectedGeneration = http.generation() } = {}) { return adminRequests.decide(input, expectedGeneration) },
    async readClientNotes(client, { expectedGeneration = http.generation() } = {}) {
      return clientReads.notes(client, expectedGeneration)
    },
    async readOriginalAssessmentPdfs(input, { expectedGeneration = http.generation() } = {}) { return clientReads.originalPdfHistory(input, expectedGeneration) },
    async readOriginalAssessmentPdf(input, { expectedGeneration = http.generation() } = {}) { return assessmentPdfs.original(input, expectedGeneration) },
    async exportAssessmentPdfs(input, { expectedGeneration = http.generation() } = {}) { return assessmentPdfs.export(input, expectedGeneration) },
    async reviewAssessmentPdfs(input, { expectedGeneration = http.generation() } = {}) { return assessmentPdfs.review(input, expectedGeneration) },
    async importAssessmentPdfs(input, { expectedGeneration = http.generation() } = {}) { return assessmentPdfs.import(input, expectedGeneration) },
    async recoverAssessmentPdfImport(input, { expectedGeneration = http.generation() } = {}) {
      assertSession(expectedGeneration)
      return assessmentPdfs.recover(expectedGeneration, input?.personId)
    },
    async readClientAssessments({ revalidate, ...client }, { expectedGeneration = http.generation() } = {}) {
      return clientReads.assessments(client, expectedGeneration, revalidate === true)
    },
    async readAssessmentHistory(input, { expectedGeneration = http.generation() } = {}) {
      return clientReads.history(input, expectedGeneration)
    },
    async reviewPackageAction(input, { expectedGeneration = http.generation() } = {}) { return packageActions.review(input, expectedGeneration) },
    async reconcilePackageAction(input, { expectedGeneration = http.generation() } = {}) { return packageActions.reconcile(expectedGeneration) },
    async previewPackageReactivation(input, { expectedGeneration = http.generation() } = {}) { return packageReactivation.review(input, expectedGeneration) },
    async previewPackageReactivationDates(input, { expectedGeneration = http.generation() } = {}) { return packageReactivation.preview(input, expectedGeneration) },
    async previewClientReactivation(input, { expectedGeneration = http.generation() } = {}) { return clientReactivation.review(input, expectedGeneration) },
    async previewClientReactivationDates(input, { expectedGeneration = http.generation() } = {}) { return clientReactivation.preview(input, expectedGeneration) },
    async previewClientDeactivation(input, { expectedGeneration = http.generation() } = {}) {
      return clientDeactivation.review(input, expectedGeneration)
    },
    async previewTrainerReactivation(input, { expectedGeneration = http.generation() } = {}) {
      return trainerReactivation.review(input, expectedGeneration)
    },
    async reviewClientRenewal(input, { expectedGeneration = http.generation() } = {}) { return clientRenewal.review(input, expectedGeneration) },
    async previewClientRenewalMatches(input, { expectedGeneration = http.generation() } = {}) { return clientRenewal.preview(input, expectedGeneration) },
    async reviewSessionAcknowledgement(input, { expectedGeneration = http.generation() } = {}) { return sessionAcknowledgements.review(input, expectedGeneration) },
    async reviewSessionSummary(input, { expectedGeneration = http.generation() } = {}) { return sessionSummaries.review(input, expectedGeneration) },
    async reviewSessionOutcome(input, { expectedGeneration = http.generation() } = {}) { return sessionOutcomes.review(input, expectedGeneration) },
    async readClientProgress(input, { expectedGeneration = http.generation() } = {}) {
      if (!input.includeCounts) return readClientProgress(http, readSession, input, expectedGeneration)
      return reads.read(clientProgressKey(input), expectedGeneration, 0,
        () => readClientProgress(http, readSession, input, expectedGeneration), undefined,
        { maxAge: portalResourcePolicy.details.freshFor })
    },
    async reviewSessionMedia(input, { expectedGeneration = http.generation() } = {}) { return sessionMedia.review(input, expectedGeneration) },
    async resumeSessionMedia(input, { expectedGeneration = http.generation() } = {}) { return sessionMedia.resume(input, expectedGeneration) },
    async reviewSessionPlan(input, { expectedGeneration = http.generation() } = {}) { return sessionPlans.review(input, expectedGeneration) },
    async reviewSessionChange(input, { expectedGeneration = http.generation() } = {}) { return sessionChanges.review(input, expectedGeneration) },
    async reviewSessionBooking(input, { expectedGeneration = http.generation() } = {}) { return sessionBooking.review(input, expectedGeneration) },
    async readSessionClient(input, { expectedGeneration = http.generation() } = {}) { return cachedDetail(`details/session-client/${JSON.stringify([input.id, input.clientId])}`, expectedGeneration, () => readLimitedSessionClient(http, actionSession, input, expectedGeneration)) },
    async readSessionDetails(input, { expectedGeneration = http.generation() } = {}) { return cachingEnabled(expectedGeneration) ? (await readView({ view: 'session', subject: input.id }, expectedGeneration, { force: input.revalidate === true })).data : readSessionDetail(http, actionSession, input, expectedGeneration) },
    async reviewClientWeeklySchedule(input, { expectedGeneration = http.generation() } = {}) { return clientWeeklySchedule.review(input, expectedGeneration) },
    async previewClientWeeklySchedule(input, { expectedGeneration = http.generation() } = {}) { return clientWeeklySchedule.preview(input, expectedGeneration) },
    async reviewTrainerDeactivation(input, { expectedGeneration = http.generation() } = {}) { return trainerDeactivation.review(input, expectedGeneration) },
    async previewTrainerDeactivation(input, { expectedGeneration = http.generation() } = {}) { return trainerDeactivation.preview(input, expectedGeneration) },
    async previewClientAssignment(input, { expectedGeneration = http.generation() } = {}) { return clientAssignment.review(input, expectedGeneration) },
    async previewClientMatches(draft, { expectedGeneration = http.generation() } = {}) {
      return clientCreation.preview(draft, expectedGeneration)
    },
    async load({ owner, resources = ['directory', 'calendar', 'library', 'inbox'], onSnapshot, fresh = false, path, calendar, calendarOwner, passive = false, prepareInitial = false, recheckGrants = false } = {}) {
      if (recheckGrants) {
        // Return checks belong to the visible workspace. A change notification
        // can also affect the next page, so keep its broader invalidation.
        const returning = recheckGrants === 'return'
        const quiet = returning || recheckGrants === 'signal'
        reads.invalidate(http.generation(), name => name === 'context' || (!returning && containsTrainerAccess(name)),
          { withhold: !quiet, recheck: quiet ? recheckProfile : undefined, includeMounted: quiet })
        cachedDirectory = undefined
      }
      const alive = () => !owner || activeReadOwners.has(owner)
      const key = JSON.stringify([[...resources].sort(), path, calendar, calendarOwner, passive, prepareInitial])
      if (!fresh && loading && loading.owner === owner && loading.key === key && loading.generation === http.generation() && loading.revision === writeRevision && loading.authority === authorityRevision) {
        if (onSnapshot) {
          loading.listeners.add(onSnapshot)
          if (loading.latest) onSnapshot(loading.latest)
        }
        return loading.promise
      }
      const load = { key, owner, generation: http.generation(), revision: writeRevision, authority: authorityRevision, listeners: new Set(onSnapshot ? [onSnapshot] : []), latest: null, promise: null }
      loading = load
      const operation = (async () => {
        if (!alive()) throw new ApiError('READ_SUPERSEDED', 'The view was closed.')
        const authPolicy = await policy()
        const snapshot = { user: null, data: null, accounts: [], policy: { ...authPolicy, timeZone: 'Asia/Singapore' }, capabilities: { demoControls: false, staffWorkflows: false, realAuthentication: true } }
        let verifiedIdentity, verifiedSession
        let publishing = true
        try {
          if (!alive()) throw new ApiError('READ_SUPERSEDED', 'The view was closed.')
          const identityStarted = performance.now()
          const initialKeys = []
          // A restored document has a cookie but no verified principal or CSRF
          // binding. Establish both before requesting the same bundle as login.
          const initialCandidate = prepareInitial && !passive && authPolicy.initialRead === true && preparedGeneration !== load.generation
          if (initialCandidate && initialGeneration !== load.generation) {
            verifiedSession = await loadIdentity(!fresh)
          }
          const restored = verifiedSession?.readCaching === true && (!verifiedSession.dailyMfa || verifiedSession.dailyMfa.state === 'ready')
          if (initialCandidate && (initialGeneration === load.generation || restored)) {
            initialGeneration = undefined
            const generation = verifiedSession?.sessionGeneration ?? load.generation
            if (!alive() || loading !== load) throw new ApiError('READ_SUPERSEDED', 'The view was closed.')
            recordReturnEvent(restored ? 'preparation-restore' : 'preparation-login')
            let initial
            try {
              await reads.read('context', generation, 0, async ({ stage }) => {
                const value = await http.get('/api/portal/initial', { expectedGeneration: generation, sessionBound: true })
                if (!alive() || loading !== load || load.revision !== writeRevision || load.authority !== authorityRevision) throw new ApiError('READ_SUPERSEDED', 'The view changed while loading.')
                initial = initialRead(http, value, generation, clientAssessments)
                alertBaseline = value.alerts && { generation, page: value.alerts }
                initialKeys.push(...initial.entries.keys())
                reads.retain(preparedViews, ['context', ...initialKeys], generation)
                stage(initial.entries)
                return initial.context
              }, undefined, { force: true, bundle: true })
              if (initial) verifiedSession = rememberReadIdentity(initial.identity, true)
            } catch (error) {
              reads.retain(preparedViews, [], generation)
              if (!['initial_capacity', 'DAILY_MFA_REQUIRED'].includes(error.code)) throw error
              if (error.code !== 'initial_capacity') verifiedSession = await loadIdentity(false)
            }
          }
          verifiedSession ??= await loadIdentity(!fresh)
          recordReturnEvent('session-verified', performance.now() - identityStarted)
          const { sessionGeneration, expiresAt, dailyMfa } = verifiedSession
          let user = verifiedSession.user
          verifiedIdentity = { id: user.id, role: user.role, sessionGeneration }
          if (!alive()) throw new ApiError('READ_SUPERSEDED', 'The view was closed.')
          if (dailyMfa && dailyMfa.state !== 'ready') {
            return { ...snapshot, user, sessionGeneration, sessionExpiresAt: expiresAt, dailyMfa }
          }
          const preparing = prepareInitial && verifiedSession.readCaching === true && preparedGeneration !== sessionGeneration
          const preparedKeys = new Set(preparing ? [...initialKeys, 'context', 'summary', 'ownProfile', 'ownEmail', ...(user.role === 'trainer' && user.trainerId ? [directoryPageKey({ resource: 'trainers', subject: user.trainerId })] : [])] : [])
          if (preparing) {
            reads.retain(preparedViews, [...preparedKeys], sessionGeneration)
            readActivity = { ...readActivity, ready: true, connected: true }
            scheduler.pause(!readActivity.visible || globalThis.document?.hidden)
          }
          if (fresh && !passive && verifiedSession.readCaching) {
            const retry = new Set()
            for (const [name, state] of Object.entries(reads.states(sessionGeneration))) {
              if (!state.error || state.errorCode === 'READ_DEFERRED') continue
              // The session screen retries its own conditional GET on navigation.
              // The prior error remains visible until that replacement settles.
              if (state.loading && name.startsWith('view/session/')) continue
              retry.add(name)
              const client = /^details\/clients\/([^/]+)\/(?:notes|assessments)\//.exec(name)
              // A child version failure can be caused by a still-fresh parent.
              if (client && state.errorCode === 'API_RESPONSE') retry.add(directoryPageKey({ resource: 'clients', subject: client[1] }))
            }
            if (retry.size) reads.invalidate(sessionGeneration, name => retry.has(name))
          }
          const accountWarm = new Map()
          let authorityFailure, rejectAuthority
          const authorityFailed = new Promise((_, reject) => { rejectAuthority = reject })
          void authorityFailed.catch(() => {})
          const guarded = task => {
            if (!alive()) return Promise.reject(new ApiError('READ_SUPERSEDED', 'The view was closed.'))
            if (authorityFailure) return Promise.reject(authorityFailure)
            return Promise.race([task(), authorityFailed])
          }
          const warmFailed = error => {
            if (['DAILY_MFA_REQUIRED', 'SESSION_EXPIRED', 'SESSION_RECHECK', 'SESSION_CHANGED', 'CSRF_REJECTED'].includes(error.code)) {
              authorityFailure = error
              publishing = false
              if (sessionGeneration === http.generation() && load.authority === authorityRevision) { readActivity.ready = false; scheduler.pause() }
              rejectAuthority(error)
            }
            return { error }
          }
          // A temporary receipt outage cannot establish a write outcome. Keep the
          // intent, but let unrelated authorised resources refresh normally.
          const checkPending = task => guarded(task).catch(error => {
            if (error.code !== 'SAVE_UNCERTAIN') throw error
            return null
          })
          await checkPending(() => clientWeeklySchedule.reconcile(sessionGeneration))
          await checkPending(() => trainerDeactivation.reconcile(sessionGeneration))
          await checkPending(() => clientAssignment.reconcile(sessionGeneration))
          await checkPending(() => progressReports.reconcile(sessionGeneration, readSession))
          await checkPending(() => recoverPurchase(packageReactivation, sessionGeneration))
          await checkPending(() => recoverPurchase(packageActions, sessionGeneration))
          const clientRenewalRecovered = await checkPending(() => recoverPurchase(clientRenewal, sessionGeneration))
          if (user.role === 'trainer' && verifiedSession.readCaching) {
            // Recheck access before a detail route can restore a retained draft.
            const subjects = new Set(sessionIntents.flatMap(intent => intent.subjects?.(sessionGeneration) ?? intent.subject(sessionGeneration)).filter(Boolean))
            for (const subject of subjects) {
              try { await guarded(() => sessionHttp.verifySessionAccess(subject, sessionGeneration)) }
              catch (error) { if (!error.resourceDenied) throw error }
            }
          }
          await checkPending(() => trainerAvailability.recover(sessionGeneration))
          await checkPending(() => clientReactivation.recover(sessionGeneration))
          await checkPending(() => clientDeactivation.recover(sessionGeneration))
          if (verifiedSession.readCaching) await checkPending(() => personalMessages.reconcileForSession(verifiedSession))
          // Start independent account values immediately after verified authentication.
          // The negotiated session capability avoids querying older server projections.
          if (verifiedSession.readCaching === true && !passive) {
            const warm = (name, fetch) => accountWarm.set(name, reads.read(name, sessionGeneration, 0, fetch, undefined, { maxAge: portalResourcePolicy[name].freshFor, speculative: true }).then(value => ({ value }), warmFailed))
            if (user.role === 'owner') warm('ownProfile', ({ speculative }) => ownerProfile.readForSession(verifiedSession, speculative ? 'speculative' : 'foreground'))
            if (user.role === 'trainer' && user.selfProfileAuthority) accountWarm.set('ownTrainer', readProfileDirectory({ resource: 'trainers', subject: user.trainerId }, sessionGeneration, { speculative: true }).then(value => ({ value }), warmFailed))
            if (['owner', 'trainer'].includes(user.role)) warm('ownEmail', ({ speculative }) => emailMethods.pendingEmailForSession(verifiedSession, speculative ? 'speculative' : 'foreground'))
          }
          const dataRevision = writeRevision
          const checkingPurchase = [packageActions, packageReactivation, clientRenewal].some(command => command.recovery.hasPending(sessionGeneration))
          const sameBusinessDay = cachedDirectory && businessClock(new Date(Date.parse(cachedDirectory.serverAt) + Date.now() - directoryReceivedAt)).date === cachedDirectory.businessDate
          const boundedContext = verifiedSession.readCaching === true
          const directory = boundedContext
            ? await guarded(() => reads.read('context', sessionGeneration, 0, async () => {
              const value = await http.get('/api/portal/context', { expectedGeneration: sessionGeneration, sessionBound: true })
              const identity = http.acceptSession(value?.identity, { adopt: false })
              if (identity.dailyMfa && identity.dailyMfa.state !== 'ready') throw new ApiError('DAILY_MFA_REQUIRED', 'Verify your authenticator to continue.', 423)
              const context = portalContext(value, identity.user)
              rememberReadIdentity(identity, true)
              return context
            }, undefined, { maxAge: !checkingPurchase && (initialKeys.length || sameBusinessDay) ? portalResourcePolicy.context.freshFor : 0 }))
            : directoryGeneration === sessionGeneration && sameBusinessDay && cachedDirectory && !resources.includes('directory')
              ? cachedDirectory
              : await guarded(() => reads.read('directory', sessionGeneration, 0, async () => directorySnapshot(await http.get('/api/directory', { expectedGeneration: sessionGeneration }), user)))
          if (boundedContext) user = currentIdentity.user
          if (user.role === 'admin' && directory.blockedActions) {
            user = { ...user, approvalNeeded: Object.fromEntries(directory.blockedActions.map(area => [area, true])) }
          }
          if (user.role === 'trainer' && directory.canManageSchedules !== undefined) user = { ...user, canManageSchedules: directory.canManageSchedules }
          if (directory.canExchangeHealthForms) user = { ...user, healthFormExchange: true }
          assertSession(sessionGeneration)
          if (!alive()) throw new ApiError('READ_SUPERSEDED', 'The view was closed.')
          if (loading === load && dataRevision === writeRevision && load.authority === authorityRevision) {
            // Trainers' coaching notes remain independent of Add and Edit Clients.
            if (user.role === 'admin' && !adminAllows(user, 'clientDetails')) {
              saveClientDetails.recovery.retireForGrantLoss(sessionGeneration)
              saveClientNotes.recovery.retireForGrantLoss(sessionGeneration)
            } else if (user.role === 'trainer' && directory.canAddClient === false) {
              saveClientDetails.recovery.retireForGrantLoss(sessionGeneration)
            }
            if ((user.role === 'trainer' && directory.canManageSchedules === false) || !adminAllows(user, 'sessionScheduling')) {
              clientWeeklySchedule.recovery.retireForGrantLoss(sessionGeneration)
            }
            if (!adminAllows(user, 'trainerAssignment')) clientAssignment.recovery.retireForGrantLoss(sessionGeneration)
            if (!adminAllows(user, 'clientLifecycle')) {
              clientDeactivation.recovery.retireForGrantLoss(sessionGeneration)
              clientReactivation.recovery.retireForGrantLoss(sessionGeneration)
            }
            if (!canEditTrainerRates(user)) saveTrainerRates.recovery.retireForGrantLoss(sessionGeneration)
            if (!canManageTrainerGrants(user)) saveTrainerApprovals.recovery.retireForGrantLoss(sessionGeneration)
            if (user.role === 'admin' && !adminAllows(user, 'trainerDetails')) saveTrainerDetails.recovery.retireForGrantLoss(sessionGeneration)
          }
          const packageAccess = user.role === 'owner' || (user.role === 'admin'
            ? !user.approvalNeeded?.clientPackages : directory.canManagePackages)
          if (packageAccess === false && loading === load && dataRevision === writeRevision && load.authority === authorityRevision) {
            for (const command of [clientRenewal, packageReactivation, packageActions]) {
              command.recovery.retireForGrantLoss(sessionGeneration)
            }
          }
          // Only the current account-wide grant can retire a PDF import. A
          // scoped Client response or a missing capability cannot establish loss.
          if (user.role !== 'owner' && directory.canExchangeHealthForms === false &&
              loading === load && dataRevision === writeRevision && load.authority === authorityRevision) {
            assessmentPdfs.retireImport(sessionGeneration)
          }
          // An accepted directory change is new membership evidence, unlike a focus event.
          if (cachedDirectory && directoryGeneration === sessionGeneration &&
              (directory.canExchangeHealthForms !== cachedDirectory.canExchangeHealthForms ||
               directory.canManageSchedules !== cachedDirectory.canManageSchedules ||
               JSON.stringify(directory.blockedActions) !== JSON.stringify(cachedDirectory.blockedActions) || directory.canAddClient !== cachedDirectory.canAddClient || directory.canManagePackages !== cachedDirectory.canManagePackages)) {
            reads.invalidate(sessionGeneration, containsTrainerAccess, { withhold: true, recheck: recheckProfile })
          }
          if (cachedDirectory && directoryGeneration === sessionGeneration && JSON.stringify(directory.data) !== JSON.stringify(cachedDirectory.data)) reads.invalidate(sessionGeneration)
          if (directory !== cachedDirectory) directoryReceivedAt = Date.now()
          cachedDirectory = directory
          directoryGeneration = sessionGeneration
          const home = directory.readCaching && /^#?\/?dashboard(?:\/|$)/.test(path ?? '')
          const dayRoute = (path ?? '').match(/dashboard\/day\/(\d{4}-\d{2}-\d{2})$/)?.[1]
          const selection = calendarSelection(calendarOwner && calendarOwner !== user.id ? null : calendar, directory.businessDate)
          const dates = home ? dayRoute ? [dayRoute] : calendarDays(selection.date, selection.mode) : null
          const calendarQuery = dates ? { view: 'calendar', start: dates[0], end: dates.at(-1) } : null
          const calendarKey = calendarQuery ? portalViewKey(calendarQuery) : 'calendar'
          if (preparing) { preparedKeys.add(calendarKey); reads.retain(preparedViews, [...preparedKeys], sessionGeneration) }
          const verifyCalendar = Boolean(calendarQuery && fresh && !directory.readCaching)
          let calendarAuthorized = !verifyCalendar
          const pendingResources = new Set()
          const resourceStates = () => {
            const states = reads.states(sessionGeneration)
            // The first publication precedes registration of a never-read range.
            // Do not present those dates as confirmed empty days.
            const waitingForCalendar = (verifyCalendar && !calendarAuthorized) ||
              (pendingResources.has('calendar') && !states[calendarKey])
            return { ...states, calendar: waitingForCalendar ? { ...states[calendarKey], ready: false, loading: true } : states[calendarKey], ...(directory.readCaching && !/^#?\/?messages(?:\/|$)/.test(path ?? '') ? { inbox: states.summary } : {}) }
          }
          const compose = () => {
            const calendarValue = reads.value(calendarKey, sessionGeneration)
            const calendar = (calendarAuthorized ? calendarQuery ? calendarValue?.data : calendarValue : null) ?? {}
            const library = reads.value('library', sessionGeneration)
            const inbox = reads.value('inbox', sessionGeneration)
            const summary = reads.value('summary', sessionGeneration)
            const ownTrainer = user.role === 'trainer' && reads.retained(directoryPageKey({ resource: 'trainers', subject: user.trainerId }), sessionGeneration)
            const trainerProfile = ownTrainer && ownTrainer.value.scope?.authority === user.selfProfileAuthority && Date.now() - ownTrainer.validatedAt < portalResourcePolicy.ownProfile.freshFor ? { ...ownTrainer.value, validatedAt: ownTrainer.validatedAt } : undefined
            const data = { clients: [], trainers: [], packages: [], ...directory.data, ...calendar, ...(library ? { exerciseLibrary: library.items } : {}), ...(inbox ? { messages: inbox.messages } : {}) }
            return { ...snapshot, ...directory, directoryReceivedAt, homeSummary: summary, accountReads: { profile: reads.value('ownProfile', sessionGeneration), emailChange: reads.value('ownEmail', sessionGeneration), ...(trainerProfile ? { trainerProfile } : {}) }, sessionExpiresAt: expiresAt, dailyMfa, data, clientRenewalRecovered, user, sessionGeneration, policy: { ...snapshot.policy, ...(library ? { exerciseCategories: library.categories } : {}), ...directory.packagePolicy, ...directory.trainerProfilePolicy, ...directory.clientOnboardingPolicy, ...directory.trainerOnboardingPolicy }, capabilities: { ...snapshot.capabilities, readCaching: directory.readCaching, sessionUndoWrites: directory.sessionUndoWrites, sessionMediaWorkflows: directory.sessionMediaWorkflows, packageActionWrites: directory.packageActionWrites && (['owner', 'admin'].includes(user.role) || directory.canManagePackages === true), staffWorkflows: true, apiBackedWorkflows: true, exerciseLibraryWorkflows: directory.exerciseLibraryWorkflows, remunerationWorkflows: directory.remunerationWorkflows && canViewRemuneration(user), sessionPlanWrites: directory.sessionPlanWrites, sessionOutcomeWrites: directory.sessionOutcomeWrites, progressReportWrites: directory.progressReportWrites, sessionAcknowledgementWrites: directory.sessionAcknowledgementWrites, sessionSummaryWrites: directory.sessionSummaryWrites, sessionChangeWrites: directory.sessionChangeWrites && user.role === 'trainer', sessionPostponementWrites: directory.sessionPostponementWrites, sessionBookingWrites: directory.sessionBookingWrites && ['owner', 'admin'].includes(user.role), sessionReads: directory.sessionReads, clientWeeklyScheduleWrites: directory.clientWeeklyScheduleWrites, trainerDeactivationWrites: directory.trainerDeactivationWrites && ['owner', 'admin'].includes(user.role), clientAssignmentWrites: directory.clientAssignmentWrites && ['owner', 'admin'].includes(user.role), trainerCreation: directory.trainerCreation && ['owner', 'admin'].includes(user.role), packageReactivationWrites: directory.packageReactivationWrites && (['owner', 'admin'].includes(user.role) || directory.canManagePackages === true), clientRenewalWrites: directory.clientRenewalWrites && (['owner', 'admin'].includes(user.role) || directory.canManagePackages === true), clientReactivationWrites: directory.clientReactivationWrites && ['owner', 'admin'].includes(user.role), clientDeactivationWrites: directory.clientDeactivationWrites && ['owner', 'admin'].includes(user.role), personalMessages: directory.personalMessages, trainerAvailabilityWrites: directory.trainerAvailabilityWrites && user.role === 'trainer', requestResolutionWrites: directory.personalMessages && directory.requestResolutionWrites && ['owner', 'admin'].includes(user.role), requestCancellationWrites: directory.personalMessages && directory.requestCancellationWrites && user.role === 'trainer', renewalDismissalWrites: directory.personalMessages && directory.renewalDismissalWrites, contentWorkflows: directory.contentWorkflows && ['owner', 'admin'].includes(user.role), clientAssessmentWorkflows: directory.clientAssessmentWorkflows, clientCreation: directory.clientCreation && (directory.canAddClient ?? canAddClient(user, data.trainers)), trainerReactivationWrites: directory.trainerReactivationWrites && ['owner', 'admin'].includes(user.role), trainerPersonalWrites: directory.trainerPersonalWrites && (managesOperations(user) || (user.role === 'trainer' && Boolean(user.trainerId))), trainerEmailWrites: directory.trainerEmailWrites, trainerEmailCorrections: directory.trainerEmailCorrections, trainerEmailVerification: directory.trainerEmailVerification, trainerEmailApproval: directory.trainerEmailApproval, trainerRateWrites: directory.trainerRateWrites && canEditTrainerRates(user), clientNoteWrites: directory.clientNoteWrites, clientPersonalWrites: directory.clientPersonalWrites, trainerApprovalWrites: directory.trainerApprovalWrites && canManageTrainerGrants(user), packageWrites: Boolean(directory.packagePolicy) && ['owner', 'admin'].includes(user.role) } }
          }
          const publish = () => {
            if (preparing || !alive() || !publishing || dataRevision !== writeRevision || load.authority !== authorityRevision) return
            assertSession(sessionGeneration)
            load.latest = { ...compose(), resources: resourceStates(), pendingResources: [...pendingResources] }
            for (const listener of load.listeners) listener(load.latest)
          }
          const loaders = {
            calendar: directory.sessionReads ? () => calendarQuery ? readView(calendarQuery, sessionGeneration).then(value => value.data) : http.get('/api/session-calendar', { expectedGeneration: sessionGeneration }).then(value => sessionCalendar(value, user)) : null,
            library: directory.exerciseLibraryWorkflows && !directory.readCaching ? () => exerciseLibrary.readCatalogue(sessionGeneration) : null,
            inbox: directory.personalMessages ? async () => directory.readCaching ? { messages: [] } : personalMessages.readForSession({ user, sessionGeneration, clients: directory.data.clients }) : null,
          }
          if (directory.readCaching) {
            loaders.summary = () => portalSummary(http, verifiedSession)
            if (accountWarm.has('ownTrainer')) loaders.ownTrainer = () => readProfileDirectory({ resource: 'trainers', subject: user.trainerId }, sessionGeneration)
            if (user.role === 'owner') loaders.ownProfile = ({ speculative }) => ownerProfile.readForSession(verifiedSession, speculative ? 'speculative' : 'foreground')
            if (user.role === 'owner' || directory.trainerEmailWrites) loaders.ownEmail = ({ speculative }) => emailMethods.pendingEmailForSession(verifiedSession, speculative ? 'speculative' : 'foreground')
          }
          const boundedRoute = /^#?\/?(?:sessions|clients|trainers|my-profile|remuneration)(?:\/|$)/.test(path ?? '')
          const selectedResources = directory.readCaching && boundedRoute ? resources.filter(name => name !== 'calendar') : resources
          const routeResources = directory.readCaching ? selectedResources.filter(name => name !== 'inbox' || /^#?\/?messages(?:\/|$)/.test(path ?? '')) : selectedResources
          // A wake also checks the account fields on screen, without warming other pages.
          const accountResources = Object.keys(loaders).filter(name => name.startsWith('own') &&
            (!passive || (recheckGrants && reads.isMounted(name, sessionGeneration))))
          const selected = [...new Set([...routeResources, ...(directory.readCaching ? ['summary'] : []), ...accountResources])].filter(name => loaders[name])
          if (alive() && loading === load && owner) reads.retain(owner, [...routeResources.filter(name => loaders[name]).map(name => name === 'calendar' ? calendarKey : name), ...(home ? ['summary'] : [])], sessionGeneration, { mounted: true })
          for (const name of selected) pendingResources.add(name)
          publish()
          const failures = await guarded(() => Promise.all(selected.map(name => (accountWarm.has(name) ? accountWarm.get(name).then(result => { if (result.error) throw result.error; return result.value }) : name === 'calendar' && calendarQuery ? readView(calendarQuery, sessionGeneration, { force: verifyCalendar }) : reads.read(name === 'calendar' ? calendarKey : name, sessionGeneration, 0, loaders[name], publish, { maxAge: name.startsWith('own') || name === 'summary' ? portalResourcePolicy[name].freshFor : 0, speculative: name.startsWith('own') })).then(() => { if (name === 'calendar') calendarAuthorized = true; return null }, error => {
            if (['DAILY_MFA_REQUIRED', 'SESSION_EXPIRED', 'SESSION_RECHECK', 'SESSION_CHANGED', 'forbidden'].includes(error.code) || [401, 403].includes(error.status)) {
              publishing = false
              throw error
            }
            return error
          }).finally(() => { pendingResources.delete(name); publish() }))))
          // A terminal identity failure retires the view immediately, even if another read hangs.
          // Ordinary resource failures remain scoped for progressive UI consumers.
          if ((preparing || !load.listeners.size) && failures.some(Boolean)) throw failures.find(Boolean)
          assertSession(sessionGeneration)
          if (dataRevision !== writeRevision || load.authority !== authorityRevision) throw new ApiError('READ_SUPERSEDED', 'The data changed while it was loading.')
          const warmAnchor = dayRoute ?? (selection.mode === 'month' ? `${selection.date.slice(0, 7)}-01` : selection.date)
          const warmKey = `${selection.mode}/${warmAnchor}`
          if (alive() && path && directory.readCaching && (preparing || (readActivity.visible && readActivity.connected && readActivity.ready)) && (preparing || !warming || warming.generation !== sessionGeneration || warming.key !== warmKey || warming.authority !== authorityRevision || (warming.retryAt && Date.now() >= warming.retryAt))) {
            const warm = { generation: sessionGeneration, key: warmKey, authority: authorityRevision, owner, requests: preparedKeys }
            warming = warm
            const retainChildren = children => {
              if (!alive() || warming !== warm || authorityRevision !== warm.authority || dataRevision !== writeRevision) throw new ApiError('READ_SUPERSEDED', 'The data changed while it was loading.')
              for (const key of children.keys()) warm.requests.add(key)
              reads.retain(preparedViews, [...warm.requests], sessionGeneration)
              return children
            }
            const onPrepared = preparing ? (records, page, resource) =>
              retainChildren(preparedRoster(http, resource, records, page, user, clientAssessments, sessionGeneration)) : undefined
            const warmRead = async (key, read) => {
              await scheduler.run(() => {
                assertSession(sessionGeneration)
                if (!alive() || warming !== warm || authorityRevision !== warm.authority) throw new ApiError('READ_SUPERSEDED', 'The view was closed.')
              }, { speculative: true })
              if (!warm.requests.has(key)) {
                warm.requests.add(key)
                if (preparing) reads.retain(preparedViews, [...warm.requests], sessionGeneration)
              }
              try { return await read() } catch (error) {
                if (preparing) warmFailed(error)
                if (preparing || ['NETWORK_ERROR', 'DAILY_MFA_REQUIRED', 'SESSION_EXPIRED', 'SESSION_RECHECK', 'SESSION_CHANGED', 'CSRF_REJECTED', 'READ_DEFERRED', 'READ_SUPERSEDED'].includes(error.code)) throw error
                // A failed resource does not suppress independent later groups.
                warm.retryAt = Math.min(warm.retryAt ?? Infinity, Date.now() + portalResourcePolicy.calendar.freshFor)
              }
            }
            // Weeks stay sequential; the visibility checkpoint parks hidden preparation.
            const preparation = (async () => {
              for (let week = 0; week < 4; week++) {
                if (!alive() || warming !== warm || http.generation() !== sessionGeneration || authorityRevision !== warm.authority) return
                const start = shiftCalendarDate(warmAnchor, week * 7)
                const query = { view: 'calendar', start, end: shiftCalendarDate(start, 6) }
                await warmRead(portalViewKey(query), () => readView(query, sessionGeneration, { speculative: true }))
              }
              // Pages are independent bounded representations, warmed in usage order.
              const pages = [
                { kind: 'sessions', key: sessionPageKey({}), read: () => readSessionPage({}, sessionGeneration, { speculative: true, prepare: preparing, retainChildren }) },
                { kind: 'clients', key: directoryPageKey({ resource: 'clients' }), read: () => readDirectory({ resource: 'clients' }, sessionGeneration, { speculative: true, onPrepared }) },
                { kind: 'trainers', key: directoryPageKey({ resource: 'trainers' }), read: () => readDirectory({ resource: 'trainers' }, sessionGeneration, { speculative: true, onPrepared }) },
                ...(canViewRemuneration(user) && directory.currentPayCycle ? [{ key: payPageKey({ cycle: directory.currentPayCycle }), read: () => readPay({ cycle: directory.currentPayCycle }, sessionGeneration, { speculative: true }) }] : []),
                ...((directory.canManagePackages || (directory.canAddClient ?? canAddClient(user, directory.data.trainers))) ? [{ kind: 'packages', key: catalogueKey({ resource: 'packages' }), read: () => readCatalogue({ resource: 'packages' }, sessionGeneration, { speculative: true }) }] : []),
                ...(directory.exerciseLibraryWorkflows ? [{ kind: 'exercises', key: catalogueKey({ resource: 'exercises', status: 'active' }), read: () => readCatalogue({ resource: 'exercises', status: 'active' }, sessionGeneration, { speculative: true }) }] : []),
                ...(user.role === 'owner' ? [{ kind: 'admins', key: adminPageKey({}), read: () => readAdmins({}, sessionGeneration, { speculative: true }) }] : []),
                ...(directory.personalMessages ? [{ key: inboxPageKey({}), read: () => readInbox({}, sessionGeneration, { speculative: true }) }] : []),
                ...(['owner', 'admin'].includes(user.role) ? [{ key: approvalKey({}), read: () => readApprovals({}, sessionGeneration, { speculative: true }) }] : []),
                ...(directory.contentWorkflows && ['owner', 'admin'].includes(user.role) ? [{ kind: 'content', key: contentPageKey({}), read: () => readContentPage({}, sessionGeneration, { speculative: true }) }] : []),
              ]
              for (const page of pages) {
                if (!alive() || warming !== warm || http.generation() !== sessionGeneration || authorityRevision !== warm.authority) return
                const value = await warmRead(page.key, page.read)
                if (preparing) await prepareInitialDetails(page.kind, value, {
                  user, capabilities: compose().capabilities, retain: warmRead,
                  read: {
                    session: id => readView({ view: 'session', subject: id }, sessionGeneration),
                    directory: query => readProfileDirectory(query, sessionGeneration),
                    notes: client => clientReads.notes(client, sessionGeneration),
                    assessments: client => clientReads.assessments(client, sessionGeneration),
                    progress: id => reads.read(clientProgressKey({ id, includeCounts: true }), sessionGeneration, 0, () => readClientProgress(http, readSession, { id, includeCounts: true }, sessionGeneration), undefined, { maxAge: portalResourcePolicy.details.freshFor }),
                    sessions: query => readSessionPage(query, sessionGeneration),
                    email: id => methods.pendingTrainerEmailChange({ id }, sessionGeneration),
                    catalogue: (query, validatedPage) => validatedPage ? reads.read(catalogueKey(query), sessionGeneration, 0, async () => validatedPage, undefined, { maxAge: portalResourcePolicy.packages.freshFor }) : readCatalogue(query, sessionGeneration),
                    admin: item => cachedDetail(`details/admins/${JSON.stringify(item.id)}`, sessionGeneration, async () => item),
                    content: query => readContentPage(query, sessionGeneration),
                  },
                })
              }
              if (preparing) {
                assertSession(sessionGeneration)
                if (!alive() || warming !== warm || dataRevision !== writeRevision || authorityRevision !== warm.authority) throw new ApiError('READ_SUPERSEDED', 'The data changed while it was loading.')
                preparedGeneration = sessionGeneration
              }
            })()
            const background = preparation.catch(error => {
              if (preparing) { if (warming === warm) reads.retain(preparedViews, [], sessionGeneration); return }
              if (warming === warm) { warm.failure = error.code; warm.retryAt = error.code === 'NETWORK_ERROR' ? null : Date.now() + portalResourcePolicy.calendar.freshFor }
              // Authentication signals must retire the current account through its
              // owning load; ordinary warming failures leave foreground data intact.
              if ((error.code === 'SESSION_EXPIRED' || (alive() && warming === warm)) && ['NETWORK_ERROR', 'DAILY_MFA_REQUIRED', 'SESSION_EXPIRED', 'SESSION_RECHECK', 'SESSION_CHANGED', 'CSRF_REJECTED'].includes(error.code) && (sessionGeneration === http.generation() || error.code === 'SESSION_EXPIRED') && authorityRevision === warm.authority) {
                if (error.code === 'NETWORK_ERROR') { readActivity.connected = false; scheduler.pause() }
                globalThis.window?.dispatchEvent(new CustomEvent(PORTAL_READ_FAILED, { detail: { error, scope: portalReadScope(user, sessionGeneration) } }))
              }
            })
            if (preparing) {
              const preparationStarted = performance.now()
              recordReturnEvent('preparation-start')
              await guarded(() => preparation)
              recordReturnEvent('preparation-ready', performance.now() - preparationStarted)
            }
            else void background
          }
          if (preparing && preparedGeneration !== sessionGeneration) throw new ApiError('READ_SUPERSEDED', 'Initial views have not finished loading.')
          return { ...compose(), resources: resourceStates() }

        }
        catch (error) {
          publishing = false
          if (verifiedSession && verifiedSession.sessionGeneration === http.generation() && (error.code === 'DAILY_MFA_REQUIRED')) return { ...snapshot, user: verifiedSession.user, sessionGeneration: verifiedSession.sessionGeneration, sessionExpiresAt: verifiedSession.expiresAt, dailyMfa: { state: 'locked', nextCheckAt: null } }
          if (load.generation === http.generation() && (['SESSION_EXPIRED', 'SESSION_RECHECK', 'forbidden'].includes(error.code) || [401, 403].includes(error.status))) {
            reads.clear()
            cachedDirectory = undefined
          }
          if (error.code === 'SESSION_EXPIRED' || error.code === 'SESSION_RECHECK') {
            recordReturnEvent(error.code === 'SESSION_EXPIRED' ? 'session-expired' : 'session-recheck')
            return error.code === 'SESSION_EXPIRED' ? snapshot : { ...snapshot, authNotice: error.message }
          }
          // A failed directory read must not conceal a verified account/role change.
          // This metadata may retire recovery state, never authorize private UI.
          if (verifiedIdentity && error.code !== 'SESSION_CHANGED') error.verifiedIdentity = verifiedIdentity
          throw error
        }
      })()
      load.promise = operation
      try { return await operation }
      finally { if (loading === load) loading = null }
    },
    async session(request, { expectedGeneration = http.generation() } = {}) {
      const { operation, input } = authRequest(request, 'api')
      return methods[operation](input, expectedGeneration)
    },
    async invoke(request, { expectedGeneration = http.generation() } = {}) {
      const { service, operation, input } = portalRequest(request, 'api')
      if (service === 'exerciseLibraryService' && operation === 'save') return exerciseLibrary.save(input, expectedGeneration)
      if (service === 'exerciseLibraryService' && operation === 'getAll') return (await exerciseLibrary.catalogue(expectedGeneration)).items
      if (service === 'exerciseLibraryService' && operation === 'loadMedia') return exerciseLibrary.loadMedia(input, expectedGeneration)
      if (service === 'sessionService' && operation === 'previewPostponement') return sessionPostponement.review(input, expectedGeneration)
      if (service === 'sessionService' && operation === 'postpone') return sessionPostponement.save(input, expectedGeneration)
      if (service === 'sessionService' && operation === 'previousPlanFor') return sessionPlans.previous(input, expectedGeneration)
      if (service === 'sessionService' && operation === 'copyPreviousPlan') return sessionPlans.copy(input, expectedGeneration)
      if (service === 'sessionService' && operation === 'markWhatsAppOpened') return sessionHandoffs.mark(input, expectedGeneration)
      if (service === 'remunerationService' && operation === 'list') return remuneration.list(expectedGeneration)
      if (service === 'remunerationService' && operation === 'detail') return (await readPayDetail(input, expectedGeneration, { force: input.fresh === true })).items[0]
      if (service === 'remunerationService' && operation === 'approveAll') return remuneration.approveAll(input, expectedGeneration)
      if (service === 'remunerationService' && operation === 'approve') return remuneration.approve(input, expectedGeneration)
      if (service === 'clientService' && operation === 'recordProgressReportAction') return progressReports.record(input, expectedGeneration)
      if (service === 'clientService' && operation === 'progressReportHistory') return clientReads.reportHistory(input, expectedGeneration)
      if (service === 'sessionService' && operation === 'signoff') return sessionAcknowledgements.sign(input, expectedGeneration)
      if (service === 'sessionService' && operation === 'acknowledge') return sessionAcknowledgements.save(input, expectedGeneration)
      if (service === 'sessionService' && operation === 'saveClientSummary') return sessionSummaries.save(input, expectedGeneration)
      if (service === 'sessionService' && operation === 'saveOutcome') return sessionOutcomes.save(input, expectedGeneration)
      if (service === 'sessionService' && operation === 'loadVideo') return sessionMedia.load(input, expectedGeneration)
      if (service === 'sessionService' && operation === 'saveVideo') return sessionMedia.save(input, expectedGeneration)
      if (service === 'sessionService' && operation === 'removeVideo') return sessionMedia.save(input, expectedGeneration, true)
      if (service === 'sessionService' && operation === 'saveExercisePlan') return sessionPlans.save(input, expectedGeneration)
      if (service === 'sessionService' && ['requestTimeChange', 'requestTrainerChange'].includes(operation)) return sessionChanges.save({ sessionId: input.sessionId, reviewed: input.reviewed, kind: operation === 'requestTimeChange' ? 'time' : 'trainer', patch: operation === 'requestTimeChange' ? input.patch : { replacementTrainerId: input.replacementTrainerId } }, expectedGeneration)
      if (service === 'sessionService' && operation === 'updateDetails') return sessionBooking.save(input, expectedGeneration)
      if (service === 'clientService' && operation === 'saveFixedWeeklySchedule') return clientWeeklySchedule.save(input, expectedGeneration)
      if (service === 'clientService' && operation === 'reassignTrainer') return clientAssignment.save({ id: input.id, ...(input.draft.retryOnly && { retryOnly: true }), reviewed: input.draft.reviewed, trainerId: input.draft.trainerId }, expectedGeneration)
      if (service === 'clientService' && operation === 'saveAssessment') return clientAssessments.save(input, expectedGeneration)
      if (service === 'clientService' && operation === 'reactivate') return clientReactivation.save(input, expectedGeneration)
      if (service === 'clientService' && operation === 'deactivate') return clientDeactivation.save(input, expectedGeneration)
      if (service === 'messageService' && operation === 'undo') return messageUndo(input, expectedGeneration)
      if (service === 'clientService' && ['deactivatePackage', 'deletePackageSessions'].includes(operation)) return packageActions.save({ id: input.id, ...input.options, operation: operation === 'deactivatePackage' ? 'deactivate' : 'delete_sessions' }, expectedGeneration)
      if (service === 'clientService' && operation === 'reactivatePackage') return packageReactivation.save({ id: input.id, ...input.options }, expectedGeneration)
      if (service === 'clientService' && operation === 'renewPackage') return clientRenewal.save(input, expectedGeneration)
      if (service === 'trainerService' && operation === 'create') return trainerCreation.create(input, expectedGeneration)
      if (service === 'clientService' && operation === 'create') return clientCreation.create(input, expectedGeneration)
      if (service === 'trainerService' && operation === 'isSelectableForAvailability') {
        await actionSession(expectedGeneration)
        return trainerSelectableForAvailability(input.trainer)
      }
      if (service === 'trainerService' && operation === 'deactivate') return trainerDeactivation.save(input, expectedGeneration)
      if (service === 'trainerService' && operation === 'reactivate') return trainerReactivation.save(input, expectedGeneration)
      if (service === 'trainerService' && operation === 'update') {
        if (input.patch && Object.hasOwn(input.patch, 'email') && Object.keys(input.patch).every(key => ['email', 'supersedes'].includes(key))) return requestEmailChange(input, expectedGeneration)
        if (input.patch && Object.hasOwn(input.patch, 'rates')) return submitStaffUpdate(saveTrainerRates, input, expectedGeneration)
        return submitStaffUpdate(saveTrainerDetails, input, expectedGeneration)
      }
      if (service === 'trainerService' && operation === 'updateAutonomy') return submitStaffUpdate(saveTrainerApprovals, input, expectedGeneration)
      if (service === 'clientService' && operation === 'update') {
        if (input.patch && Object.keys(input.patch).length && Object.keys(input.patch).every(key => ['remarks', 'healthNotes'].includes(key))) return saveClientNotes(input, expectedGeneration)
        return saveClientDetails(input, expectedGeneration)
      }
      if (service === 'trainerService' && operation === 'saveAvailability') return trainerAvailability.save(input, expectedGeneration)
      if (service === 'requestService' && operation === 'resolve') return personalMessages.resolve(input, expectedGeneration)
      if (service === 'requestService' && operation === 'cancel') return personalMessages.cancel(input, expectedGeneration)
      if (service === 'messageService' && operation === 'dismissRenewal') return personalMessages.dismiss(input, expectedGeneration)
      if (service === 'messageService' && ['markRead', 'markUnread'].includes(operation)) return personalMessages.save(input, operation === 'markRead', expectedGeneration)
      if (service === 'contentService') return content.save(input, expectedGeneration)
      if (service === 'packageService') {
        const { retryOnly, ...original } = input
        return savePackage(original, expectedGeneration, { retryOnly })
      }
      if (service === 'ownerService' && operation === 'getProfile') return cachingEnabled(expectedGeneration) ? ownProfile(expectedGeneration, input?.fresh === true) : ownerProfile.read(expectedGeneration)
      if (service === 'ownerService' && operation === 'saveProfile') {
        if (!validStaffDetails(input.details, undefined, { existing: true }) || !Number.isSafeInteger(input.expectedVersion) || input.expectedVersion < 1) throw new ApiError('INVALID_REQUEST', 'Review the Owner profile details.', 422)
        const { retryOnly, ...original } = input
        return ownerProfile.save(original, expectedGeneration, { retryOnly })
      }
      if (service === 'staffService' && operation === 'getAll') return adminManagement.read(null, expectedGeneration)
      if (service === 'staffService' && operation === 'getById') return cachedDetail(`details/admins/${JSON.stringify(input.id)}`, expectedGeneration, () => adminManagement.read(input.id, expectedGeneration), input.fresh)
      if (service === 'staffService' && operation === 'update') {
        if (!validAdminUpdate(input.body)) throw new ApiError('INVALID_REQUEST', 'Review the Admin changes.', 422)
        return submitStaffUpdate(adminManagement.update, input, expectedGeneration)
      }
      if (service === 'staffService' && operation === 'createAdmin') {
        if (!validStaffDetails(input.body)) throw new ApiError('validation_error', 'Review the Admin details.', 422)
        return createAdmin(input, expectedGeneration)
      }
      const { user, sessionGeneration } = await readSession(expectedGeneration)
      const { data, clientNoteWrites } = directorySnapshot(await http.get('/api/directory', { expectedGeneration: sessionGeneration }), user)
      const rows = data[service === 'clientService' ? 'clients' : 'trainers']
      if (operation === 'getById') {
        const row = rows.find(row => row.id === input.id) ?? null
        if (row && service === 'clientService' && clientNoteWrites) return withClientNotes(row, await http.get(`/api/clients/${input.id}/notes`, { expectedGeneration: sessionGeneration }))
        return row
      }
      return operation === 'getActive' ? rows.filter(row => row.status === 'active') : rows
    },
    async reset() { throw new ApiError('OPERATION_UNAVAILABLE', 'Demo controls are unavailable for this account.') },
  }
}

function validateChallenge(result) {
  if (!['NEW_PASSWORD_REQUIRED', 'MFA_SETUP', 'SOFTWARE_TOKEN_MFA'].includes(result?.challenge) || !Number.isFinite(Date.parse(result.expiresAt)) || (result.challenge === 'MFA_SETUP' && !/^[A-Z2-7]+$/.test(result.secretCode ?? ''))) throw new ApiError('API_RESPONSE', 'The sign-in response could not be verified. Start again.')
  return result
}
