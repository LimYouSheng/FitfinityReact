// A reviewed command may proceed only when its inputs still match the draft.
// A newer acknowledgement, assignment or permission belongs to another scope.
export const sameSessionInputs = (before, after, fields) =>
  ['date', 'from', 'to', 'trainerId', ...fields].every(key => JSON.stringify(before[key]) === JSON.stringify(after[key]))

export async function reviewSession({ session, review, fields, refresh, current }) {
  const request = expectedVersion => review({ id: session.id, expectedVersion })
  try { return await request(session.version) }
  catch (error) {
    if (error.code !== 'VERSION_CONFLICT' || !current()) throw error
    const next = await refresh()
    if (!next || !current()) throw new Error('This session is no longer open.', { cause: error })
    if (next.version <= session.version || !sameSessionInputs(session, next, fields)) {
      throw new Error('This part of the session changed. Cancel your edit to see the latest details.', { cause: error })
    }
    try { return await request(next.version) }
    catch (retryError) {
      if (retryError.code !== 'VERSION_CONFLICT') throw retryError
      throw new Error('The session changed again. Try saving your draft again.', { cause: retryError })
    }
  }
}
