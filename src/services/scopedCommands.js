// The original request stays exclusive for its record. Other records can be
// reviewed and saved even if a colleague has removed the original control.
export function scopedCommands(http, scopeFor, create, completed) {
  const active = new Map()
  const key = (generation, scope) => JSON.stringify([generation, scope])
  const entries = (generation, scope) => scope === undefined
    ? [...active.values()].filter(entry => entry.generation === generation)
    : [active.get(key(generation, scope))].filter(Boolean)
  const release = entry => {
    if (!entry.users && !entry.save.hasPending(entry.generation) && active.get(entry.id) === entry) active.delete(entry.id)
  }
  const withEntry = async (entry, action) => {
    entry.users++
    try { return await action(entry.save) }
    finally { entry.users--; release(entry) }
  }
  http.trackSessionIntent?.({
    subjects: generation => entries(generation).map(entry => entry.intent.subject(generation)).filter(Boolean),
    retire: (id, generation) => Promise.all(entries(generation).map(entry =>
      withEntry(entry, () => entry.intent.retire(id, generation)))),
  })
  const command = (input, generation, flags) => {
    const id = key(generation, scopeFor(input))
    let entry = active.get(id)
    if (!entry) {
      entry = { id, generation, users: 0 }
      entry.save = create({ ...http, trackSessionIntent: intent => { entry.intent = intent },
        holdUpdate: retire => http.holdUpdate?.(() => { retire(); release(entry) }) })
      active.set(id, entry)
    }
    return withEntry(entry, save => save(input, generation, flags))
  }
  command.confirmed = completed.matches
  command.pendingInputs = generation => entries(generation).map(entry => entry.save.pendingInput(generation)).filter(Boolean)
  command.pendingInput = (generation, scope) => entries(generation, scope).map(entry => entry.save.pendingInput(generation)).find(Boolean) ?? null
  command.hasPending = (generation, scope) => entries(generation, scope).some(entry => entry.save.hasPending(generation))
  command.retireForGrantLoss = (generation, scope) => {
    completed.retire(generation, scope)
    for (const entry of entries(generation, scope)) {
      entry.save.retireForGrantLoss(generation, scope)
      release(entry)
    }
  }
  command.reconcile = async (generation, { scope, ...options } = {}) => {
    let result = null, uncertain
    for (const entry of entries(generation, scope)) {
      if (!entry.save.hasPending(generation)) continue
      try {
        const settled = await withEntry(entry, save => save.reconcile(generation, options))
        if (settled) result = settled
      } catch (error) {
        if (error.code !== 'SAVE_UNCERTAIN') throw error
        uncertain = error
      }
    }
    if (uncertain && !result) throw uncertain
    return result
  }
  return command
}
