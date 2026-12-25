import { readDomain } from './portalResourcePolicy.js'

// An explicit denial concerns this operation. Only fresh server facts can establish
// whether a grant, assignment or individual record changed.
const clientActions = new Set(['clientService.create', 'clientService.update'])
const formActions = new Set(['clientService.saveAssessment', 'reviewAssessmentPdfs', 'importAssessmentPdfs', 'exportAssessmentPdfs'])
const packageActions = new Set(['reviewPackageAction', 'reviewClientRenewal', 'previewClientRenewalMatches',
  'previewPackageReactivation', 'previewPackageReactivationDates', 'clientService.reactivatePackage',
  'clientService.renewPackage', 'clientService.deactivatePackage', 'clientService.deletePackageSessions'])

export function deniedTrainerAction(name, error, input) {
  if (error.status !== 403 || error.code !== 'forbidden') return null
  if (name === 'previewClientMatches' || (name === 'clientService.create' && input?.draft?.includePackage)) return 'combined'
  if (formActions.has(name)) return 'forms'
  if (clientActions.has(name)) return 'client'
  if (packageActions.has(name)) return 'package'
  return null
}

const affected = new Set(['clients', 'trainers', 'packages', 'assessments', 'assessment-pdfs', 'directory'])
export const containsTrainerAccess = key => affected.has(readDomain(key))

export function withholdTrainerAccess(snapshot, action) {
  if (action === 'forms') return { ...snapshot, canExchangeHealthForms: false,
    user: { ...snapshot.user, healthFormExchange: false },
    accountReads: { ...snapshot.accountReads, trainerProfile: undefined } }
  // The server can deny matching or the combined save for either grant.
  // Preserve the mounted contact draft, but freeze it until fresh grants arrive.
  if (action === 'combined') return { ...withholdTrainerAccess(snapshot, 'package'),
    checkingClientGrants: true, canAddClient: false }
  const client = action === 'client'
  const blocked = client
    ? { clientCreation: false, clientPersonalWrites: false }
    : { packageActionWrites: false, packageReactivationWrites: false, clientRenewalWrites: false }
  return { ...snapshot, ...(client ? { canAddClient: false } : { canManagePackages: false }),
    accountReads: { ...snapshot.accountReads, trainerProfile: undefined },
    capabilities: { ...snapshot.capabilities, ...blocked } }
}

/** Only advance exact copies of the Trainer version reviewed in this login. */
export function patchTrainerPermissions(key, page, previousVersion, saved) {
  const domain = readDomain(key)
  if (!['clients', 'trainers'].includes(domain)) return page
  const trainers = page.directory?.data?.trainers
  if (!trainers?.some(row => row.id === saved.id && row.version === previousVersion)) return page
  const update = row => row.id === saved.id && row.version === previousVersion ? { ...row, ...saved } : row
  const directory = { ...page.directory, data: { ...page.directory.data, trainers: trainers.map(update) } }
  return { ...page, directory, revision: undefined, items: domain === 'trainers' ? page.items.map(update) : page.items }
}
