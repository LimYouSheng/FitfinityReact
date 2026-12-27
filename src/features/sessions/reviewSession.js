import { unsavedEdits } from '../../app/rejectedReview.js'

// Compare displayed fields as well as the record version on a return check.
export function sessionReviewFields(session, section) {
  if (section === 'exercise') return ['exercisePlan', 'retiredPlanItemIds']
  if (section === 'outcome') return ['outcome', 'exerciseResults']
  if (section === 'summary') return session.clientSummary ? ['clientSummary'] : ['clientSummary', 'exercisePlan', 'status', 'acknowledgement']
  return []
}

export const changedSessionNotice = unsavedEdits('The session changed', 'cancel your edit to see the latest details')

// A reviewed command may proceed only when its inputs still match the draft.
// A newer acknowledgement, assignment or permission belongs to another scope.
export const sameSessionInputs = (before, after, fields) =>
  ['date', 'from', 'to', 'trainerId', ...fields].every(key => JSON.stringify(before[key]) === JSON.stringify(after[key]))

// After a version refusal only refresh the view. The user's confirmation
// belongs to the original session and cannot authorize a new review or write.
export async function reviewSession({ session, review, refresh, current }) {
  try { return await review({ id: session.id, expectedVersion: session.version }) }
  catch (error) {
    if (error.code !== 'VERSION_CONFLICT' || !current()) throw error
    const next = await refresh()
    if (!next || !current()) throw new Error('This session is no longer open.', { cause: error })
    throw new Error(changedSessionNotice, { cause: error })
  }
}
