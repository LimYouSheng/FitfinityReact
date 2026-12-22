import { expect } from '@playwright/test'
import { signatureFixture } from '../../../src/test/fixtures/signature.js'

function requestFor(data, session, id) {
  const client = data.clients.find(row => row.id === session.clientId)
  const trainer = data.trainers.find(row => row.id === session.trainerId)
  const previous = { date: session.date, from: session.from, to: session.to }
  const type = ({ 86: 'session_trainer', 87: 'trainer_availability', 88: 'fixed_weekly_schedule', 89: 'session_postpone' })[id] ?? 'session_time'
  return { type, trainerId: trainer.id,
    ...(id === 87 ? {} : { clientId: client.id }),
    ...([87, 88].includes(id) ? {} : { sessionId: session.id }),
    previous, next: { date: id === 85 ? '2026-09-04' : session.date, from: '19:00', to: '20:00' },
    previousTrainerId: trainer.id, replacementTrainerId: 't2',
    changes: [{ sessionId: session.id, before: previous, next: { scheduleState: 'open' } }],
    oldAvailability: trainer.availability, newAvailability: { ...trainer.availability, Monday: [['09:00', '12:00']] },
    oldSlots: client.fixedWeeklySchedule, newSlots: client.fixedWeeklySchedule.map(slot => ({ ...slot, from: '19:00', to: '20:00' })) }
}

export async function inbox({ id, data, open, session, page, click, field }) {
  const [kind, title, body] = ({
    79: ['client_created', 'New client and package · Amanda Lim', '12 sessions · 90 days\n02/09/2026 – 30/11/2026\nAdded by Jamie Tan (Admin)\nPackage Trainer · Marcus Tan'],
    80: ['session_corrected', 'Attendance corrected · Amanda Lim', '02/09/2026 · 18:00–19:00\nTrainer · Marcus Tan\nSession · 4\nLate / No-show changed to Completed.'],
    90: ['renewal', 'Renewal follow-up · Amanda Lim', '10 / 12 sessions used\n2 sessions remaining\nExpiry · 14/11/2026\nTrainer · Marcus Tan'],
    91: ['session', 'Session update · Amanda Lim', 'The latest session update is available.'],
    92: ['remuneration_approval', 'Remuneration approved', '16/08/2026 – 15/09/2026\n3 completed sessions\nApproved by Chau'],
    193: ['admin_operation_request', 'Content change awaiting review · Jamie Tan', 'Requested by Jamie Tan'],
  })[id] ?? ['schedule_request', ({ 86: 'Trainer change · Amanda Lim', 87: 'Availability change · Marcus Tan', 88: 'Weekly schedule change · Amanda Lim', 89: 'Postponement request · Amanda Lim' })[id] ?? 'Session time change · Amanda Lim', 'Requested by Marcus Tan']
  const request = kind === 'schedule_request' ? requestFor(data, session, id) : undefined
  const read = id === 84 || id === 89
  data.messages.push({ id: 'review', createdAt: '2026-09-02T14:25:00+08:00', title, body, kind,
    ...([79, 80, 92].includes(id) ? { actorId: id === 92 ? 'u-owner' : 'u-admin', actorName: id === 92 ? 'Chau' : 'Jamie Tan' } : {}),
    ...(id === 92 ? { recipientTrainerId: 't1', trainerId: 't1', remunerationCycle: '2026-09' } : { recipientRole: 'owner', ...(id === 90 || id === 91 ? { clientId: 'c1', trainerId: 't1', ...(id === 91 && { sessionId: 's1' }) } : {}) }),
    status: request ? 'pending' : id === 92 ? 'approved' : undefined, request, readBy: read ? { 'u-owner': {} } : {} })
  data.messages.push({ id: 'read', kind: 'session', title: 'Session reviewed', body: 'Session saved.',
    recipientRole: 'owner', createdAt: '2026-09-01T14:25:00+08:00', read: true, readBy: { 'u-owner': true } })
  await open('messages', id === 92 ? 'u-marcus' : 'u-owner')
  if (id === 80 || id === 81 || read) await page.getByRole('tab', { name: id === 80 ? 'Unread' : 'Read', exact: true }).click()
  if (id === 82 || id === 83) await click('Message filters')
  if (id === 83) await field('Message category').selectOption('approvals')
  if (id === 79 || id === 80) {
    const sentence = id === 79 ? 'Jamie Tan added Amanda Lim and assigned the 12-session package to Marcus Tan.'
      : 'Jamie Tan changed Amanda Lim’s attendance from Late / No-show to Completed.'
    const summary = page.getByText(sentence, { exact: true })
    await expect(summary).toBeVisible()
    expect(await summary.evaluate(node => node.scrollWidth <= node.clientWidth && node.scrollHeight <= node.clientHeight)).toBe(true)
  }
  if (id < 84) return
  await click('Open ' + title)
  await expect(page.getByRole('dialog', { name: title })).toBeVisible()
  if (read) await expect(page.getByRole('button', { name: 'Mark as Unread', exact: true })).toBeVisible()
  if (id === 193) await expect(page.getByRole('navigation', { name: 'Related records' })).toHaveCount(0)
  if (id === 93 || id === 94) {
    await click(id === 93 ? 'Reject Request' : 'Approve Request')
    await expect(page.getByRole('dialog', { name: id === 93 ? 'Reject request?' : 'Approve request?' })).toBeVisible()
  }
}

