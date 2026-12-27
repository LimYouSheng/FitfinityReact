// A confirmation can depend on two separate reads. Reconnect only the
// failed pages, even if the other page supplies the visible rows.
export function pageRecovery(...pages) {
  const failed = pages.filter(page => page?.error)
  if (!failed.length) return null
  return { error: failed[0].error, retry: () => failed.forEach(page => page.retry()) }
}
