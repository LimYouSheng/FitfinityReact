/** Approved read freshness/working-set defaults; never an authorization lifetime. */
export const portalResourcePolicy = Object.freeze({
  context: { freshFor: 120000, retained: 1 },
  calendar: { freshFor: 120000, retained: 5 },
  summary: { freshFor: 120000, retained: 1 },
  sessions: { freshFor: 120000, retained: 3 },
  clients: { freshFor: 300000, retained: 3 },
  trainers: { freshFor: 300000, retained: 3 },
  approvals: { freshFor: 120000, retained: 3 },
  admins: { freshFor: 300000, retained: 3 },
  details: { freshFor: 300000, retained: 24 },
  remuneration: { freshFor: 300000, retained: 3 },
  ownProfile: { freshFor: 900000, retained: 1 },
  ownEmail: { freshFor: 300000, retained: 1 },
  library: { freshFor: 900000, retained: 3 },
  packages: { freshFor: 900000, retained: 3 },
  content: { freshFor: 900000, retained: 3 },
  inbox: { freshFor: 120000, retained: 3 },
})
export const readFamily = name => name.startsWith('view/calendar/') ? 'calendar' : name.startsWith('view/session/') ? 'details' : name.split('/')[0]
// Check each visible read against its own clock, independent of the shared
// context. The adapter still verifies identity and any longer self-profile window.
export function readExpired(family, retained) {
  return Boolean(retained && Date.now() - retained.validatedAt >= portalResourcePolicy[family]?.freshFor)
}

export const READ_CACHE_BYTES = 8 * 1024 * 1024

/** Page windows belong to one subject/filter/sort collection, not a whole feature. */
export const readCollection = name => {
  const family = readFamily(name)
  if (family === 'details' || family === 'calendar') return family
  const query = new URLSearchParams(name.slice(name.indexOf('/') + 1))
  if (!query.has('page')) return family
  query.delete('page')
  query.sort()
  return `${family}/${query}`
}

// Subject denials retire only dependent records and pages which contained them.
export const readSubject = name => {
  if (name.startsWith('details/clients/resource=clients&') || name.startsWith('view/session/') || name.startsWith('details/message/')) {
    const id = new URLSearchParams(name.slice(name.lastIndexOf('/') + 1)).get('subject')
    return id ? readDomain(name) + '/' + id : null
  }
  if (!name.startsWith('remuneration/')) return null
  const cycle = new URLSearchParams(name.slice('remuneration/'.length)).get('cycle')
  return cycle ? `remuneration/${cycle}` : null
}
export const readChildSubject = name => {
  if (name.startsWith('details/clients/') && name.split('/').length >= 4) return 'clients/' + name.split('/')[2]
  if (name.startsWith('sessions/')) {
    const id = new URLSearchParams(name.slice('sessions/'.length)).get('client')
    if (id) return 'clients/' + id
  }
  return name.startsWith('details/remuneration/') ? readSubject(name.slice('details/'.length)) : null
}
export const readMembership = name => {
  if (name.startsWith('view/calendar/') || name.startsWith('sessions/')) return 'sessions'
  if (name.startsWith('clients/')) return 'clients'
  if (name.startsWith('inbox/')) return 'inbox'
  return name.startsWith('remuneration/') && new URLSearchParams(name.slice('remuneration/'.length)).get('history') === 'true' ? 'remuneration' : null
}
export const membershipContains = (name, value, subject) => {
  const domain = readMembership(name)
  const rows = value?.items ?? value?.data?.sessions
  return rows?.some(row => domain + '/' + (domain === 'remuneration' ? row.key : row.id) === subject)
}

// Domain eviction follows authorization ownership, independently of retention buckets.
export const readDomain = name => {
  const parts = name.split('/')
  const domain = ['details', 'view'].includes(parts[0]) ? parts[1] : parts[0]
  return ({ message: 'inbox', session: 'sessions', exercises: 'library', exercise: 'library' })[domain] ?? domain
}
