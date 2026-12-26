import { describe, expect, it } from 'vitest'
import { searchText } from '../../utils/validation.js'
import { filterMessages, messageCategory } from './messageFilters.js'

const messages = [
  { id: 'm1', title: 'Schedule update', body: 'Evening session moved.', createdAt: '2026-09-01T12:00:00+08:00' },
  { id: 'm2', title: 'Package review', body: 'Review Amanda Lim before renewal.', createdAt: '2026-09-02T09:00:00+08:00' },
  { id: 'm3', title: 'Approval', body: 'Trainer change requested.', createdAt: '2026-09-03T18:00:00+08:00' },
]

describe('filterMessages', () => {
  it('matches the visible reassignment sentence for each reader', () => {
    const trainer = { id: 'staff', trainerId: 't1', role: 'trainer' }
    const owner = { id: 'owner', role: 'owner' }
    const actor = { actorId: owner.id, actorName: 'Owner' }
    const assigned = { ...actor, kind: 'client_assignment', title: 'Trainer reassigned · Jamie',
      body: 'Sam → Trainer One\n2 upcoming sessions\nReassigned by Owner' }
    const removed = { ...actor, kind: 'client_assignment', title: 'Client reassigned', body: 'Assignment removed by Owner.' }
    const transfers = ['1 session', '2 sessions'].map(count => ({
      ...actor, kind: 'assignment', title: count + ' reassigned to you', body: 'Assigned by Owner\nReview your upcoming sessions.',
    }))
    const incoming = [assigned, removed, ...transfers]
    const matches = query => filterMessages(incoming, { query, user: trainer })
    expect(matches('to you')).toEqual(incoming)
    expect(matches('Owner reassigned Jamie’s package to you.')).toEqual([assigned])
    expect(matches('This client is no longer assigned to you.')).toEqual([removed])
    expect(matches('Owner assigned 2 sessions to you.')).toEqual([transfers[1]])
    expect(matches('package to Sam')).toEqual([])
    expect(filterMessages([assigned], { query: 'You reassigned Jamie’s package to Trainer One.', user: owner })).toEqual([assigned])
  })

  it('finds the displayed legacy content title for typed and pasted searches without altering the message', () => {
    const user = { id: 'owner', role: 'owner' }
    const title = 'Content saved: Studio\tHours'
    const message = { ...messages[0], title, kind: 'content_update', actorName: 'Desk' }
    for (const text of ['Studio Hours', 'Studio\tHours']) {
      expect(filterMessages([message], { query: searchText(text), user })).toEqual([message])
    }
    expect(message.title).toBe(title)
  })

  it('searches title and body and applies an inclusive date range', () => {
    const booking = { title: 'Session details saved: Amanda', kind: 'session_update', actorId: 'owner', actorName: 'Chau',
      body: '28/12/2026 · 14:00–15:00 → 28/12/2026 · 16:00–17:00', createdAt: messages[0].createdAt }
    for (const query of ['session updated', 'You moved Amanda', 'moved']) {
      expect(filterMessages([booking], { query, user: { id: 'owner', role: 'owner' } })).toEqual([booking])
    }
    expect(filterMessages([booking], { query: 'You moved', user: { id: 'other', role: 'admin' } })).toEqual([])
    expect(filterMessages(messages, { query: 'amanda' }).map(message => message.id)).toEqual(['m2'])
    expect(filterMessages(messages, { query: 'SCHEDULE' }).map(message => message.id)).toEqual(['m1'])
    expect(filterMessages(messages, { from: '2026-09-02', to: '2026-09-03' }).map(message => message.id)).toEqual(['m2', 'm3'])
    const boundaries = [
      { id: 'before', createdAt: '2026-09-08T15:59:59Z' },
      { id: 'midnight', createdAt: '2026-09-08T16:00:00Z' },
      { id: 'last-second', createdAt: '2026-09-09T15:59:59Z' },
      { id: 'next-day', createdAt: '2026-09-09T16:00:00Z' },
      { id: 'date-only', createdAt: '2026-09-09' },
    ]
    const day = { from: '2026-09-09', to: '2026-09-09' }
    expect(filterMessages(boundaries, { ...day, timeZone: 'Asia/Singapore' }).map(message => message.id)).toEqual(['midnight', 'last-second', 'date-only'])
    expect(filterMessages(boundaries, { ...day, timeZone: 'UTC' }).map(message => message.id)).toEqual(['last-second', 'next-day', 'date-only'])
  })
})

it('classifies typed records and adapter categories without guessing from the title', () => {
  const cases = [
    [{ kind: 'renewal' }, 'renewals'],
    [{ kind: 'request_decision' }, 'approvals'],
    [{ kind: 'admin_operation_request' }, 'approvals'],
    [{ kind: 'admin_operation_decision' }, 'approvals'],
    [{ kind: 'availability_request' }, 'approvals'],
    [{ request: { type: 'session_time' }, sessionId: 's1' }, 'approvals'],
    [{ kind: 'remuneration_approval', trainerId: 't1' }, 'remuneration'],
    [{ kind: 'session_time_update' }, 'sessions'],
    [{ kind: 'saved_edit', sessionId: 's1' }, 'sessions'],
    [{ kind: 'client_assignment' }, 'people'],
    [{ kind: 'trainer_created' }, 'people'],
    [{ kind: 'content_update' }, 'updates'],
    [{ title: 'Renewal request for session payment', kind: 'system' }, 'updates'],
    [{ category: 'renewals', kind: 'vendor_event' }, 'renewals'],
    [{ category: 'unknown', kind: 'vendor_event' }, 'updates'],
  ]
  for (const [record, expected] of cases) expect(messageCategory(record)).toBe(expected)
})

it('combines category, text and inclusive dates and retains unrecognised events in All', () => {
  const records = messages.map((message, index) => ({ ...message, kind: index === 2 ? 'vendor_event' : 'renewal' }))
  expect(filterMessages(records, { category: 'renewals', query: 'amanda', from: '2026-09-02', to: '2026-09-02' }).map(item => item.id)).toEqual(['m2'])
  expect(filterMessages(records, { category: 'sessions' })).toEqual([])
  expect(filterMessages(records, { category: 'all' })).toEqual(records)
  expect(filterMessages(records, { category: 'updates' }).map(item => item.id)).toEqual(['m3'])
})

it('compares both sides with the same search spacing and keeps original message text', () => {
  for (const title of ['Studio Hours', 'Studio  Hours', 'Studio\tHours']) {
    const message = Object.freeze({ ...messages[0], kind: 'content_update', title })
    for (const query of ['Studio Hours', '  Studio  Hours  ', 'Studio\t Hours']) {
      expect(filterMessages([message], { query })).toEqual([message])
    }
    expect(message.title).toBe(title)
  }
})
