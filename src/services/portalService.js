import { browserReportService } from './reportService.js'
import { AUTH_CONTRACTS, PORTAL_CONTRACTS } from './portalContracts.js'

// The lazy production adapter and session wrappers expose the same asynchronous operations.
export const portalMethods = Object.freeze([
  'previewClientMatches', 'previewTrainerReactivation', 'setReadActivity', 'retainReads',
  'observeRead', 'readMessageAlerts', 'openMessageSocket', 'updateDevice', 'readInboxPage', 'readAdminPage', 'readContentPage',
  'readCataloguePage', 'readPayPage', 'readPayDetail', 'readSessionPage',
  'readDirectoryPage', 'readPortalView', 'authenticatorStatus', 'resetAuthenticator',
  'verifyDailyMfa', 'endLocalSession', 'reviewSessionMedia', 'reconcileSessionMedia',
  'resumeSessionMedia', 'reviewSessionAcknowledgement', 'reviewSessionSummary', 'reviewSessionOutcome',
  'readClientProgress', 'readClientNotes', 'recoverProfileSaves', 'resumeProfileSave',
  'reviewSessionPlan', 'reviewSessionChange', 'reviewSessionBooking', 'readSessionClient',
  'readSessionDetails', 'reviewClientWeeklySchedule', 'previewClientWeeklySchedule', 'reviewTrainerDeactivation',
  'previewTrainerDeactivation', 'previewClientAssignment', 'reviewPackageAction', 'reconcilePackageAction',
  'previewPackageReactivation', 'previewPackageReactivationDates', 'reviewClientRenewal', 'previewClientRenewalMatches',
  'previewClientReactivation', 'previewClientReactivationDates', 'previewClientDeactivation', 'readClientAssessments',
  'readAssessmentHistory', 'readOriginalAssessmentPdfs', 'readOriginalAssessmentPdf', 'exportAssessmentPdfs',
  'reviewAssessmentPdfs', 'importAssessmentPdfs', 'recoverAssessmentPdfImport', 'readContent',
  'prepareReportSharing', 'retryReportSharing', 'reviewReportEmail', 'sendReportEmail',
  'recoverReportEmail', 'retryReportEmail', 'readAdminRequests', 'readAdminAttachment',
  'decideAdminRequest', 'recoverAdminDecision',
])

// Network operations resolve asynchronously. Adapters validate requests before
// dispatch, supply their own authenticated identity, and preserve domain/API errors.
export function createPortalServices(adapter, reportService = browserReportService, sessionGeneration) {
  // A local concurrency guard, never a server identity or authorization input.
  const context = sessionGeneration === undefined ? [] : [{ expectedGeneration: sessionGeneration }]
  const services = { forSession: generation => createPortalServices(adapter, reportService, generation), reportService, load: async (...args) => adapter.load(...args), reset: async () => adapter.reset() }
  // A local cache snapshot must be available during render, without starting IO.
  for (const method of ['peekRead', 'peekRecovery']) if (adapter[method]) services[method] = input => adapter[method](input, ...context)
  for (const method of portalMethods) if (adapter[method]) services[method] = async input => adapter[method](input, ...context)
  for (const [service, operations] of Object.entries(PORTAL_CONTRACTS)) {
    services[service] = Object.fromEntries(Object.keys(operations).map(operation =>
      [operation, async (input = {}) => adapter.invoke({ service, operation, input }, ...context)]))
  }
  services.auth = Object.fromEntries(Object.keys(AUTH_CONTRACTS).map(operation =>
    [operation, async (input = {}) => adapter.session({ operation, input }, ...context)]))
  return services
}
