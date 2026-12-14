import { expect, it } from 'vitest'
import { mutationReads } from './portalMutationReads.js'
import { createPortalReadState } from './portalReadState.js'

it('keeps unrelated in-flight data reusable while fencing a stale affected reply', async () => {
  const reads = createPortalReadState(() => 1)
  let finishProfile, finishCalendar
  const profile = reads.read('ownProfile', 1, 0, () => new Promise(resolve => { finishProfile = resolve }))
  const rejected = expect(profile).rejects.toMatchObject({ code: 'READ_SUPERSEDED' })
  const calendar = reads.read('view/calendar/week', 1, 0, () => new Promise(resolve => { finishCalendar = resolve }))
  await Promise.resolve()
  reads.invalidate(1, mutationReads('/api/owner-profile'))
  finishProfile({ version: 1 })
  finishCalendar({ sessions: [] })
  await rejected
  await calendar
  expect(await reads.read('view/calendar/week', 1, 0, () => { throw new Error('Repeated request') }, undefined, { maxAge: 120000 })).toEqual({ sessions: [] })
})

it('invalidates approval and inbox projections of content without evicting profile or calendar', () => {
  const matches = mutationReads('/api/content')
  for (const key of ['content/page=1', 'details/content/subject=x', 'approvals/page=1', 'details/message/subject=x', 'summary', 'directory']) expect(matches(key)).toBe(true)
  for (const key of ['ownProfile', 'ownEmail', 'context', 'view/calendar/week', 'sessions/page=1']) expect(matches(key)).toBe(false)
})

it('preserves report previews but retains conservative invalidation for commands', () => {
  expect(mutationReads('/api/people/a/assessment-pdfs/export')).toBeNull()
  const imported = mutationReads('/api/people/a/assessment-pdfs/import')
  for (const key of ['details/clients/a', 'details/assessment-pdfs/a/0', 'details/assessments/a']) expect(imported(key)).toBe(true)
  for (const path of ['/api/report-sharing/review', '/api/report-email/review']) expect(mutationReads(path)).toBeNull()
  const share = mutationReads('/api/report-sharing')
  for (const key of ['approvals/page=1', 'inbox/page=1', 'summary']) expect(share(key)).toBe(true)
  for (const key of ['ownProfile', 'context', 'details/clients/x', 'view/calendar/week', 'view/session/subject=a']) expect(share(key)).toBe(false)
  for (const path of ['/api/new-command', '/api/report-email']) {
    const matches = mutationReads(path)
    for (const key of ['ownProfile', 'context', 'details/clients/x', 'view/calendar/week']) expect(matches(key)).toBe(true)
  }
})

it.each(['/api/client-onboarding/matches?include_trainer_names=true', '/api/clients/a/renewal-matches', '/api/clients/a/weekly-schedule-review', '/api/clients/a/reactivation-review', '/api/clients/a/packages/b/reactivation-review', '/api/trainers/a/deactivation-review', '/api/people/a/assessment-pdfs/review'])('does not treat the read-only preview %s as a mutation', path => {
  expect(mutationReads(path)).toBeNull()
})

it('retires scheduling and progress projections after an outcome while preserving unrelated catalogue and account reads', async () => {
  const reads = createPortalReadState(() => 1)
  const keys = ['view/session/subject=a', 'view/calendar/week', 'details/clients/c/progress', 'remuneration/cycle=2026-12', 'ownProfile', 'library/page=1', 'content/page=1']
  for (const key of keys) await reads.read(key, 1, 0, async () => ({ key }))
  reads.invalidate(1, mutationReads('/api/sessions/a/outcome'))
  const states = reads.states(1)
  for (const key of keys.slice(0, 4)) expect(states[key].stale).toBe(true)
  for (const key of keys.slice(4)) expect(await reads.read(key, 1, 0, () => { throw new Error('Unrelated refetch') }, undefined, { maxAge: 120000 })).toEqual({ key })
})
