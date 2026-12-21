import { describe, expect, it } from 'vitest'
import { sessionSummaryPages } from './sessionExport.jsx'

describe('session summary export', () => {
  it('includes selected captions and authoritative package dates, paginates long Unicode text and excludes unselected content', () => {
    const client = { name: '陈 & Amanda', package: { id: 'purchase', name: '12 Sessions', total: 12, startDate: '2026-08-01', endDate: '2026-10-29' } }
    const session = { date: '2026-09-02', from: '18:00', to: '19:00', sessionNumber: 6, packageId: 'purchase', packageTotal: 999 }
    const videos = [{ name: 'Romanian Deadlift', weight: '40 kg', reps: '8', rounds: '2', rest: '60 sec' }]
    const [first] = sessionSummaryPages({ client, session, summary: 'Strong session.', videos })
    for (const phrase of ['Session 6 of 12', 'Session notes', 'Strong session.', 'Exercise videos',
      'Romanian Deadlift', 'Video 1', '40 kg', '60 sec', '1 Aug 2026 – 29 Oct 2026', 'Time (SGT)']) {
      expect(first.svg).toContain(phrase)
    }
    expect(first.svg).not.toContain('Session 6 of 999')
    const extra = { name: 'Dumbbell renegade row', customDetails: [{ value: 'Slow '.repeat(1200) + 'Finish here' }] }
    const clips = sessionSummaryPages({ client, session, videos: [...videos, extra] })
    expect(clips.length).toBeGreaterThan(1)
    expect(clips[0].svg).not.toContain('Session notes')
    expect(clips[0].svg).toContain('Dumbbell Renegade Row')
    expect(clips.at(-1).svg).toContain('Video 2')
    expect(clips.at(-1).svg).toContain('Finish here')
    const pages = sessionSummaryPages({ client, session, summary: Array.from({ length: 90 }, (_, i) => `Row ${i} <script>not markup</script>`).join('\n'), videos: [] })
    expect(pages.length).toBeGreaterThan(1)
    const documents = pages.map(page => new DOMParser().parseFromString(page.svg, 'image/svg+xml'))
    const content = documents.map(doc => doc.documentElement.textContent).join(' ')
    expect(content).toContain('陈 & Amanda')
    expect(content).toContain('Row 89 <script>not markup</script>')
    expect(content).not.toContain('Romanian Deadlift')
    for (const doc of documents) {
      expect(doc.querySelector('text').textContent).toBe('OneFitfinity')
      expect(doc.querySelector('script, parsererror')).toBeNull()
      expect([...doc.querySelectorAll('text')].every(node => Number(node.getAttribute('y')) <= 1370)).toBe(true)
    }
  })
})
