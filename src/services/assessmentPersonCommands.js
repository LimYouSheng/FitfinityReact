import { reconciledCommand } from './apiCommand.js'

// Partners share a client profile, but their reviewed records and PDF files
// have independent receipts. Only unresolved work stays in the session map.
export function assessmentPersonCommands(http, actionSession, options) {
  const entries = new Map()
  const key = (generation, personId) => JSON.stringify([generation, personId])
  const active = generation => [...entries.values()].filter(entry => entry.command.hasPending(generation))
  const withPersonCommand = async (generation, personId, operation) => {
    const id = key(generation, personId)
    const entry = entries.get(id) ?? { personId, generation, command: reconciledCommand(http, actionSession, options), users: 0 }
    entries.set(id, entry)
    entry.users++
    try { return await operation(entry.command) }
    finally {
      entry.users--
      if (!entry.users && !entry.command.hasPending(generation)) entries.delete(id)
    }
  }
  return {
    save: (input, generation, flags) => withPersonCommand(generation, input.personId, command => command(input, generation, flags)),
    pending: (generation, personId) => entries.get(key(generation, personId))?.command.pendingInput(generation) ?? null,
    pendingPeople: generation => active(generation).map(entry => entry.personId),
    reconcile: (generation, personId, flags) => withPersonCommand(generation, personId, command => command.reconcile(generation, flags)),
    retire(generation) {
      for (const [id, entry] of entries) {
        if (generation !== entry.generation) continue
        entry.command.retireForGrantLoss(generation)
        if (!entry.users && !entry.command.hasPending(generation)) entries.delete(id)
      }
    },
  }
}
