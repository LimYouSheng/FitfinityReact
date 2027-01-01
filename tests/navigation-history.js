import { expect } from '@playwright/test'
import { expandFilters } from './expand-filters.js'
import { at, back, nav } from './navigation-journeys.js'
import { swipe } from './swipe-fixture.js'

async function tab(page, name) {
  const menu = page.locator('details.profile-menu')
  await expect(menu).toBeVisible()
  if (await menu.locator('summary').isVisible() && await menu.getAttribute('open') === null) await menu.locator('summary').click()
  await menu.getByRole('button', { name, exact: true }).click()
}

export async function checkPayHistory(page, role, trainer) {
  await nav(page, 'Remuneration')
  await page.getByRole('button', { name: 'View pay cycle 2020-09', exact: true }).click()
  await page.getByRole('button', { name: 'Show remuneration amounts', exact: true }).click()
  const ready = page.getByRole('button', { name: /^Ready [0-9]+ \/ [0-9]+$/ })
  if (role === 'owner') {
    await ready.click()
    await page.getByRole('button', { name: 'View remuneration for ' + trainer.name, exact: true }).click()
  } else await expect(page.getByRole('table', { name: 'Trainer remuneration' })).toHaveCount(0)
  const breakdownRoute = role === 'owner' ? 'remuneration/2020-09/' + trainer.id : 'remuneration/2020-09'
  const parentRoute = role === 'owner' ? 'remuneration/2020-09' : 'remuneration'
  await expect(page.getByRole('button', { name: 'Back to Pay Cycle', exact: true })).toHaveCount(0)
  const completed = page.getByRole('button', { name: 'Completed 22 / 22', exact: true })
  await completed.click()
  await expect(page.locator('.remuneration-session')).toHaveCount(22)
  await expect(page.getByLabel('List pages')).toHaveCount(0)
  const first = await page.locator('.remuneration-session').first().getAttribute('data-session-id')
  expect(first).toBeTruthy()
  await page.locator('.remuneration-session').first().getByRole('button').click()
  await at(page, `sessions/${first}`)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Session Overview' })).toBeVisible()
  await page.goBack(); await at(page, breakdownRoute)
  await expect(completed).toHaveAttribute('aria-expanded', 'true')
  await expect(page.locator('.remuneration-session').first()).toHaveAttribute('data-session-id', first)
  await expect(page.getByRole('button', { name: 'Hide remuneration amounts', exact: true })).toBeVisible()
  await back(page).click(); await at(page, parentRoute)
  if (role === 'owner') await expect(page.locator('.remuneration-cycle-caption')).toContainText('16/08/2020')
  else await expect(page.getByLabel('Pay cycles', { exact: true })).toBeVisible()
  if (role === 'owner') await expect(ready).toHaveAttribute('aria-expanded', 'true')
  await page.goForward(); await at(page, breakdownRoute)
  await expect(completed).toHaveAttribute('aria-expanded', 'true')
  await swipe(page); await at(page, parentRoute)
}

export async function checkClientHistory(page, client, refresh) {
  await nav(page, 'Clients')
  await expandFilters(page)
  const search = page.getByLabel('Search client', { exact: true })
  await search.fill(client.query)
  await search.press('Tab')
  await page.getByRole('button', { name: 'View ' + client.name, exact: true }).click()
  await tab(page, 'Session History')
  await page.getByRole('button', { name: 'Next', exact: true }).click()
  await expect(page.getByLabel('List pages')).toContainText('Page 2 of 3')
  await page.getByLabel('Session History', { exact: true }).getByRole('button', { name: 'View', exact: true }).first().click()
  await expect(page.getByRole('heading', { name: 'Session Overview' })).toBeVisible()
  await expect(page.locator('.session-overview-panel')).toContainText(client.name)
  await swipe(page, '.portal-main', async () => {
    await refresh()
    await expect(page.locator('.portal-main')).toContainText(client.refreshed)
  })
  await at(page, 'clients/' + client.id)
  await expect(page.getByLabel('List pages')).toContainText('Page 2 of 3')
  await swipe(page); await at(page, 'clients')
  await expect(page.getByLabel('Search client', { exact: true })).toHaveValue(client.query)
}

export async function checkAssignedClient(page, trainer, client) {
  await nav(page, 'Trainers')
  await expandFilters(page)
  await page.getByLabel('Search trainer', { exact: true }).fill(trainer.name)
  await page.getByLabel('Search trainer', { exact: true }).press('Tab')
  await page.getByRole('button', { name: 'View ' + trainer.name, exact: true }).click()
  await tab(page, 'Assigned Clients')
  await expandFilters(page)
  await page.getByLabel('Search assigned clients').fill(client.query)
  await page.getByLabel('Assigned client list').getByRole('button', { name: 'View ' + client.name, exact: true }).click()
  await at(page, 'clients/' + client.id)
  await expect(page.getByRole('heading', { name: client.name, exact: true })).toBeVisible()
  await swipe(page); await at(page, 'trainers/' + trainer.id)
  await expect(page.getByLabel('Search assigned clients')).toHaveValue(client.query)
  await swipe(page); await at(page, 'trainers')
}

export async function checkRenewalReturn(page, title) {
  await expandFilters(page, 'Calendar filters')
  await page.getByRole('button', { name: 'Monthly', exact: true }).click()
  const month = page.getByLabel('Calendar month', { exact: true })
  const initial = await month.inputValue()
  // The calendar's year boundary disables Next in December.
  const direction = initial.endsWith('-12-01') ? 'Previous' : 'Next'
  await page.getByRole('button', { name: direction + ' calendar period', exact: true }).click()
  await expect(month).not.toHaveValue(initial)
  const period = await page.locator('.calendar-range option:checked').textContent()
  await page.getByRole('button', { name: 'View All Renewals', exact: true }).click()
  await at(page, 'messages/renewals')
  const message = page.locator('.message-title-button').first()
  if (title) await expect(message).toHaveAccessibleName('Open ' + title)
  await message.click()
  await expect(page.locator('.message-detail-modal')).toBeVisible()
  await swipe(page, '.message-detail-modal')
  await expect(page.locator('.message-detail-modal')).toHaveCount(0)
  await at(page, 'messages/renewals')
  await swipe(page); await at(page, 'dashboard')
  await expandFilters(page, 'Calendar filters')
  await expect(page.locator('.calendar-range option:checked')).toHaveText(period)
  await expect(page.getByRole('button', { name: 'Monthly', exact: true })).toHaveAttribute('aria-pressed', 'true')
}

export async function checkCalendarReturn(page, date, booking) {
  const day = page.getByRole('button', { name: 'Show sessions for ' + date, exact: true })
  await day.click()
  await expect(page.getByRole('dialog', { name: 'Calendar sessions' })).toBeVisible()
  await swipe(page, '.calendar-day-dialog'); await at(page, 'dashboard')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await day.click()
  const events = page.getByRole('dialog', { name: 'Calendar sessions' }).locator('.calendar-event')
  await (booking ? events.filter({ hasText: booking.name }) : events.first()).click()
  if (booking) await at(page, 'sessions/' + booking.id)
  await expect(page.getByRole('heading', { name: 'Session Overview' })).toBeVisible()
  await swipe(page); await at(page, 'dashboard')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(day).toBeVisible()
}
