import { ApiError } from './apiClient.js'

/** Account-scoped in-memory reads. Late results cannot replace a newer read or login. */
export function createPortalReadState(currentGeneration) {
  let generation
  let entries = new Map()
  const scope = expected => {
    if (expected !== currentGeneration()) throw new ApiError('SESSION_CHANGED', 'Your sign-in changed. Reload before continuing.')
    if (generation !== expected) { generation = expected; entries = new Map() }
  }
  return {
    clear() { entries = new Map(); generation = undefined },
    value(name, expected) { scope(expected); return entries.get(name)?.value },
    states(expected) {
      scope(expected)
      return Object.fromEntries([...entries].map(([name, entry]) => [name, { ready: entry.value !== undefined, loading: Boolean(entry.pending), error: entry.error ?? '', errorCode: entry.errorCode ?? '' }]))
    },
    async read(name, expected, revision, fetchValue, changed) {
      scope(expected)
      const previous = entries.get(name)
      if (previous?.pending && previous.revision === revision) {
        await previous.pending
        changed()
        return
      }
      const entry = { value: previous?.value, revision, error: '' }
      const owner = entries
      const current = () => expected === currentGeneration() && entries === owner && entries.get(name) === entry
      entry.pending = Promise.resolve().then(fetchValue).then(value => {
        if (expected !== currentGeneration()) throw new ApiError('SESSION_CHANGED', 'Your sign-in changed. Reload before continuing.')
        if (current()) entry.value = value
      }).catch(error => {
        if (current()) { entry.error = error.message || 'Unable to load this section.'; entry.errorCode = error.code ?? '' }
        throw error
      }).finally(() => {
        if (current()) { entry.pending = null; changed() }
      })
      entries.set(name, entry)
      changed()
      await entry.pending
    },
  }
}
