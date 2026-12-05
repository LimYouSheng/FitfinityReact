import { createPortalServices } from './portalService.js'
import { createApiPortalAdapter } from './apiPortalAdapter.js'

export function createConfiguredPortalServices({ mode = 'demo', baseUrl = '', ...options } = {}) {
  let adapter
  const resolve = async () => {
    if (!adapter) {
      if (mode === 'api') adapter = createApiPortalAdapter({ baseUrl, ...options })
      else if (mode === 'demo') adapter = (await import('./mockPortalAdapter.js')).mockPortalAdapter
      else throw new Error('Unknown staff portal mode. Check the deployment configuration.')
    }
    return adapter
  }
  const forwarding = Object.fromEntries(['load', 'session', 'invoke', 'reset', ...(mode === 'api' ? ['retainReads', 'observeRead', 'readInboxPage', 'readAdminPage', 'readContentPage', 'readCataloguePage', 'readPayPage', 'readPayDetail', 'readSessionPage', 'readDirectoryPage', 'readPortalView', 'setReadActivity', 'beginDailyMfa', 'confirmDailyMfa', 'verifyDailyMfa', 'endLocalSession', 'reviewSessionMedia', 'reconcileSessionMedia', 'resumeSessionMedia', 'reviewSessionAcknowledgement', 'reviewSessionSummary', 'reviewSessionOutcome', 'readClientProgress', 'readClientNotes', 'recoverProfileSaves', 'resumeProfileSave', 'reviewSessionPlan', 'reviewSessionChange', 'reviewSessionBooking', 'readSessionClient', 'readSessionDetails', 'reviewClientWeeklySchedule', 'previewClientWeeklySchedule', 'reviewTrainerDeactivation', 'previewTrainerDeactivation', 'previewClientAssignment', 'reviewPackageAction', 'reconcilePackageAction', 'previewPackageReactivation', 'previewPackageReactivationDates', 'reviewClientRenewal', 'previewClientRenewalMatches', 'previewClientReactivation', 'previewClientReactivationDates', 'previewClientDeactivation', 'previewClientMatches', 'previewTrainerReactivation', 'readClientAssessments', 'readAssessmentHistory', 'readContent', 'prepareReportSharing', 'retryReportSharing', 'reviewReportEmail', 'sendReportEmail', 'recoverReportEmail', 'retryReportEmail', 'readAdminRequests', 'readAdminAttachment', 'decideAdminRequest', 'recoverAdminDecision'] : [])].map(method => [method, async (...args) => (await resolve())[method](...args)]))
  if (mode === 'api') for (const method of ['peekRead', 'peekRecovery']) forwarding[method] = (...args) => adapter?.[method](...args) ?? null
  return createPortalServices(forwarding)
}

export const portalServices = createConfiguredPortalServices({ mode: import.meta.env.VITE_PORTAL_MODE ?? 'demo', baseUrl: import.meta.env.VITE_API_BASE_URL ?? '' })
