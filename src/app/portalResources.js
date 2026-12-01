export const resourceLabels = { calendar: 'sessions', library: 'exercises', inbox: 'messages' }

/** Resources used by the mounted route; notification reads never gate page content. */
export function pageResources(path = '') {
  const route = path.replace(/^#?\/?/, '').split('/')[0] || 'dashboard'
  if (route === 'exercises') return ['library']
  if (route === 'messages') return ['inbox']
  if (route === 'sessions') return ['calendar', 'library']
  if (['dashboard', 'clients', 'trainers', 'my-profile', 'remuneration'].includes(route)) return ['calendar']
  return []
}
export const resourceEnabled = (name, capabilities) => Boolean(capabilities?.[{ calendar: 'sessionReads', library: 'exerciseLibraryWorkflows', inbox: 'personalMessages' }[name]])
