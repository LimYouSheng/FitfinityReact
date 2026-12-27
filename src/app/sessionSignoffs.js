/** Bind demo signatures to the same displayed session content; API authority remains server-side. */
export function sessionSigningContent(session) {
  return JSON.stringify([session.id, session.clientId, session.packageId, session.trainerId,
    session.date, session.from, session.to, session.exercisePlan, session.exerciseResults,
    session.outcome, session.clientSummary, session.acknowledgementReversals?.at(-1)?.operationId])
}

export function currentSessionSignoffs(session) {
  const content = sessionSigningContent(session)
  return Object.values(Object.fromEntries((session.signoffHistory ?? [])
    .filter(row => row.content === content).map(row => [row.kind, row])))
}

// Compare what was on screen when the demo editor opened with the saved
// record at commit, including participant edits that don't touch the booking.
export function signingReview(session, client, trainer) {
  return JSON.stringify([sessionSigningContent(session), client?.name, trainer?.name,
    session.acknowledgement?.method, session.signoffHistory?.map(item => item.id)])
}

export function summaryReview(session) {
  return JSON.stringify([session.id, session.clientId, session.packageId, session.trainerId,
    session.date, session.from, session.to, session.clientSummary ||
      [session.status, session.exercisePlan, session.acknowledgement?.method, session.outcome?.durationMinutes]])
}

export function completionNotice(method, previousMethod) {
  if (previousMethod === 'late_no_show') return 'Client signature saved.'
  return method === 'late_no_show' ? 'No-show recorded.' : 'Session completed.'
}
