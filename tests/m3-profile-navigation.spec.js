import { expectAssignedFrequencies, expectProfileTabs } from './profile-tabs.js'
import { expandFilters } from './expand-filters.js'
import { expect, openNavigation, switchToTrainer, test } from './navigation-api-fixture.js'

async function selectSection(page, label) {
  const menu = page.locator('.profile-menu')
  await expect(menu).toBeVisible()
  const summary = menu.locator('summary')
  const collapsedLayout = await summary.isVisible()
  if (collapsedLayout) await summary.click()
  await menu.getByRole('button', { name: label, exact: true }).click()
  await expect(summary).toHaveText(label)
  await expect(menu.locator('button[aria-current="true"]')).toHaveText(label)
  if (collapsedLayout) {
    await expect(menu).not.toHaveAttribute('open')
    const bounds = await summary.boundingBox()
    expect(bounds.x).toBeGreaterThanOrEqual(0)
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(page.viewportSize().width)
  }
}

test('M3 client profile menu names the active section and respects cancelled edits', async ({ page, staffApi }) => {
  await openNavigation(page, staffApi)
  const [client] = staffApi.state.directory.clients
  const original = structuredClone(client)
  await page.goto(staffApi.origin + '/#/clients/' + client.id)
  await expect(page.locator('.profile-menu summary')).toHaveText('Overview')
  await expectProfileTabs(page, 'ownerViewingClient')
  for (const label of ['Health & Assessments', 'Package', 'Session History', 'Upcoming Sessions', 'Progress', 'Overview']) {
    await selectSection(page, label)
  }
  const information = page.locator('.panel').filter({ has: page.getByRole('heading', { name: 'General Information', exact: true }) })
  await information.getByRole('button', { name: 'Edit', exact: true }).click()
  await expect(page.locator('.content')).toHaveClass(/edit-active/)
  const save = information.getByRole('button', { name: 'Save', exact: true })
  const email = information.getByLabel('Client email', { exact: true })
  await expect(save).toBeDisabled()
  await expect(email).toHaveValue(original.people[0].email)
  await email.fill('updated-client@example.test')
  await expect(save).toBeEnabled()
  const summary = page.locator('.profile-menu summary')
  await page.getByRole('button', { name: 'Back', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Leave without saving?', exact: true })
  await expect(dialog).toBeVisible()
  await expect(summary).toHaveText('Overview')
  await dialog.getByRole('button', { name: 'Stay', exact: true }).click()
  await expect(email).toHaveValue('updated-client@example.test')
  await expect(information.getByRole('button', { name: 'Save', exact: true })).toBeVisible()
  await expect(summary).toHaveText('Overview')
  await information.getByRole('button', { name: 'Cancel', exact: true }).click()
  await selectSection(page, 'Package')
  expect(staffApi.state.mutations.filter(row => row.path.endsWith('/personal-details'))).toHaveLength(0)
  expect(staffApi.state.directory.clients[0]).toEqual(original)
})

test('M3 owner trainer menu reflects each selection and retains Assigned Clients', async ({ page, staffApi }) => {
  await openNavigation(page, staffApi)
  await page.goto(staffApi.origin + '/#/trainers/' + staffApi.state.directory.trainers[0].id)
  await expectProfileTabs(page, 'ownerViewingTrainer')
  for (const label of ['Permissions', 'Availability', 'Assigned Clients', 'Overview']) {
    await selectSection(page, label)
    if (label === 'Assigned Clients') {
      await expect(page.getByLabel('Assigned client list')).toContainText('API Client')
      await expectAssignedFrequencies(page)
    }
  }
})

test('M3 trainer uses Clients and the profile menu reflects the remaining sections', async ({ page, staffApi }) => {
  await openNavigation(page, staffApi)
  await switchToTrainer(page, staffApi)
  await expect(page.getByRole('heading', { name: 'Welcome back, API Trainer', exact: true })).toBeVisible()
  await page.evaluate(() => { location.hash = '#/my-profile' })
  await expect(page.getByRole('heading', { name: 'API Trainer', exact: true })).toBeVisible()
  await expect(page.locator('.profile-menu button').filter({ hasText: 'Assigned Clients' })).toHaveCount(0)
  await expectProfileTabs(page, 'trainerSelf')
  for (const label of ['Permissions', 'Availability', 'Overview']) await selectSection(page, label)
  await page.evaluate(() => { location.hash = '#/clients' })
  await expect(page.getByRole('heading', { name: 'Clients', exact: true })).toBeVisible()
  await expandFilters(page)
  await page.getByLabel('Search client', { exact: true }).fill('API Client')
  await expect(page.getByLabel('Client list').getByText('API Client', { exact: true })).toBeVisible()
  await page.getByLabel('Filter clients by type').selectOption('Individual')
  await expect(page.getByLabel('Filter clients by type').locator('option:checked')).toHaveText('Individual')
  await expect(page.getByLabel('Client list').getByText('API Client', { exact: true })).toBeVisible()
})
