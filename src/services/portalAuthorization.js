import { canViewRemuneration, canManageRemuneration, managesOperations, canEditTrainerRates, canManageTrainerGrants, canAddClient, canEditClientGeneral, canManageClientPackage, editsClientDetails } from '../app/permissions.js'
import { messageVisibleTo } from '../app/messageInbox.js'
import { clientAssignedToTrainer, clientPackages } from '../app/clientPackages.js'
import { PortalContractError } from './portalContracts.js'

const deny = message => { throw new PortalContractError('FORBIDDEN', message) }
const operations = actor => { if (!managesOperations(actor)) deny('This action is available to the owner or Admin.') }
const assignedTrainer = (input, actor) => {
  if (!managesOperations(actor) && input.id !== actor.trainerId) deny('This trainer is unavailable for your account.')
}
const assignedClient = (input, actor, db) => {
  if (!managesOperations(actor) && !db.clients.some(item => item.id === input.id && item.trainerId === actor.trainerId)) deny('This client is unavailable for your account.')
}
const session = (input, actor, db) => {
  const current = db.sessions.find(item => item.id === input.sessionId)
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
    if (!canEditClientGeneral(actor, db.clients.find(row => row.id === input.id), db.trainers)) deny('Ask the owner to enable Add and Edit Clients for your assigned clients.')
  },
  clientPackage(input, actor, db) {
    const client = db.clients.find(row => row.id === input.id)
    const purchase = input.options && client && clientPackages(client).find(row => row.id === input.options.packageId)
    if ((!managesOperations(actor) && input.options && !purchase) || !canManageClientPackage(actor, client, db.trainers, purchase)) deny('Ask the owner to enable Manage Client Packages for your assigned clients.')
  },
  clientCreate(input, actor, db) { if (!canAddClient(actor, db.trainers)) deny('Client creation is not enabled for your account.') },
  trainerCreate(input, actor) { operations(actor); rates(input.draft, actor) },
  trainerPermissions(input, actor) {
    operations(actor)
    if (!canManageTrainerGrants(actor)) deny('Trainer permissions are restricted.')
  },
  trainerEdit(input, actor) {
    if (Object.hasOwn(input.patch, 'name')) operations(actor)
    assignedTrainer(input, actor)
    rates(input.patch, actor)
  },
  clientEdit(input, actor, db) {
    if (managesOperations(actor)) return
    if (!editsClientDetails(input.patch)) return assignedClient(input, actor, db)
    const client = db.clients.find(item => item.id === input.id)
    if (!canEditClientGeneral(actor, client, db.trainers)) deny('The owner must allow contact edits for assigned clients.')
  },
  reportClient(input, actor, db) {
    const client = db.clients.find(item => item.id === input.id)
    if (!managesOperations(actor) && (!client || !clientAssignedToTrainer(client, actor.trainerId, db.sessions))) deny('This client is unavailable for your account.')
  },
  remuneration(input, actor) { if (!canViewRemuneration(actor)) deny('Remuneration access is restricted.') },
  approveRemuneration(input, actor) { if (!canManageRemuneration(actor)) deny('Remuneration access is restricted.') },
  message(input, actor, db) {
    if (!messageVisibleTo(actor, db.messages.find(item => item.id === input.id))) deny('This message is unavailable.')
  },
}

export function authorizePortalRequest({ input, definition }, actor, db) {
  if (!Object.hasOwn(policies, definition.access)) deny('This action has no access policy.')
  policies[definition.access](input, actor, db)
}
