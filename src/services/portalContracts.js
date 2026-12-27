/** Define named operation inputs; adapters supply authenticated actor identity. */
const contract = (fields, access, result, api = false) => Object.freeze({ fields: Object.freeze(fields), access, result, api })

export const PORTAL_CONTRACTS = Object.freeze({
  ownerService: Object.freeze({
    getProfile: contract({ 'fresh?': 'boolean' }, 'owner', 'OwnerProfile', true),
    saveProfile: contract({ id: 'string', expectedVersion: 'number', details: 'object', 'retryOnly?': 'boolean' }, 'owner', 'OwnerProfile', true),
  }),
  staffService: Object.freeze({
    getAll: contract({}, 'owner', 'Admin[]', true),
    getById: contract({ 'id': 'string', 'fresh?': 'boolean' }, 'owner', 'Admin', true),
    update: contract({ 'id': 'string', 'body': 'object', 'retryOnly?': 'boolean' }, 'owner', 'Admin', true),
    createAdmin: contract({ 'body': 'object', 'requestKey': 'string' }, 'owner', 'AdminInvitation', true),
  }),
  contentService: Object.freeze({
    save: contract({ 'id?': 'string', 'expectedVersion?': 'number', 'retryOnly?': 'boolean', 'draft': 'object' }, 'operations', 'ContentEntry', true),
  }),
  clientService: Object.freeze({
    getAll: contract({}, 'authenticated', 'Client[]', true),
    getById: contract({ 'id': 'string' }, 'authenticated', 'Client | null', true),
    create: contract({ 'draft': 'object' }, 'clientCreate', 'Client', true),
    renewPackage: contract({ 'id': 'string', 'draft': 'object', 'retryOnly?': 'boolean' }, 'clientPackage', 'Client | ClientRenewalState', true),
    deactivatePackage: contract({ 'id': 'string', 'options': 'object' }, 'clientPackage', 'Client | PackageActionState', true),
    reactivatePackage: contract({ 'id': 'string', 'options': 'object' }, 'clientPackage', 'Client | PackageReactivationState', true),
    deletePackageSessions: contract({ 'id': 'string', 'options': 'object' }, 'clientPackage', 'Client | PackageActionState', true),
    update: contract({ 'id': 'string', 'patch': 'object', 'reviewed?': 'object' }, 'clientEdit', 'ClientEditState', true),
    saveAssessment: contract({ 'id': 'string', 'assessment': 'object', 'retryOnly?': 'boolean' }, 'clientForm', 'AssessmentRecord', true),
    saveFixedWeeklySchedule: contract({ 'id': 'string', 'slots': 'array', 'reviewed?': 'object', 'retryOnly?': 'boolean' }, 'assignedClient', 'ScheduleResult<Client> | ClientWeeklyState', true),
    reassignTrainer: contract({ 'id': 'string', 'draft': 'object' }, 'operations', 'Client | AssignmentState', true),
    recordProgressReportAction: contract({ 'id': 'string', 'action': 'object', 'retryOnly?': 'boolean' }, 'reportClient', 'ProgressReportEvent', true),
    progressReportHistory: contract({ 'id': 'string', 'packageId?': 'string' }, 'operations', 'ProgressReportEvent[]', true),
    deactivate: contract({ 'id': 'string', 'reviewed?': 'object', 'retryOnly?': 'boolean' }, 'operations', 'Client | ClientDeactivationState', true),
    reactivate: contract({ 'id': 'string', 'dates?': 'object', 'expected?': 'object', 'reviewed?': 'object', 'retryOnly?': 'boolean' }, 'operations', 'Client | ClientReactivationState', true),
  }),
  trainerService: Object.freeze({
    create: contract({ 'draft': 'object' }, 'trainerCreate', 'Trainer | TrainerCreated', true),
    saveAvailability: contract({ 'id': 'string', 'blocks': 'array', 'expectedVersion?': 'number', 'retryOnly?': 'boolean' }, 'assignedTrainer', 'ScheduleResult<Trainer> | AvailabilityState', true),
    getAll: contract({}, 'authenticated', 'Trainer[]', true),
    getActive: contract({}, 'authenticated', 'Trainer[]', true),
    getById: contract({ 'id': 'string' }, 'authenticated', 'Trainer | null', true),
    isSelectableForAvailability: contract({ 'trainer': 'object' }, 'authenticated', 'boolean', true),
    update: contract({ 'id': 'string', 'patch': 'object', 'expectedVersion?': 'number', 'retryOnly?': 'boolean' }, 'trainerEdit', 'TrainerEditState', true),
    updateAutonomy: contract({ 'id': 'string', 'approvalNeeded': 'object', 'expectedVersion?': 'number', 'retryOnly?': 'boolean' }, 'trainerPermissions', 'TrainerApprovalState', true),
    deactivate: contract({ 'id': 'string', 'replacements?': 'object', 'reviewed?': 'object', 'retryOnly?': 'boolean' }, 'operations', 'Trainer | TrainerDeactivationState', true),
    reactivate: contract({ 'id': 'string', 'reviewed?': 'object', 'retryOnly?': 'boolean' }, 'operations', 'TrainerReactivationState', true),
  }),
  sessionService: Object.freeze({
    previewPostponement: contract({ 'sessionId': 'string', 'expectedVersion?': 'number' }, 'session', 'PostponementPreview', true),
    postpone: contract({ 'sessionId': 'string', 'expected': 'string', 'requestKey': 'string', 'reviewed?': 'object' }, 'session', 'ScheduleResult<Session> | PostponementState', true),
    loadVideo: contract({ 'sessionId': 'string', 'exerciseId': 'string', 'forExport?': 'boolean', 'expectedVersion?': 'number' }, 'session', 'Blob | { blob, expiresAt } | null', true),
    saveVideo: contract({ 'sessionId': 'string', 'exerciseId': 'string', 'file': 'blob', 'metadata': 'object', 'reviewed?': 'object' }, 'session', 'MediaReference | SessionMediaSaved', true),
    removeVideo: contract({ 'sessionId': 'string', 'exerciseId': 'string', 'reviewed?': 'object' }, 'session', 'void | SessionMediaSaved', true),
    updateDetails: contract({ 'sessionId': 'string', 'patch': 'object', 'reviewed?': 'object', 'retryOnly?': 'boolean' }, 'operationsSession', 'Session | SessionBookingState', true),
    requestTimeChange: contract({ 'sessionId': 'string', 'patch': 'object', 'reviewed?': 'object' }, 'session', 'ScheduleResult<Session> | SessionChangeState', true),
    requestTrainerChange: contract({ 'sessionId': 'string', 'replacementTrainerId': 'string', 'reviewed?': 'object' }, 'session', 'ScheduleResult<Session> | SessionChangeState', true),
    saveExercisePlan: contract({ 'sessionId': 'string', 'items': 'array', 'reviewed?': 'object', 'retryOnly?': 'boolean' }, 'session', 'Session | PlanSaved', true),
    previousPlanFor: contract({ 'sessionId': 'string' }, 'session', 'ExercisePlanItem[] | PreviousPlan', true),
    copyPreviousPlan: contract({ 'sessionId': 'string', 'reviewed?': 'object', 'copySource?': 'object', 'retryOnly?': 'boolean' }, 'session', 'Session | PlanCopied', true),
    saveOutcome: contract({ 'sessionId': 'string', 'outcome': 'object', 'reviewed?': 'object', 'retryOnly?': 'boolean' }, 'session', 'Session | OutcomeSaved', true),
    saveClientSummary: contract({ 'sessionId': 'string', 'summary': 'string', 'reviewed?': 'object', 'retryOnly?': 'boolean' }, 'session', 'Session | SummarySaved', true),
    markWhatsAppOpened: contract({ 'sessionId': 'string' }, 'session', 'Session | SessionHandoffState', true),
    signoff: contract({ 'sessionId': 'string', 'signoff': 'object', 'reviewed?': 'object' }, 'session', 'SessionSignoff', true),
    acknowledge: contract({ 'sessionId': 'string', 'acknowledgement': 'object', 'reviewed?': 'object' }, 'session', 'AcknowledgementResult | AcknowledgementSaved', true),
  }),
  packageService: Object.freeze({
    save: contract({ 'id?': 'string', 'expectedVersion?': 'number', 'retryOnly?': 'boolean', 'statusOnly?': 'boolean', 'draft': 'object' }, 'operations', 'PackageDefinition', true),
  }),
  exerciseLibraryService: Object.freeze({
    loadMedia: contract({ 'id': 'string' }, 'authenticated', 'Blob | null', true),
    getAll: contract({}, 'authenticated', 'LibraryExercise[]', true),
    save: contract({ 'id?': 'string', 'expectedVersion?': 'number', 'retryOnly?': 'boolean', 'statusOnly?': 'boolean', 'draft': 'object', 'mediaFile?': 'blob', 'removeMedia?': 'boolean' }, 'operations', 'LibraryExercise', true),
  }),
  messageService: Object.freeze({
    dismissRenewal: contract({ 'id': 'string', 'expectedClientVersion?': 'number', 'retryOnly?': 'boolean' }, 'message', 'PersonalMessage | RenewalState', true),
    undo: contract({ 'id': 'string', 'receiptOnly?': 'boolean', 'retryOnly?': 'boolean' }, 'message', 'SessionUndoResult', true),
    markRead: contract({ 'id': 'string', 'expectedVersion?': 'number' }, 'message', 'PersonalMessage | MessageReadState', true),
    markUnread: contract({ 'id': 'string', 'expectedVersion?': 'number' }, 'message', 'PersonalMessage | MessageReadState', true),
  }),
  requestService: Object.freeze({
    resolve: contract({ 'id': 'string', 'decision': 'string', 'expectedVersion?': 'number', 'messageId?': 'string', 'retryOnly?': 'boolean' }, 'operations', 'Message | RequestResolutionState', true),
    cancel: contract({ 'id': 'string', 'expectedVersion?': 'number', 'messageId?': 'string', 'retryOnly?': 'boolean' }, 'authenticated', 'Message | CancellationState', true),
  }),
  remunerationService: Object.freeze({
    list: contract({}, 'remuneration', 'RemunerationCycle[]', true),
    detail: contract({ 'cycle': 'string', 'trainerId': 'string', 'fresh?': 'boolean' }, 'remuneration', 'RemunerationRecord', true),
    approveAll: contract({ cycle: 'string', reviews: 'object', 'retryOnly?': 'boolean' }, 'approveRemuneration', 'RemunerationApproval[]', true),
    approve: contract({ 'cycle': 'string', 'trainerId': 'string', 'revision': 'string', 'retryOnly?': 'boolean' }, 'approveRemuneration', 'RemunerationApproval', true),
  }),
})

