import { reconciledCommand } from './apiCommand.js'

// Partners share a profile, but consent, answers and PDFs belong to one person.
export function assessmentPersonCommands(http, actionSession, options) {
  const command = reconciledCommand(http, actionSession, { ...options, scopeFor: input => input.personId })
  return {
    save: command,
    pending: command.pendingInput,
    pendingPeople: generation => command.pendingInputs(generation).map(input => input.personId),
    reconcile: (generation, personId, flags) => command.reconcile(generation, { ...flags, scope: personId }),
    retire: command.retireForGrantLoss,
  }
}
