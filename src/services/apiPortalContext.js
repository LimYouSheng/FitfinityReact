import { canViewRemuneration, canEditTrainerRates } from '../app/permissions.js'
import { ApiError } from './apiClient.js'
import { validSessionDate } from '../app/sessionRules.js'

/** Bootstrap carries current authority and clocks, never an implicit entity directory. */
export function portalContext(value, user) {
  if (!value || value.schemaVersion !== 1 || value.identity?.user?.id !== user.id || value.identity?.user?.role !== user.role || value.timeZone !== 'Asia/Singapore' || !Number.isFinite(Date.parse(value.serverAt)) || !validSessionDate(value.businessDate) || typeof value.canAddClient !== 'boolean' || ['clients', 'trainers', 'packages', 'purchases', 'sessions'].some(key => Object.hasOwn(value, key))) {
    throw new ApiError('API_RESPONSE', 'The account permissions could not be verified.')
  }
  if (user.role === 'admin' && value.remunerationWorkflows !== canViewRemuneration(user)) throw new ApiError('API_RESPONSE', 'The account permissions could not be verified.')
  const contact = value.adminContact
  if (contact != null && (user.role !== 'admin' || contact.id !== user.id || !validSessionDate(contact.birthday) ||
    ['phone_country_code', 'phone_number', 'gender'].some(key => typeof contact[key] !== 'string'))) {
    throw new ApiError('API_RESPONSE', 'The Admin contact details could not be verified.')
  }
  const adminContact = contact && {
    phone: { countryCode: contact.phone_country_code, number: contact.phone_number },
    birthday: contact.birthday, gender: contact.gender,
  }
  return { ...directoryCapabilities(value, user), ...(adminContact && { adminContact }), blockedActions: value.blockedActions ?? [], canManageSchedules: value.canManageSchedules, canAddClient: value.canAddClient, canManagePackages: typeof value.canManagePackages === 'boolean' ? value.canManagePackages : undefined, serverAt: value.serverAt, businessDate: value.businessDate }
}

const fail = () => { throw new ApiError('API_RESPONSE', 'The staff directory could not be verified. Please reload.') }

