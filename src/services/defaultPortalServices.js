import { createPortalServices, portalMethods } from './portalService.js'
import { createApiPortalAdapter } from './apiPortalAdapter.js'
import { confirmReceipt } from './confirmReceipt.js'

export function createConfiguredPortalServices({ mode = 'demo', baseUrl = '', ...options } = {}) {
  let adapter
  const resolve = async () => {
    if (!adapter) {
      if (mode === 'api') adapter = createApiPortalAdapter({ baseUrl, ...options, confirmReceipt })
      else if (mode === 'demo' && import.meta.env.VITE_PORTAL_MODE !== 'api') adapter = (await import('./mockPortalAdapter.js')).mockPortalAdapter
      else throw new Error('Unknown staff portal mode. Check the deployment configuration.')
    }
    return adapter
  }
  const forwarding = Object.fromEntries(['load', 'session', 'invoke', 'reset', ...(mode === 'api' ? portalMethods : [
    'authenticatorStatus', 'resetAuthenticator',
    'readClientAssessments', 'exportAssessmentPdfs', 'reviewAssessmentPdfs', 'importAssessmentPdfs', 'recoverAssessmentPdfImport',
  ])].map(method => [method, async (...args) => (await resolve())[method](...args)]))
  if (mode === 'api') for (const method of ['peekRead', 'peekRecovery']) forwarding[method] = (...args) => adapter?.[method](...args) ?? null
  return createPortalServices(forwarding)
}

export const portalServices = createConfiguredPortalServices({ mode: import.meta.env.VITE_PORTAL_MODE ?? 'demo', baseUrl: import.meta.env.VITE_API_BASE_URL ?? '' })