export const AUTH_CONTRACTS = Object.freeze({
  requestAdminEmailChange: Object.freeze({ fields: Object.freeze({ email: 'string', expectedVersion: 'number', 'supersedes?': 'string', 'retryOnly?': 'boolean' }), result: 'EmailChange', adapter: 'api' }),
  requestManagedAdminEmailChange: Object.freeze({ fields: Object.freeze({ id: 'string', email: 'string', expectedVersion: 'number', 'supersedes?': 'string', 'retryOnly?': 'boolean' }), result: 'EmailChange', adapter: 'api' }),
  pendingManagedAdminEmailChange: Object.freeze({ fields: Object.freeze({ id: 'string', 'fresh?': 'boolean' }), result: 'EmailChange | null', adapter: 'api' }),
  requestOwnerEmailChange: Object.freeze({ fields: Object.freeze({ email: 'string', expectedVersion: 'number', 'supersedes?': 'string', 'retryOnly?': 'boolean' }), result: 'EmailChange', adapter: 'api' }),
  pendingEmailChange: Object.freeze({ fields: Object.freeze({ 'fresh?': 'boolean' }), result: 'EmailChange | null', adapter: 'api' }),
  pendingTrainerEmailChange: Object.freeze({ fields: Object.freeze({ id: 'string', 'fresh?': 'boolean' }), result: 'EmailChange | null', adapter: 'api' }),
  sendEmailCode: Object.freeze({ fields: Object.freeze({ id: 'string' }), result: 'EmailChange', adapter: 'api' }),
  verifyEmailChange: Object.freeze({ fields: Object.freeze({ id: 'string', code: 'string' }), result: 'EmailChange', adapter: 'api' }),
  cancelEmailChange: Object.freeze({ fields: Object.freeze({ id: 'string' }), result: 'EmailChange', adapter: 'api' }),
  reconcileEmailChange: Object.freeze({ fields: Object.freeze({ id: 'string' }), result: 'EmailChange', adapter: 'api' }),
  signIn: Object.freeze({ fields: Object.freeze({ 'identifier': 'string', 'password': 'string' }), result: 'User | AuthChallenge', adapter: 'both' }),
  challenge: Object.freeze({ fields: Object.freeze({ 'code?': 'string', 'newPassword?': 'string' }), result: 'AuthChallenge | AuthSession', adapter: 'api' }),
  forgotPassword: Object.freeze({ fields: Object.freeze({ 'identifier': 'string' }), result: 'PasswordRecovery', adapter: 'api' }),
  resetPassword: Object.freeze({ fields: Object.freeze({ 'code': 'string', 'newPassword': 'string', 'confirmation?': 'string' }), result: 'PasswordReset', adapter: 'api' }),
  signOut: Object.freeze({ fields: Object.freeze({}), result: 'void | SignedOut', adapter: 'both' }),
  switchDemoIdentity: Object.freeze({ fields: Object.freeze({ 'userId': 'string' }), result: 'User', adapter: 'mock' }),
  changePassword: Object.freeze({ fields: Object.freeze({ 'currentPassword': 'string', 'newPassword': 'string', 'confirmation?': 'string' }), result: 'PasswordChange', adapter: 'both' }),
})

