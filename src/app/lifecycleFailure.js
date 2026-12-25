// Keep a reviewed lifecycle confirmation available after an interrupted
// verification. Only an actual unresolved write may enter receipt-only mode.
export function lifecycleFailure(error) {
  const uncertain = error.commandPending ?? !(error.status >= 400 && error.status < 500)
  const retryable = [423, 429].includes(error.status) || error.status >= 500 || error.code === 'NETWORK_ERROR'
  return { uncertain, retryable }
}