export async function remuneration({ id, data, page, open, click, button }) {
  const completed = data.sessions.find(row => row.status === 'completed')
  const ready = [102, 115, 116, 117].includes(id)
  const trainer = id === 113 || id === 114
  const breakdown = trainer || [101, 102, 112, 115].includes(id)
  data.sessions = ['t1', 't2'].flatMap((trainerId, index) => [20, 24, 28].map((day, i) => {
    const clientId = index === 0 ? 'c1' : 'c2'
    const pending = !ready && !index && i === 2
    return { ...completed, trainerId, clientId, id: trainerId + '-' + day, packageId: 'client-package-' + clientId,
      date: pending ? '2026-09-09' : '2026-08-' + day, from: '18:00', to: '19:00', status: pending ? 'planned' : 'completed',
      acknowledgement: pending ? null : { method: 'signature', signerName: data.clients[index].name, signature: signatureFixture, recordedAt: `2026-08-${day}T19:00:00+08:00` } }
  }))
  if (id === 99) data.sessions.push({ ...completed, id: 'prior-cycle', date: '2026-07-20' })
  delete data.remunerationEntries
  delete data.remunerationApprovals
  await open(id === 99 ? 'remuneration' : 'remuneration/2026-09' + (breakdown ? '/t1' : ''), trainer ? 'u-marcus' : 'u-owner')
  if (id === 99) {
    await expect(button('Show remuneration amounts')).toHaveCount(0)
    await expect(page.locator('[data-cycle-key] .status-badge')).toHaveText(['Current', 'Closed'])
    await expect(page.getByLabel('Pay cycles')).not.toContainText(/Completed|Remuneration|••••|\$/)
    await click('List filters')
    for (const name of ['Year', 'Month', 'Cycle status']) await expect(page.getByRole('combobox', { name, exact: true })).toBeVisible()
    return
  }
  await click('Show remuneration amounts')
  if (id === 113) return
  for (const label of breakdown ? ['Not completed', 'Completed'] : ['Not ready', 'Ready']) {
    const group = page.getByRole('button', { name: new RegExp('^' + label + ' [0-9]+ / [0-9]+$') })
    await expect(group).toHaveAttribute('aria-expanded', 'false')
    if (![100, 101].includes(id)) {
      await group.click()
      await expect(group).toHaveAttribute('aria-expanded', 'true')
    }
  }
  if (id === 102) await click('Approve Remuneration')
  if (id === 116) await expect(button('Approve All')).toBeEnabled()
  if (id === 117) await click('Approve All')
}
