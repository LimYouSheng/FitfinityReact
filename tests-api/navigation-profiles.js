import { expandFilters } from '../tests/expand-filters.js'
import { expectAssignedFrequencies, expectProfileTabs } from '../tests/profile-tabs.js'
import { expect, profileAction, read } from './fixtures.js'
import { at, back, nav } from './navigation-journeys.js'

async function selectSection(page, label) {
  const menu = page.locator('details.profile-menu')
  await expect(menu).toBeVisible()
  const summary = menu.locator('summary')
  const collapsed = await summary.isVisible()
  await profileAction(page, label)
  await expect(summary).toHaveText(label)
  await expect(menu.locator('button[aria-current="true"]')).toHaveText(label)
  if (collapsed) {
    await expect(menu).not.toHaveAttribute('open')
    await expect(summary).toBeVisible()
    const bounds = await summary.boundingBox()
    expect(bounds.x).toBeGreaterThanOrEqual(0)
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(page.viewportSize().width)
  }
}

async function openProfile(page, section, field, record) {
  await nav(page, section)
  await expandFilters(page)
  const search = page.getByLabel(field, { exact: true })
  await search.fill(record.name)
  await search.press('Tab')
  await page.getByRole('button', { name: 'View ' + record.name, exact: true }).click()
  await at(page, section.toLowerCase() + '/' + record.id)
  await expect(page.getByRole('heading', { name: record.name, exact: true })).toBeVisible()
}

export async function checkClientProfile(page, client) {
  await openProfile(page, 'Clients', 'Search client', client)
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
  const [person] = client.people
  await expect(email).toHaveValue(person.email)
  await expect(save).toBeDisabled()
  const draft = 'updated-client@example.test'
  await email.fill(draft)
  await expect(save).toBeEnabled()
  await back(page).click()
  const dialog = page.getByRole('dialog', { name: 'Leave without saving?', exact: true })
  await expect(dialog).toBeVisible()
  const summary = page.locator('.profile-menu summary')
  await expect(summary).toHaveText('Overview')
  await dialog.getByRole('button', { name: 'Stay', exact: true }).click()
  await expect(email).toHaveValue(draft)
  await expect(save).toBeVisible()
  await expect(summary).toHaveText('Overview')
  await information.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(email).toHaveCount(0)
  await selectSection(page, 'Package')
  // Compare the same directory projection as the initial read. The client
  // summary has versions but deliberately omits contact details.
  const { clients } = await read(page, '/api/directory')
  const saved = clients.find(row => row.id === client.id)
  expect(saved).toMatchObject({
    id: client.id, version: client.version,
    people: [{ id: person.id, email: person.email, version: person.version }],
  })
}

export async function checkTrainerProfile(page, trainer, client) {
  await openProfile(page, 'Trainers', 'Search trainer', trainer)
  await expectProfileTabs(page, 'ownerViewingTrainer')
  for (const label of ['Permissions', 'Availability', 'Assigned Clients', 'Overview']) {
    await selectSection(page, label)
    if (label === 'Assigned Clients') {
      const assigned = page.getByLabel('Assigned client list')
      await expect(assigned).toContainText(client.name)
      await expect(assigned.getByRole('button', { name: 'View ' + client.name, exact: true })).toBeVisible()
      await expectAssignedFrequencies(page)
    }
  }
}

export async function checkOwnProfile(page, trainer, client) {
  await nav(page, 'Profile')
  await at(page, 'my-profile')
  await expect(page.getByRole('heading', { name: trainer.name, exact: true })).toBeVisible()
  await expect(page.locator('.profile-menu button').filter({ hasText: 'Assigned Clients' })).toHaveCount(0)
  await expectProfileTabs(page, 'trainerSelf')
  for (const label of ['Permissions', 'Availability', 'Overview']) await selectSection(page, label)
  await nav(page, 'Clients')
  await at(page, 'clients')
  await expect(page.getByRole('heading', { name: 'Clients', exact: true })).toBeVisible()
  await expandFilters(page)
  await page.getByLabel('Search client', { exact: true }).fill(client.name)
  const row = page.getByLabel('Client list').getByText(client.name, { exact: true })
  await expect(row).toBeVisible()
  const kind = page.getByLabel('Filter clients by type')
  await kind.selectOption('Individual')
  await expect(kind.locator('option:checked')).toHaveText('Individual')
  await expect(row).toBeVisible()
}