export class PortalContractError extends Error {
  constructor(code, message) { super(message); this.name = 'PortalContractError'; this.code = code }
}

const record = value => value !== null && typeof value === 'object' && !Array.isArray(value) && [Object.prototype, null].includes(Object.getPrototypeOf(value))
const invalid = message => { throw new PortalContractError('INVALID_REQUEST', message) }
const unavailable = () => { throw new PortalContractError('OPERATION_UNAVAILABLE', 'This action is not enabled in this environment yet.') }

function envelope(request, keys) {
  if (!record(request) || Object.keys(request).some(key => !keys.includes(key))) invalid('Use a named service request without actor or context fields.')
}

function validateInput(input, fields) {
  if (!record(input)) invalid('Service input must be a named object.')
  const allowed = new Set(Object.keys(fields).map(key => key.replace(/\?$/, '')))
  if (Object.keys(input).some(key => !allowed.has(key))) invalid('Service input contains an unsupported field. Identity comes from the authenticated session.')
  for (const [field, type] of Object.entries(fields)) {
    const optional = field.endsWith('?'), key = optional ? field.slice(0, -1) : field
    const value = Object.hasOwn(input, key) ? input[key] : undefined
    if (optional && value == null) continue
    const valid = type === 'array' ? Array.isArray(value) : type === 'object' ? record(value)
      : type === 'blob' ? value instanceof Blob : typeof value === type && (type !== 'number' || Number.isFinite(value))
    if (!valid) invalid(`Service input ${key} must be ${type}.`)
  }
  return input
}

