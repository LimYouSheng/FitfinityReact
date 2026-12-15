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

export function completionNotice(method, previousMethod) {
  if (previousMethod === 'late_no_show') return 'Client signature saved.'
  return method === 'late_no_show' ? 'No-show recorded.' : 'Session completed.'
}
