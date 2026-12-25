// A private receipt can arrive between reopening an editor and tapping Confirm.
// Hand its verified result to that same draft once.
export function confirmedCommands(http, scopeFor = () => '') {
  const results = new Map()
  const entryKey = (generation, scope) => JSON.stringify([generation, scope])
  const key = (generation, input) => entryKey(generation, scopeFor(input))
  const remove = id => {
    clearTimeout(results.get(id)?.timer)
    results.delete(id)
  }
  const clear = () => { for (const id of results.keys()) remove(id) }
  http.onSessionClear?.(clear)
  return {
    retire(generation, scope) {
      if (http.generation && generation !== http.generation()) return
      if (scope === undefined) clear()
      else remove(entryKey(generation, scope))
    },
    remember(attempt, saved) {
      const id = key(attempt.generation, attempt.body)
      remove(id)
      // The result is for an open editor only, never a long-lived data cache.
      if (results.size >= 8) remove(results.keys().next().value)
      results.set(id, { fingerprint: attempt.fingerprint, result: structuredClone(saved),
        timer: setTimeout(() => remove(id), 60000) })
    },
    matches(generation, input) {
      return results.get(key(generation, input))?.fingerprint === JSON.stringify(input)
    },
    take(generation, input, fingerprint) {
      const id = key(generation, input)
      const entry = results.get(id)
      if (!entry || entry.fingerprint !== fingerprint) return null
      remove(id)
      return entry
    },
    forget: (generation, input) => remove(key(generation, input)),
  }
}