export function portalRequest(request, adapter) {
  envelope(request, ['service', 'operation', 'input'])
  const { service, operation } = request
  if (typeof service !== 'string' || typeof operation !== 'string' || !Object.hasOwn(PORTAL_CONTRACTS, service) || !Object.hasOwn(PORTAL_CONTRACTS[service], operation)) unavailable()
  const definition = PORTAL_CONTRACTS[service][operation]
  if (adapter !== 'api' && service === 'messageService' && operation === 'undo' && (request.input?.receiptOnly || request.input?.retryOnly)) unavailable()
  if (adapter === 'api' && !definition.api) unavailable()
  return { service, operation, input: validateInput(request.input, definition.fields), definition }
}

export function authRequest(request, adapter) {
  envelope(request, ['operation', 'input'])
  const { operation } = request
  if (typeof operation !== 'string' || !Object.hasOwn(AUTH_CONTRACTS, operation)) unavailable()
  const definition = AUTH_CONTRACTS[operation]
  if (definition.adapter !== 'both' && definition.adapter !== adapter) unavailable()
  const input = validateInput(request.input, definition.fields)
  if (operation === 'challenge' && [input.code, input.newPassword].filter(value => value !== undefined).length !== 1) invalid('Provide one challenge answer.')
  return { operation, input }
}
