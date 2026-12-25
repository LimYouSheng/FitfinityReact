import { expect, it } from 'vitest'
import { messageForUser } from '../../app/messageInbox.js'
import { messageCopy } from './messageCopy.js'

const owner = { id: 'o', role: 'owner' }
const admin = { id: 'a', role: 'admin' }
const trainer = { id: 't', role: 'trainer', trainerId: 't1' }
const slot = '28/12/2026 · 14:00–15:00'
function receipt(kind, title, body, user = admin, extra = {}) {
  const saved = { kind, title, body, actorName: 'Chau', actorId: 'o', ...extra }
  return messageCopy(messageForUser(saved, user), user)
}

it('keeps the sign-off number in correction details without repeating the attendance change', () => {
  const title = 'Attendance corrected · Amanda Lim'
  const details = slot + '\nTrainer · Marcus Tan'
  const correction = number => receipt('session_corrected', title, details + number + '\nLate / No-show changed to Completed.')
  const numbered = correction('\nSession · 4')
  expect(numbered.sentence).toBe('Chau changed Amanda Lim’s attendance from Late / No-show to Completed.')
  expect(numbered.details).toBe(details + '\nSession · 4')
  expect(correction('').details).toBe(details)
})

it.each([
  ['session_update', 'Session details saved: Amanda Lim', slot + ' → 28/12/2026 · 16:00–17:00',
    'Chau moved Amanda Lim’s session from 14:00 to 16:00 on 28/12/2026.'],
  ['session_update', 'Session details saved: Amanda Lim', 'Open → ' + slot,
    'Chau scheduled Amanda Lim’s session for 28/12/2026 at 14:00.'],
  ['session_update', 'Session details saved: Amanda Lim', slot + ' → 29/12/2026 · 14:00–15:00',
    'Chau moved Amanda Lim’s session from 28/12/2026 at 14:00 to 29/12/2026 at 14:00.'],
  ['session_update', 'Session postponed · Amanda Lim', slot + ' → Open',
    'Chau postponed Amanda Lim’s session without setting a new date.'],
  ['session_completed', 'Session completed · Amanda Lim', slot + '\nTrainer · Marcus Tan\nSession · 4',
    'Chau completed session 4 for Amanda Lim.'],
  ['session_completed', 'Session completed · Amanda Lim', slot + '\nTrainer · Marcus Tan',
    'Chau completed Amanda Lim’s session.'],
  ['session_no_show', 'Late / No-show · Amanda Lim', slot,
    'Chau marked Amanda Lim’s session as Late / No-show.'],
  ['session_corrected', 'Attendance corrected · Amanda Lim', slot,
    'Chau changed Amanda Lim’s attendance from Late / No-show to Completed.'],
  ['session_plan', 'Exercise plan updated · Amanda Lim', slot + '\n1 → 3 exercises\nAdded · A\nAdded · B',
    'Chau added 2 exercises to Amanda Lim’s exercise plan for 28/12/2026.'],
  ['session_plan', 'Exercise plan cleared · Amanda Lim', 'Open\n1 → 0 exercises\nRemoved · Squat',
    'Chau cleared Amanda Lim’s exercise plan.'],
  ['client_details', 'Client details saved: Amanda Lim', 'Changed · phone, email\nUpdated by Chau',
    'Chau updated Amanda Lim’s phone number and email.'],
  ['schedule_update', 'Weekly schedule updated · Amanda Lim', '3 sessions moved.\nUpdated by Chau',
    'Chau updated Amanda Lim’s weekly schedule and moved 3 sessions.'],
  ['health_update', 'Health form completed · Lifestyle · Amanda Lim', 'Updated by Chau',
    'Chau completed a health form for Amanda Lim.'],
  ['package_updated', 'Package session deletion undone', 'Package reactivated.\nRestored by Chau · 3 upcoming sessions.',
    'Chau restored 3 upcoming sessions and reactivated the package.'],
  ['admin_permissions', 'Permissions updated', 'Your permissions have changed.\nManage Client Packages · Disabled\nUpdated by Chau',
    'Chau removed your permission to manage client packages.'],
])('describes %s %s using the facts at the time of the change (%#)', (kind, title, body, expected) => {
  expect(receipt(kind, title, body).sentence).toBe(expected)
})

