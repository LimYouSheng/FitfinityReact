// A version rejection retires a reviewed decision. A receipt failure, an
// invalid field or an interruption during access checks has a different owner.
function settledConflict(error) {
  return error?.status === 409 && !error.commandPending && !error.packageActionPending && !error.assessmentImportPending
}

export function rejectedReview(error) {
  return settledConflict(error) && ['state_conflict', 'VERSION_CONFLICT', 'STALE_DEMO_RECORD'].includes(error.code)
}

// Some inline editors also receive a bare version rejection without an API code.
export function rejectedInlineEdit(error) {
  return rejectedReview(error) || (settledConflict(error) && !error.code)
}

// Only a definite rejection may say that a write did not take effect.
export function unsavedEdits(reason, next = 'review the latest details before trying again') {
  return `${reason} and your edits weren’t saved — ${next}.`
}

export function unavailableReview(subject) {
  return `Your edits weren’t saved and the latest ${subject} details couldn’t be loaded — try again later.`
}

export const refreshedScope = Symbol('refreshed profile with changed authority')

/** Only refresh the affected view. Never invoke the submitted operation twice. */
export async function submitReviewed(operation, refresh, subject, describe) {
  try { return await operation() }
  catch (error) {
    // The demo portal already revalidated its snapshot before returning this error.
    if (!rejectedReview(error) || error.code === 'STALE_DEMO_RECORD') throw error
    let latest
    try { latest = await refresh() } catch { /* Keep the rejection distinct from an unavailable read. */ }
    const detail = latest && latest !== refreshedScope && describe?.(latest)
    const message = detail || (latest ? unsavedEdits(`The ${subject} changed`) : unavailableReview(subject))
    throw Object.assign(new Error(message, { cause: error }), error, { message })
  }
}

export function staleEdit(reason, next) {
  return staleRecord(unsavedEdits(reason, next))
}

// A rejected demo command may refresh its reads, never repeat its write.
export function staleRecord(message) {
  return Object.assign(new Error(message), { code: 'STALE_DEMO_RECORD', status: 409 })
}
