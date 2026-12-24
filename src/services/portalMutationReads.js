import { readDomain } from './portalResourcePolicy.js'

const notices = ['inbox', 'summary', 'approvals']
const scheduling = ['context', 'clients', 'trainers', 'packages', 'sessions', 'session-client', 'calendar', 'remuneration', ...notices]

/** Dependencies of reviewed mutations. Unknown commands retain conservative eviction. */
export function mutationReads(path) {
  const route = path.split('?')[0]
  // These POST endpoints only calculate reviewed previews; commit rechecks them.
  if (route === '/api/client-onboarding/matches' || route === '/api/report-sharing/review' || route === '/api/report-email/review'
    || /^\/api\/clients\/[^/]+\/(?:renewal-matches|weekly-schedule-review|reactivation-review)$/.test(route)
    || /^\/api\/clients\/[^/]+\/packages\/[^/]+\/reactivation-review$/.test(route)
    || /^\/api\/trainers\/[^/]+\/deactivation-review$/.test(route)
    || /^\/api\/people\/[^/]+\/assessment-pdfs\/review$/.test(route)) return null
  // Export creates an audit and manifest. Only imports change answers or returned PDF history.
  if (/^\/api\/people\/[^/]+\/assessment-pdfs\/export$/.test(route)) return null
  let domains
  if (route === '/api/report-sharing') domains = notices
  else if (route === '/api/owner-profile') domains = ['ownProfile', 'inbox', 'summary']
  else if (route.startsWith('/auth/email-change/') || route === '/api/owner-profile/email-change' || route === '/api/admin-profile/email-change') domains = ['ownEmail', 'ownProfile', 'trainers', 'admins', 'context', ...notices]
  else if (route === '/api/content') domains = ['content', 'approvals', 'inbox', 'summary']
  else if (/^\/api\/messages\/[^/]+\/read-state$/.test(route)) domains = ['inbox', 'summary']
  else if (/^\/api\/clients(?:\/|$)/.test(route)) domains = [...scheduling, 'assessments', 'assessment-pdfs']
  else if (/^\/api\/trainers(?:\/|$)/.test(route) || route === '/api/staff/trainers') domains = [...scheduling, 'assessments', 'assessment-pdfs', 'ownEmail']
  else if (/^\/api\/(?:sessions|session-media)(?:\/|$)/.test(route)) domains = scheduling
  else if (route === '/api/packages') domains = scheduling
  else if (/^\/api\/(?:people|assessments)(?:\/|$)/.test(route)) domains = ['clients', 'assessments', 'assessment-pdfs', ...notices]
  else if (/^\/api\/staff\/admins(?:\/|$)/.test(route)) domains = ['context', 'admins', ...notices]
  else if (/^\/api\/remuneration(?:\/|$)/.test(route)) domains = ['remuneration', ...notices]
  else if (/^\/api\/exercise-library(?:\/|$)/.test(route)) domains = ['library', 'clients', 'sessions', 'calendar', ...notices]
  else return () => true
  // Legacy aggregates have no independently validated projections.
  return name => name === 'directory' || domains.includes(readDomain(name))
}
