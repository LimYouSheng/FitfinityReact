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

/** Public labels only: pending resources never fabricate records or retain a previous actor's values. */
export function pageScaffold(path = '') {
  const [route = 'dashboard', record] = path.replace(/^#?\/?/, '').split('/')
  if (route === 'clients' && record && record !== 'new') return { title: 'Client', sections: [{ title: 'General Information', fields: ['Client name', 'Mobile number', 'Email', 'Birthday', 'Gender'] }, { title: 'General Notes', fields: ['Notes'] }, { title: 'Health Assessments', fields: ['Assessments'] }] }
  if ((route === 'trainers' && record && record !== 'new') || route === 'my-profile') return { title: 'Trainer', sections: [{ title: 'General Information', fields: ['Trainer name', 'Mobile number', 'Email', 'Birthday', 'Gender'] }, { title: 'Availability', fields: ['Schedule'] }] }
  const pages = {
    clients: ['Clients', ['Client', 'Trainer', 'Status']],
    trainers: ['Trainers', ['Trainer', 'Contact', 'Status']],
    sessions: ['Sessions', ['Client', 'Trainer', 'Date & Time', 'Status']],
    exercises: ['Exercise Bank', ['Exercise', 'Category']],
    messages: ['Messages', ['Message', 'Date & Time', 'Status']],
    remuneration: ['Remuneration', ['Pay cycle', 'Trainer', 'Sessions', 'Amount']],
    dashboard: ['Dashboard', ['Calendar', 'Upcoming sessions', 'Messages']],
  }
  const [title, fields] = pages[route] ?? pages.dashboard
  return { title, sections: [{ title, fields }] }
}
