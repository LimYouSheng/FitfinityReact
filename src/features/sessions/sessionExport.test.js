import { describe, expect, it } from 'vitest'
import { automaticClientSummary } from './sessionSummary.js'
import { sessionSummaryPages } from './sessionExport.jsx'

describe('session summary export', () => {
  it('keeps counts and free text in the automatic summary', () => {
    const exercisePlan = [
      { name: 'Squat', reps: '1', rounds: '1', rest: '2 min' },
      { name: 'Row', reps: '8–10', rounds: '2' },
    ]
    expect(automaticClientSummary({ exercisePlan }, { durationMinutes: 1 })).toBe([
      'Session duration: 1 minute', 'Planned exercises (2).',
      '- Squat — 1 rep · 1 round · 2 min rest', '- Row — 8–10 reps · 2 rounds',
    ].join('\n'))
  })

  it('includes selected captions and authoritative package dates, paginates long Unicode text and excludes unselected content', () => {
    const client = { name: '陈 & Amanda', package: { id: 'purchase', name: '12 Sessions', total: 12, startDate: '2026-08-01', endDate: '2026-10-29' } }
    const session = { date: '2026-09-02', from: '18:00', to: '19:00', sessionNumber: 6, packageId: 'purchase', packageTotal: 999 }
    const videos = [{ name: 'Romanian Deadlift', weight: '40 kg', reps: '8', rounds: '2', rest: '60 sec' }]
    const automaticPage = (status, method) => {
      const booking = { ...session, status, exercisePlan: videos, acknowledgement: { method } }
      const summary = automaticClientSummary(booking, { durationMinutes: 60 })
      return sessionSummaryPages({ client, session: booking, summary, videos: [] })[0].svg
    }
    const plan = automaticPage('planned')
    expect(plan).toContain('Planned exercises (1).')
    expect(plan).not.toContain('Exercises completed')
    expect(automaticPage('completed', 'signature')).toContain('Exercises completed (1).')
    const absent = automaticPage('completed', 'late_no_show')
    expect(absent).toContain('Late / no-show. No exercises recorded as completed.')
    expect(absent).not.toMatch(/Romanian Deadlift|Session duration/)
    const [first] = sessionSummaryPages({ client, session, summary: 'Strong session.', videos })
    for (const phrase of ['Session 6 of 12', 'Session notes', 'Strong session.', 'Recorded exercises',
      'Romanian Deadlift', 'No.', '40 kg', '60 sec', '1 Aug 2026 – 29 Oct 2026', 'Time (SGT)']) {
      expect(first.svg).toContain(phrase)
    }
    expect(first.svg).not.toContain('Session 6 of 999')
    const parse = page => new DOMParser().parseFromString(page.svg, 'image/svg+xml')
    const numbers = page => [...parse(page).querySelectorAll('text[x="64"]')]
      .map(label => label.textContent).filter(value => /^\d+$/.test(value))
    expect(numbers(first)).toEqual(['1'])
    expect(parse(first).querySelector('a, image, foreignObject, [href]')).toBeNull()
    expect(first.svg).not.toMatch(/Video \d|Match each video|filename|m13 7 5-3v8l-5-3/)
    const extra = { name: 'Dumbbell renegade row', customDetails: [{ value: 'Slow '.repeat(1200) + 'Finish here' }] }
    const clips = sessionSummaryPages({ client, session, videos: [...videos, extra] })
    expect(clips.length).toBeGreaterThan(1)
    expect(clips[0].svg).not.toContain('Session notes')
    expect(clips[0].svg).toContain('Dumbbell Renegade Row')
    expect(numbers(clips[0])).toEqual(['1', '2'])
    expect(clips.at(-1).svg).toContain('Exercise 2 (continued)')
    expect(clips.every(page => !page.svg.includes('Video '))).toBe(true)
    expect(clips.at(-1).svg).toContain('Finish here')
    const continued = sessionSummaryPages({ client, session, videos: [extra, { name: 'Seated row' }] })
    expect(continued.at(-1).svg).toContain('Seated Row')
    expect(continued.at(-1).svg).toContain('Weight')
    expect(numbers(continued.at(-1))).toEqual(['2'])
    const pages = sessionSummaryPages({ client, session, summary: Array.from({ length: 90 }, (_, i) => `Row ${i} <script>not markup</script>`).join('\n'), videos: [] })
    expect(pages.length).toBeGreaterThan(1)
    const documents = pages.map(page => new DOMParser().parseFromString(page.svg, 'image/svg+xml'))
    const content = documents.map(doc => doc.documentElement.textContent).join(' ')
    expect(content).toContain('陈 & Amanda')
    expect(content).toContain('Row 89 <script>not markup</script>')
    expect(content).not.toContain('Romanian Deadlift')
    expect(content).not.toContain('Recorded exercises')
    for (const doc of documents) {
      expect(doc.querySelector('text').textContent).toBe('OneFitfinity')
      expect(doc.querySelector('script, parsererror')).toBeNull()
      expect([...doc.querySelectorAll('text')].every(node => Number(node.getAttribute('y')) <= 1370)).toBe(true)
    }
  })
})
