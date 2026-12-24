// Retry just the failed read once. A successful write is never passed here.
export async function readAfterSave(read, current) {
  try { return await read(false) }
  catch (error) {
    if (!current() || (error.status >= 400 && error.status < 500) ||
        ['SESSION_CHANGED', 'SESSION_EXPIRED', 'SESSION_RECHECK', 'CSRF_REJECTED', 'READ_SUPERSEDED'].includes(error.code)) throw error
    return read(true)
  }
}
