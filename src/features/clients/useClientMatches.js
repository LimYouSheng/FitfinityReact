import { useEffect, useEffectEvent, useMemo, useState } from 'react'
import { clientMatchBody } from '../../services/apiClientCreation.js'

export default function useClientMatches(preview, draft, trainers, enabled, matchBody = clientMatchBody) {
  const [result, setResult] = useState({ request: null, matches: [], error: '' })
  const [attempt, setAttempt] = useState(0)
  const query = preview && enabled ? JSON.stringify(matchBody(draft)) : null
  // Returning from Availability starts a new check even if the draft is unchanged.
  // The same query stays active through Review and its contact-only edits.
  const request = useMemo(() => query ? { query, attempt, preview } : null, [query, attempt, preview])
  const resolveMatches = useEffectEvent(matches => matches.map(match => {
    // Current matching responses own their display label. Older servers require
    // an exact reviewed roster row; a bounded page never stands in for that row.
    const trainer = match.trainerName
      ? { id: match.trainerId, version: match.trainerVersion, status: 'active', name: match.trainerName }
      : trainers.find(t => t.id === match.trainerId && t.version === match.trainerVersion && t.status === 'active')
    if (!trainer) throw Object.assign(new Error('Trainer details changed. Go back and check availability again.'), { code: 'MATCH_CHANGED' })
    return { ...match, trainer, schedule: match.schedule.map((s, i) => ({ ...s, id: `new-slot-${i + 1}` })) }
  }))
  useEffect(() => {
    if (!request) return
    let current = true
    const check = async () => {
      const matches = await request.preview(JSON.parse(request.query))
      return current ? resolveMatches(matches) : []
    }
    void check().catch(error => {
      if (current && ['MATCH_CHANGED', 'READ_SUPERSEDED'].includes(error.code)) return check()
      throw error
    }).then(matches => {
      if (current) setResult({ request, matches, error: '' })
    }).catch(error => { if (current) setResult({ request, matches: [], error: error.message }) })
    return () => { current = false }
  }, [request])
  const retry = () => setAttempt(value => value + 1)
  return result.request === request ? { ...result, loading: false, retry } : { matches: [], error: '', loading: Boolean(request), retry }
}