/** Shared policy validation for bootstrap and legacy directory during consumer migration. */
export function directoryCapabilities(value, user) {
  try {
    if (value.currentPayCycle != null && !/^\d{4}-(0[1-9]|1[0-2])$/.test(value.currentPayCycle)) fail()
    let packagePolicy
    if (value.packagePolicy !== undefined) {
      const p = value.packagePolicy
      if (p?.minimum !== 1 || p.maximum !== 365 || p.sessions !== 12 || p.days !== 90) fail()
      packagePolicy = { packageSessionCount: { minimum: p.minimum, maximum: p.maximum }, packageValidityRule: { sessions: p.sessions, days: p.days } }
    }
    let clientOnboardingPolicy
    if (value.clientOnboardingPolicy !== undefined) {
      const p = value.clientOnboardingPolicy
      if (p?.defaultCountryCode !== '+65' || p.defaultRelationship !== 'Spouse' || JSON.stringify(p.weeklyFrequencies) !== '[1,2,3,4,5,6,7]' || p.freeGymMinimumFrequency !== 2 || p.availability?.from !== '18:00' || p.availability?.to !== '19:00') fail()
      clientOnboardingPolicy = structuredClone(p)
    }
    if (value.exerciseLibraryWorkflows !== undefined && typeof value.exerciseLibraryWorkflows !== 'boolean') fail()
    if (value.remunerationWorkflows !== undefined && typeof value.remunerationWorkflows !== 'boolean') fail()
    if (value.sessionPlanWrites !== undefined && (typeof value.sessionPlanWrites !== 'boolean' || (value.sessionPlanWrites && value.sessionReads !== true))) fail()
    if (value.sessionChangeWrites !== undefined && typeof value.sessionChangeWrites !== 'boolean') fail()
    if (value.sessionChangeWrites && (value.sessionReads !== true || value.personalMessages !== true)) fail()
    if (value.sessionPostponementWrites !== undefined && typeof value.sessionPostponementWrites !== 'boolean') fail()
    if (value.sessionPostponementWrites && (value.sessionReads !== true || value.personalMessages !== true)) fail()
    if (value.sessionBookingWrites !== undefined && typeof value.sessionBookingWrites !== 'boolean') fail()
    if (value.sessionBookingWrites && (value.sessionReads !== true || value.personalMessages !== true)) fail()
    if (value.sessionReads !== undefined && typeof value.sessionReads !== 'boolean') fail()
    if (value.sessionReads && value.personalMessages !== true) fail()
    if (value.clientWeeklyScheduleWrites !== undefined && typeof value.clientWeeklyScheduleWrites !== 'boolean') fail()
    if (value.clientWeeklyScheduleWrites && value.personalMessages !== true) fail()
    if (value.trainerDeactivationWrites !== undefined && typeof value.trainerDeactivationWrites !== 'boolean') fail()
    if (value.trainerDeactivationWrites && value.personalMessages !== true) fail()
    if (value.clientAssignmentWrites !== undefined && typeof value.clientAssignmentWrites !== 'boolean') fail()
    if (value.clientAssignmentWrites && value.personalMessages !== true) fail()
    if (value.sessionMediaWorkflows !== undefined && typeof value.sessionMediaWorkflows !== 'boolean') fail()
    if (value.sessionUndoWrites !== undefined && typeof value.sessionUndoWrites !== 'boolean') fail()
    if (value.packageActionWrites !== undefined && typeof value.packageActionWrites !== 'boolean') fail()
    if (value.packageReactivationWrites !== undefined && typeof value.packageReactivationWrites !== 'boolean') fail()
    if (value.packageReactivationWrites && value.personalMessages !== true) fail()
    if (value.clientRenewalWrites !== undefined && typeof value.clientRenewalWrites !== 'boolean') fail()
    if (value.clientRenewalWrites && (!clientOnboardingPolicy || value.personalMessages !== true)) fail()
    if (value.clientReactivationWrites !== undefined && typeof value.clientReactivationWrites !== 'boolean') fail()
    if (value.clientDeactivationWrites !== undefined && typeof value.clientDeactivationWrites !== 'boolean') fail()
    if (value.trainerAvailabilityWrites !== undefined && typeof value.trainerAvailabilityWrites !== 'boolean') fail()
    if (value.trainerAvailabilityWrites && (!clientOnboardingPolicy || value.personalMessages !== true)) fail()
    if (value.requestResolutionWrites !== undefined && typeof value.requestResolutionWrites !== 'boolean') fail()
    if (value.requestCancellationWrites !== undefined && typeof value.requestCancellationWrites !== 'boolean') fail()
    if (value.renewalDismissalWrites !== undefined && typeof value.renewalDismissalWrites !== 'boolean') fail()
    if (value.personalMessages !== undefined && typeof value.personalMessages !== 'boolean') fail()
    if (value.contentWorkflows !== undefined && typeof value.contentWorkflows !== 'boolean') fail()
    if (value.clientAssessmentWorkflows !== undefined && typeof value.clientAssessmentWorkflows !== 'boolean') fail()
    if (value.clientCreation !== undefined && typeof value.clientCreation !== 'boolean') fail()
    if (value.clientCreation && !clientOnboardingPolicy) fail()
    let trainerProfilePolicy
    if (value.trainerProfilePolicy !== undefined) {
      const p = value.trainerProfilePolicy
      if (p?.defaultCountryCode !== '+65' || !Array.isArray(p.trainerTypes) || p.trainerTypes.length !== 2 || p.trainerTypes[0] !== 'Strength & Conditioning' || p.trainerTypes[1] !== 'Personal Trainer') fail()
      trainerProfilePolicy = { defaultCountryCode: p.defaultCountryCode, trainerTypes: [...p.trainerTypes] }
    }
    let trainerOnboardingPolicy
    if (value.trainerOnboardingPolicy !== undefined) {
      const p = value.trainerOnboardingPolicy
      if (p?.availability?.from !== '18:00' || p.availability.to !== '19:00' || ['availability', 'sessionTime', 'trainerReassignment', 'fixedWeeklySchedule'].some(key => p.approvalDefaults?.[key] !== !(user.role === 'owner' && p.approvalDefaults?.managePackages === true && p.approvalDefaults.addClient === true))) fail()
      if (canEditTrainerRates(user) ? p.trainerRates?.peak !== 80 || p.trainerRates?.offPeak !== 55 : Object.hasOwn(p, 'trainerRates')) fail()
      trainerOnboardingPolicy = structuredClone(p)
    }
    if (value.trainerCreation !== undefined && typeof value.trainerCreation !== 'boolean') fail()
    if (value.trainerCreation && (!trainerOnboardingPolicy || !trainerProfilePolicy || value.personalMessages !== true)) fail()
    if (value.trainerReactivationWrites !== undefined && typeof value.trainerReactivationWrites !== 'boolean') fail()
    if (value.trainerPersonalWrites !== undefined && typeof value.trainerPersonalWrites !== 'boolean') fail()
    if (value.trainerPersonalWrites && !trainerProfilePolicy) fail()
    if (value.trainerEmailVerification !== undefined && typeof value.trainerEmailVerification !== 'boolean') fail()
    if (value.trainerEmailApproval !== undefined && typeof value.trainerEmailApproval !== 'boolean') fail()
    if (value.trainerEmailCorrections !== undefined && typeof value.trainerEmailCorrections !== 'boolean') fail()
    if (value.trainerEmailWrites !== undefined && typeof value.trainerEmailWrites !== 'boolean') fail()
    if (value.trainerRateWrites !== undefined && typeof value.trainerRateWrites !== 'boolean') fail()
    if (value.trainerApprovalWrites !== undefined && typeof value.trainerApprovalWrites !== 'boolean') fail()
    if (value.clientNoteWrites !== undefined && typeof value.clientNoteWrites !== 'boolean') fail()
    if (value.clientPersonalWrites !== undefined && typeof value.clientPersonalWrites !== 'boolean') fail()
    // Missing authority disables file actions but cannot retire an interrupted import.
    const canExchangeHealthForms = typeof value.canExchangeHealthForms === 'boolean' ? value.canExchangeHealthForms : undefined
    return { canExchangeHealthForms, trainerEmailVerification: value.trainerEmailVerification === true, trainerEmailApproval: value.trainerEmailApproval === true, currentPayCycle: value.currentPayCycle ?? null, readCaching: value.readCaching === true, sessionUndoWrites: value.sessionUndoWrites === true, sessionMediaWorkflows: value.sessionMediaWorkflows === true, packageActionWrites: value.packageActionWrites === true, exerciseLibraryWorkflows: value.exerciseLibraryWorkflows === true, sessionPlanWrites: value.sessionPlanWrites === true, sessionOutcomeWrites: value.sessionOutcomeWrites === true, remunerationWorkflows: value.remunerationWorkflows === true, progressReportWrites: value.progressReportWrites === true, sessionAcknowledgementWrites: value.sessionAcknowledgementWrites === true, sessionSummaryWrites: value.sessionSummaryWrites === true, sessionChangeWrites: value.sessionChangeWrites === true, requestResolutionWrites: value.requestResolutionWrites === true, sessionPostponementWrites: value.sessionPostponementWrites === true, sessionBookingWrites: value.sessionBookingWrites === true, sessionReads: value.sessionReads === true, clientWeeklyScheduleWrites: value.clientWeeklyScheduleWrites === true, trainerDeactivationWrites: value.trainerDeactivationWrites === true, clientAssignmentWrites: value.clientAssignmentWrites === true, trainerCreation: value.trainerCreation === true, trainerOnboardingPolicy, packageReactivationWrites: value.packageReactivationWrites === true, clientRenewalWrites: value.clientRenewalWrites === true, trainerAvailabilityWrites: value.trainerAvailabilityWrites === true, requestCancellationWrites: value.requestCancellationWrites === true, clientReactivationWrites: value.clientReactivationWrites === true, clientDeactivationWrites: value.clientDeactivationWrites === true, renewalDismissalWrites: value.renewalDismissalWrites === true, personalMessages: value.personalMessages === true, contentWorkflows: value.contentWorkflows === true, clientAssessmentWorkflows: value.clientAssessmentWorkflows === true, trainerReactivationWrites: value.trainerReactivationWrites === true, clientOnboardingPolicy, clientCreation: value.clientCreation === true, trainerProfilePolicy, trainerPersonalWrites: value.trainerPersonalWrites === true, trainerEmailWrites: value.trainerEmailWrites === true, trainerEmailCorrections: value.trainerEmailCorrections === true, trainerRateWrites: value.trainerRateWrites === true, clientNoteWrites: value.clientNoteWrites === true, clientPersonalWrites: value.clientPersonalWrites === true, trainerApprovalWrites: value.trainerApprovalWrites === true, packagePolicy }
  } catch (error) { if (error instanceof ApiError) throw error; fail() }
}
