import { account, expect, read, signIn, test } from './fixtures.js'

// Preserve the original form and device checks while verifying both the attempted
// writes and the records visible to the signed-in user.
export async function checkWithoutSaving(page, role, interact, scope = 'onboarding') {
  const trainer = role === 'trainer'
  const name = trainer ? test.info().project.name + ' navhistory' : scope + ' owner'
  const email = trainer ? test.info().project.name + '-navhistory@example.test' : account(scope)
  const errors = [], attempts = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('request', request => {
    const path = new URL(request.url()).pathname
    if (request.method() === 'POST' && ['/api/clients', '/api/staff/trainers'].includes(path)) attempts.push(path)
  })
  await signIn(page, role, email)
  const before = await read(page, '/api/directory')
  const calendar = await read(page, '/api/session-calendar')
  const start = new Date(before.businessDate + 'T00:00:00Z')
  start.setUTCDate(start.getUTCDate() + 7)
  await interact({ name, directory: before, availableFrom: start.toISOString().slice(0, 10) })
  const after = await read(page, '/api/directory')
  expect(after.viewerId).toBe(before.viewerId)
  expect(after.clients).toEqual(before.clients)
  expect(after.trainers).toEqual(before.trainers)
  expect(after.packages).toEqual(before.packages)
  expect((await read(page, '/api/session-calendar')).sessions).toEqual(calendar.sessions)
  expect(attempts).toEqual([])
  expect(errors).toEqual([])
}
