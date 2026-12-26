import { apiRequest, fetchRoute, test, expect, signIn, read, post, account, freshContext } from './fixtures.js'

async function openPackage(page, info, purpose) {
  await signIn(page, 'owner', account(purpose), '/#/clients')
  const directory = await read(page, '/api/directory')
  const client = directory.clients.find(row => row.name === `${info.project.name} ${purpose}`)
  expect(client).toBeDefined()
  await page.goto(`/#/clients/${client.id}`)
  const menu = page.locator('details.profile-menu')
  await expect(menu).toBeVisible()
  if (await menu.locator('summary').isVisible() && await menu.getAttribute('open') === null) await menu.locator('summary').click()
  await menu.getByRole('button', { name: 'Package', exact: true }).click()
  return client
}

test('package deactivation, deletion and Messages Undo persist after fresh login', async ({ page, browser }, info) => {
  const client = await openPackage(page, info, 'packagedelete')
  const original = (await read(page, '/api/session-calendar')).sessions.filter(row => row.clientId === client.id)
  expect(original).toHaveLength(2)
  await page.getByRole('button', { name: 'Deactivate Package', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Deactivate Package', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Delete Upcoming Sessions', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Delete Upcoming Sessions', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Delete Sessions', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.reload()
  expect((await read(page, '/api/session-calendar')).sessions.filter(row => row.clientId === client.id)).toEqual([])
  const messages = await read(page, '/api/messages')
  const notice = messages.find(row => row.clientId === client.id && row.undo?.kind === 'package_deletion')
  expect(notice.undo.count).toBe(2)
  await page.goto('/#/messages')
  await page.getByRole('button', { name: `Open ${notice.title}`, exact: true }).click()
  await page.getByRole('button', { name: `Undo ${notice.title}`, exact: true }).click()
  await page.getByRole('dialog', { name: 'Undo session change?', exact: true }).getByRole('button', { name: 'Confirm', exact: true }).click()
  await expect(page.getByRole('dialog', { name: notice.title, exact: true }).getByText('Undone', { exact: true })).toBeVisible()
  const context = await freshContext(browser, page)
  try {
    const fresh = await context.newPage()
    await signIn(fresh, 'owner', account('packagedelete'), `/#/clients/${client.id}`)
    await expect(fresh.getByRole('heading', { name: client.name, exact: true })).toBeVisible()
    const restored = (await read(fresh, '/api/session-calendar')).sessions.filter(row => row.clientId === client.id)
    expect(restored.map(row => row.id).sort()).toEqual(original.map(row => row.id).sort())
    const saved = (await read(fresh, '/api/directory')).clients.find(row => row.id === client.id)
    expect(saved.purchases[0].status).toBe('inactive')
    expect(saved.purchases[0].used).toBe(client.purchases[0].used)
  } finally { await context.close() }
})

test('lost package deactivation response recovers the original write without resubmission', async ({ page }, info) => {
  const client = await openPackage(page, info, 'packageloss')
  let writes = 0
  let release
  const held = new Promise(resolve => { release = resolve })
  await page.route('**/api/package-actions/*', async route => {
    await held
    await route.continue()
  })
  const checking = page.waitForRequest(request => request.method() === 'GET' && request.url().includes('/api/package-actions/'))
  await page.route('**/api/clients/*/purchases/*/actions', async route => {
    writes++
    const response = await fetchRoute(route)
    expect(response.status()).toBe(200)
    await route.abort('failed')
  })
  await page.getByRole('button', { name: 'Deactivate Package', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('checkbox').check()
  await dialog.getByRole('button', { name: 'Deactivate Package', exact: true }).click()
  try {
    await checking
    await expect(dialog.getByRole('checkbox')).toBeDisabled()
    await expect(dialog.getByRole('button', { name: 'Deactivating' })).toBeDisabled()
    await expect(dialog.getByRole('button', { name: /Check|Retry/ })).toHaveCount(0)
  } finally { release() }
  await expect(dialog).toHaveCount(0)
  expect(writes).toBe(1)
  await page.reload()
  expect((await read(page, '/api/session-calendar')).sessions.filter(row => row.clientId === client.id)).toEqual([])
  expect((await read(page, '/api/directory')).clients.find(row => row.id === client.id).purchases[0].status).toBe('inactive')
})

test('Owner revocation during Trainer confirmation removes access without replaying a package change', async ({ page: owner, browser }, info) => {
  const client = await openPackage(owner, info, 'packagerevoke')
  const access = async managePackages => {
    const current = (await read(owner, '/api/directory')).trainers.find(row => row.id === client.trainer_id)
    const approvalNeeded = {
      availability: current.approve_availability, sessionTime: current.approve_session_time,
      trainerReassignment: current.approve_session_trainer, fixedWeeklySchedule: current.approve_weekly_schedule,
      addClient: current.can_add_client, managePackages,
    }
    expect((await post(owner, `/api/trainers/${current.id}/approvals`, { expectedVersion: current.version, approvalNeeded })).status()).toBe(200)
  }
  await access(true)
  const context = await freshContext(browser, owner)
  try {
    const page = await context.newPage()
    await signIn(page, 'trainer', `${info.project.name}-packagerevoke@example.test`)
    const open = async () => {
      await page.goto(`/#/clients/${client.id}`)
      const menu = page.locator('details.profile-menu')
      await expect(page.getByRole('heading', { name: client.name, exact: true })).toBeVisible()
      if (await menu.locator('summary').isVisible() && await menu.getAttribute('open') === null) await menu.locator('summary').click()
      await menu.getByRole('button', { name: 'Package', exact: true }).click()
    }
    await open()
    const deactivate = page.getByRole('button', { name: 'Deactivate Package', exact: true })
    await deactivate.click()
    const submit = page.getByRole('dialog').getByRole('button', { name: 'Deactivate Package', exact: true })
    await expect(submit).toBeEnabled()
    await access(false)
    const writes = []
    page.on('request', req => { if (req.method() === 'POST' && req.url().endsWith('/actions')) writes.push(req.url()) })
    const checked = page.waitForResponse(r => r.url().endsWith('/api/portal/context') && r.ok())
    await submit.click()
    await checked
    await expect(page.getByRole('alert')).toContainText('Manage Client Packages')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page.getByRole('heading', { name: client.name, exact: true })).toBeVisible()
    await expect(deactivate).toHaveCount(0)
    await page.goto('/#/clients')
    await open()
    await expect(deactivate).toHaveCount(0)
    expect(writes).toHaveLength(1)
    expect((await read(page, '/api/directory')).clients.find(row => row.id === client.id).purchases[0].status).toBe('active')
  } finally { await context.close() }
})

test('stale package confirmation cannot delete bookings and Trainer cannot invoke the action', async ({ page, browser }, info) => {
  const client = await openPackage(page, info, 'packagestale')
  const directory = await read(page, '/api/directory')
  const foreign = directory.clients.find(row => row.id !== client.id && row.purchases.length)
  expect(foreign).toBeDefined()
  const before = (await read(page, '/api/session-calendar')).sessions.filter(row => row.clientId === foreign.id)
  const path = `/api/clients/${client.id}/purchases/${client.purchases[0].id}`
  await page.getByRole('button', { name: 'Deactivate Package', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('checkbox').check()
  const review = await read(page, `${path}/action-review?operation=deactivate`)
  expect((await post(page, `${path}/actions`, { operation: 'deactivate', expected: review.expected, deleteUpcomingSessions: false })).status()).toBe(200)
  const conflict = page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === `${path}/actions`)
  await dialog.getByRole('button', { name: 'Deactivate Package', exact: true }).click()
  const rejected = await conflict
  expect(rejected.status()).toBe(409)
  expect(rejected.request().postDataJSON()).toEqual({ operation: 'deactivate', expected: review.expected, deleteUpcomingSessions: true })
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('alert')).toHaveText('The client changed and your edits weren’t saved — review the latest details before trying again.')
  expect((await read(page, '/api/session-calendar')).sessions.filter(row => row.clientId === client.id)).toHaveLength(2)
  expect((await read(page, '/api/session-calendar')).sessions.filter(row => row.clientId === foreign.id)).toEqual(before)
  expect((await apiRequest(page, 'GET', `/api/clients/${foreign.id}/purchases/${client.purchases[0].id}/action-review?operation=deactivate`)).status()).toBe(404)
  const context = await freshContext(browser, page)
  try {
    const trainer = await context.newPage()
    await signIn(trainer, 'trainer', `${info.project.name}-packagestale@example.test`)
    expect((await apiRequest(trainer, 'GET', `${path}/action-review?operation=deactivate`)).status()).toBe(403)
    expect((await post(trainer, `${path}/actions`, { operation: 'deactivate', expected: review.expected, deleteUpcomingSessions: true })).status()).toBe(403)
  } finally { await context.close() }
})
