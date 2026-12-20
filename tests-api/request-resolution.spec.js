import { apiRequest, test, expect, signIn, read, post, account, freshContext } from './fixtures.js'

// New submissions must be denied without an approval side effect, even on a stale device.
for (const [purpose, kind] of [
  ['resolveavailability', 'trainer_availability'], ['resolveweekly', 'fixed_weekly_schedule'],
  ['resolvepostpone', 'session_postpone'], ['resolvestale', 'trainer_availability'],
  ['resolveloss', 'session_postpone'],
]) test(purpose + ' blocks ' + kind + ' without changing any booking or sending a request', async ({ page, browser }, info) => {
  await signIn(page, 'trainer', `${info.project.name}-${purpose}@example.test`)
  const directory = await read(page, '/api/directory')
  expect(directory.clients.map(c => c.name)).toEqual([`${info.project.name} ${purpose}`])
  const client = directory.clients[0], trainer = directory.trainers.find(t => t.id === client.trainer_id)
  const sessions = (await read(page, '/api/session-calendar')).sessions
  expect(sessions.every(s => s.clientId === client.id)).toBe(true)
  const context = await freshContext(browser, page)
  try {
    const staff = await context.newPage()
    await signIn(staff, 'owner', account(purpose))
    const original = (await read(staff, '/api/session-calendar')).sessions.filter(row => row.clientId === client.id)
    const messages = await read(staff, '/api/messages')
    const path = kind === 'fixed_weekly_schedule'
      ? '/api/clients/' + client.id + '/weekly-schedule-review'
      : '/api/sessions/' + sessions[0].id + '/postponement-review'
    const attempt = () => kind === 'trainer_availability'
      ? post(page, '/api/trainers/' + trainer.id + '/availability', { expectedVersion: trainer.version, slots: [{ weekday: 1, startsAt: '09:00', endsAt: '12:00' }] })
      : apiRequest(page, 'GET', path)
    expect((await attempt()).status()).toBe(403)
    await page.reload()
    expect((await attempt()).status()).toBe(403)
    expect((await read(page, '/api/directory')).trainers.find(row => row.id === trainer.id).availability).toEqual(trainer.availability)
    expect((await read(staff, '/api/session-calendar')).sessions.filter(row => row.clientId === client.id)).toEqual(original)
    const related = rows => rows.filter(row => row.clientId === client.id && row.request)
    expect(related(await read(staff, '/api/messages'))).toEqual(related(messages))
    expect((await read(page, '/api/session-calendar')).sessions).toEqual(sessions)
  } finally { await context.close() }
})