it('distinguishes buyer, reader and package trainer, including a one-session purchase', () => {
  const saved = user => receipt('package_added', 'Package added · Amanda Lim',
    '1 session · 7 days\n28/12/2026 – 03/01/2027\nAdded by Chau (Owner)\nPackage Trainer · Marcus Tan', user)
  expect(saved(owner).sentence).toBe('You added a 1-session package for Amanda Lim and assigned it to Marcus Tan.')
  expect(saved(admin).sentence).toBe('Chau added a 1-session package for Amanda Lim and assigned it to Marcus Tan.')
  expect(saved(trainer).sentence).toBe('Chau added a 1-session package for Amanda Lim and assigned it to you.')
  expect(saved(trainer).details).toBe('Validity · 28/12/2026 – 03/01/2027')
})

it('keeps outgoing receipts private and describes each incoming transfer to its recipient', () => {
  const data = { trainerId: 't2', clientId: 'client' }
  for (const kind of ['client_assignment', 'package_updated']) {
    const result = receipt(kind, 'Trainer reassigned · Amanda Lim', 'Marcus Tan → Daniel Lee', trainer, data)
    expect(JSON.stringify(result)).not.toMatch(/Amanda|Marcus|Daniel/)
    expect(result.sentence).toBeTruthy()
  }
  expect(receipt('session_transfer', 'Session reassigned · Amanda Lim', slot + '\nDaniel Lee → Marcus Tan', trainer))
    .toEqual({ heading: 'Session assigned', sentence: 'Chau reassigned Amanda Lim’s session to you.', details: slot })
})

it('keeps role-specific personal instructions and all changed flags without exposing a rate', () => {
  const flags = 'Manage Client Packages · Enabled\nUpdated by Chau'
  expect(receipt('trainer_permissions', 'Permissions updated · Marcus Tan', flags, trainer).sentence)
    .toBe('Chau granted you permission to manage client packages.')
  const many = receipt('trainer_permissions', 'Permissions updated · Marcus Tan', 'Manage Health Forms · Disabled\n' + flags, owner)
  expect(many.sentence).toBe('You updated 2 permissions for Marcus Tan.')
  expect(many.details).toBe('Manage Health Forms · Disabled\nManage Client Packages · Enabled')
  expect(receipt('remuneration_approval', 'Remuneration approved', '16/11/2026 – 15/12/2026\n3 completed sessions\nApproved by Chau', trainer))
    .toEqual({ heading: 'Remuneration approved', sentence: 'Chau approved your remuneration for 16/11/2026 – 15/12/2026.', details: '3 completed sessions' })
})

it('does not guess an actor, expose an internal request identifier or discard unknown receipt data', () => {
  const unknown = { title: 'Change', kind: 'legacy', body: 'Request 123.\nAwaiting review' }
  expect(messageCopy(unknown, owner)).toEqual({ heading: 'Change', details: unknown.body, sentence: '' })
})

it('shows the package Trainer who took over and when, without telling them they are the incoming Trainer', () => {
  const data = { trainerId: 't3', clientId: 'client' }
  const change = slot + ' → 29/12/2026 · 14:00–15:00'
  const copy = receipt('session_transfer', 'Session reassigned · Amanda Lim',
    '29/12/2026 · 14:00–15:00\nRachel Ong → Daniel Lee\n' + change, trainer, data)
  expect(copy).toEqual({ heading: 'Session reassigned',
    sentence: 'Chau reassigned Amanda Lim’s session to Daniel Lee and rescheduled it.',
    details: 'Rachel Ong → Daniel Lee\n' + change })
})
