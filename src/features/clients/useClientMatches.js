import { useEffect, useEffectEvent, useState } from 'react'
import { clientMatchBody } from '../../services/apiClientCreation.js'

export default function useClientMatches(preview, draft, trainers, enabled, matchBody = clientMatchBody) {
  const [result, setResult] = useState({ request: null, matches: [], error: '' })
  const [attempt, setAttempt] = useState(0)
  const query = preview && enabled ? JSON.stringify(matchBody(draft)) : null
  const request = query ? JSON.stringify([query, attempt]) : null
  const resolveMatches = useEffectEvent(matches => matches.map(match => {
    // Current matching responses own their display label. Older servers require
    // an exact reviewed roster row; a bounded page never stands in for that row.
    const trainer = match.trainerName
      ? { id: match.trainerId, version: match.trainerVersion, status: 'active', name: match.trainerName }
      : trainers.find(t => t.id === match.trainerId && t.version === match.trainerVersion && t.status === 'active')
    if (!trainer) throw new Error('Trainer details changed. Reload and review matching again.')
    return { ...match, trainer, schedule: match.schedule.map((s, i) => ({ ...s, id: `new-slot-${i + 1}` })) }
  }))
  useEffect(() => {
    if (!request) return
    let current = true
    void preview(JSON.parse(query)).then(matches => {
      const resolved = resolveMatches(matches)
      if (current) setResult({ request, matches: resolved, error: '' })
    }).catch(error => { if (current) setResult({ request, matches: [], error: error.message }) })
    return () => { current = false }
  }, [query, request, preview])
  const retry = () => setAttempt(value => value + 1)
  return result.request === request ? { ...result, loading: false, retry } : { matches: [], error: '', loading: Boolean(request), retry }
}
