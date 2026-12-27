import { canSeeBooking } from '../app/sessionCover.js'
import { adminAllows, canReadForms, canExchangeForms, canViewRemuneration, canManageRemuneration, managesOperations, canEditTrainerRates, canManageTrainerGrants, canAddClient, canEditClientGeneral, canEditClientCoachingNotes, canManageClientPackage, editsClientDetails } from '../app/permissions.js'
import { messageVisibleTo } from '../app/messageInbox.js'
import { clientAssignedToTrainer, clientPackages, requireActiveClient } from '../app/clientPackages.js'
import { PortalContractError } from './portalContracts.js'

const deny = message => { throw new PortalContractError('FORBIDDEN', message) }
const operations = actor => { if (!managesOperations(actor)) deny('This action is available to the owner or Admin.') }
const assignedTrainer = (input, actor) => {
  if (!managesOperations(actor) && input.id !== actor.trainerId) deny('This trainer is unavailable for your account.')
}
const assignedClient = (input, actor, db) => {
  if (!managesOperations(actor) && !db.clients.some(item => item.id === input.id && item.trainerId === actor.trainerId)) deny('This client is unavailable for your account.')
}
const session = (input, actor, db, operation) => {
  const current = db.sessions.find(item => item.id === input.sessionId)
  if (current && operation === 'loadVideo' && canSeeBooking(actor, current, db.clients)) return
  if (!current || (!managesOperations(actor) && current.trainerId !== actor.trainerId)) deny('This session is unavailable for your account.')
}
const rates = (draft, actor) => {
  if (!canEditTrainerRates(actor) && Object.hasOwn(draft, 'rates')) deny('Trainer pay rates are restricted.')
}

const policies = {
  authenticated() {},
  operations(input, actor) { operations(actor) },
  owner(input, actor) { if (actor.role !== 'owner') deny('Only the owner can create an Admin.') },
  assignedTrainer,
  assignedClient,
  session,
  operationsSession(input, actor, db) { operations(actor); session(input, actor, db) },
  clientForm(input, actor, db) {
    if (!canExchangeForms(actor, db.trainers) || !canReadForms(actor, db.clients.find(row => row.id === input.id))) deny('Manage Health Forms is disabled for this client.')
  },
  clientPackage(input, actor, db) {
    const client = db.clients.find(row => row.id === input.id)
    const purchase = input.options && client && clientPackages(client).find(row => row.id === input.options.packageId)
    if ((!managesOperations(actor) && input.options && !purchase) || !canManageClientPackage(actor, client, db.trainers, purchase, db.sessions)) deny('Ask the owner to enable Manage Client Packages for your assigned clients.')
  },
  clientCreate(input, actor, db) { if (!canAddClient(actor, db.trainers)) deny('Client creation is not enabled for your account.') },
  trainerCreate(input, actor) { operations(actor); rates(input.draft, actor) },
  trainerPermissions(input, actor) {
    operations(actor)
    if (!canManageTrainerGrants(actor)) deny('Trainer permissions are restricted.')
  },
  trainerEdit(input, actor) {
    if (Object.hasOwn(input.patch, 'name') || Object.hasOwn(input.patch, 'publicProfile') || Object.hasOwn(input.patch, 'email')) operations(actor)
    assignedTrainer(input, actor)
    rates(input.patch, actor)
  },
  clientEdit(input, actor, db) {
    if (managesOperations(actor)) return
    const client = db.clients.find(item => item.id === input.id)
    if (!editsClientDetails(input.patch)) {
      if (client?.status === 'inactive') {
        assignedClient(input, actor, db)
        requireActiveClient(client)
      }
      if (!client || !canEditClientCoachingNotes(actor, client)) deny('This client is unavailable for your account.')
      return
    }
    if (!canEditClientGeneral(actor, client, db.trainers)) deny('The owner must allow contact edits for assigned clients.')
  },
  reportClient(input, actor, db) {
    const client = db.clients.find(item => item.id === input.id)
    if (!managesOperations(actor) && (!client || !clientAssignedToTrainer(client, actor.trainerId))) deny('This client is unavailable for your account.')
  },
  remuneration(input, actor) { if (!canViewRemuneration(actor)) deny('Remuneration access is restricted.') },
  approveRemuneration(input, actor) { if (!canManageRemuneration(actor)) deny('Remuneration access is restricted.') },
  message(input, actor, db) {
    if (!messageVisibleTo(actor, db.messages.find(item => item.id === input.id), db)) deny('This message is unavailable.')
  },
}

const writeAreas = {
  clientService: {
    create: 'clientCreation', update: 'clientDetails', saveAssessment: 'assessments',
    renewPackage: 'clientPackages', deactivatePackage: 'clientPackages', reactivatePackage: 'clientPackages',
    deletePackageSessions: 'clientPackages', saveFixedWeeklySchedule: 'sessionScheduling',
    reassignTrainer: 'trainerAssignment', recordProgressReportAction: 'progressReportSharing',
    deactivate: 'clientLifecycle', reactivate: 'clientLifecycle',
  },
  trainerService: { create: 'trainerCreation', update: 'trainerDetails', deactivate: 'trainerLifecycle', reactivate: 'trainerLifecycle' },
  sessionService: {
    updateDetails: 'sessionScheduling', postpone: 'sessionScheduling', requestTimeChange: 'sessionScheduling',
    requestTrainerChange: 'sessionScheduling', saveVideo: 'sessionContent', removeVideo: 'sessionContent',
    saveExercisePlan: 'sessionContent', copyPreviousPlan: 'sessionContent', saveOutcome: 'sessionContent',
    saveClientSummary: 'sessionContent', markWhatsAppOpened: 'sessionPdfSharing', signoff: 'sessionAcknowledgement',
    acknowledge: 'sessionAcknowledgement',
  },
  contentService: { save: 'content' }, packageService: { save: 'packageCatalogue' },
  exerciseLibraryService: { save: 'exerciseLibrary' },
}

export function authorizePortalRequest({ input, definition, service, operation }, actor, db) {
  if (actor.role === 'admin') {
    const current = db.users.find(row => row.id === actor.id && row.role === 'admin')
    // The demo uses one update operation for the API's separate rate and profile writes.
    const ratesOnly = service === 'trainerService' && operation === 'update' &&
      Object.keys(input.patch).length === 1 && Object.hasOwn(input.patch, 'rates')
    const area = ratesOnly ? undefined : writeAreas[service]?.[operation]
    if (!current || !adminAllows(current, area) || (area === 'clientCreation' && input.draft?.includePackage && !adminAllows(current, 'clientPackages'))) deny('This action is disabled in your Admin permissions.')
  }
  if (!Object.hasOwn(policies, definition.access)) deny('This action has no access policy.')
  policies[definition.access](input, actor, db, operation)
}
