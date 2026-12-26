import { ApiError } from './apiClient.js'

// The refreshed record may already show the requested status. Only a receipt
// for this exact command can settle its original action without another POST.
export async function recoverStatus(command, generation, input) {
  if (!command || !input.id) throw new ApiError('INVALID_REQUEST', 'Choose an existing save to recover.')
  const pending = command.pendingInput(generation, input.id)
  if (!pending) return { recovered: Boolean(command.confirmed?.(generation, input)) }
  if (JSON.stringify(pending) !== JSON.stringify(input)) return { recovered: false }
  const result = command.reconcile
    ? await command.reconcile(generation, { scope: input.id, retireDeniedReceipt: true })
    : await command.recover(generation, input.id)
  return { recovered: Boolean(result) }
}

/** Recover simple form commands independently of their cancelled/unmounted editors. */
export function profileRecoveryCommands(entries) {
  return {
    async read(generation, selectedKind) {
      if (selectedKind !== undefined && !Object.hasOwn(entries, selectedKind)) throw new ApiError('INVALID_REQUEST', 'Choose an existing save to recover.')
      const pending = []
      let recovered = false
      for (const [kind, { label, command }] of Object.entries(entries)) {
        if (!command.pendingInput(generation)) continue
        if (selectedKind !== undefined && selectedKind !== kind) { pending.push({ kind, label }); continue }
        try {
          if (await command.reconcile(generation, { retireDeniedReceipt: true })) recovered = true
          if (command.pendingInput(generation)) pending.push({ kind, label })
        } catch (error) {
          if (['SESSION_CHANGED', 'SESSION_EXPIRED', 'SESSION_RECHECK'].includes(error.code)) throw error
          pending.push({ kind, label, error: error.message })
        }
      }
      return { pending, recovered }
    },
  }
}
