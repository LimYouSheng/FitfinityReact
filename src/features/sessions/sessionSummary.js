import { quantity } from '../../utils/count.js'

export function exerciseDetails(item, rest = item.rest && `${item.rest} rest`) {
  return [
    item.weight,
    item.reps && quantity(item.reps, 'rep'),
    item.rounds && quantity(item.rounds, 'round'),
    rest,
  ].filter(Boolean)
}

export function automaticClientSummary(session, outcome) {
  if (session.acknowledgement?.method === 'late_no_show') {
    return 'Late / no-show. No exercises recorded as completed.'
  }
  const items = session.exercisePlan ?? []
  const completed = session.status === 'completed'
  const heading = completed ? 'Exercises completed' : 'Planned exercises'
  const empty = completed ? 'No exercises recorded as completed.' : 'No exercises planned.'
  const lines = [
    `Session duration: ${quantity(outcome.durationMinutes, 'minute')}`,
    items.length ? `${heading} (${items.length}).` : empty,
  ]

  items.forEach(item => {
    const details = [
      ...exerciseDetails(item),
      ...(item.customDetails ?? []).map(detail => typeof detail === 'string' ? detail : detail.value).filter(Boolean),
    ].filter(Boolean).join(' · ')

    lines.push(`- ${item.name}${details ? ` — ${details}` : ''}`)
  })

  return lines.join('\n')
}

