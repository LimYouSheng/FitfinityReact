import { checkClientFields, checkClientLeave, checkClientShortcut, checkRestrictedTrainer } from '../tests/client-onboarding.js'
import { checkClientLayout, checkClientScroll } from '../tests/client-form-layout.js'
import { mockPhysicalOrientation } from '../tests/physical-orientation.js'
import { checkWithoutSaving } from './client-draft.js'
import { expect, test } from './fixtures.js'

test('Owner checks client required fields, package date and missing availability before matching', async ({ page }) => {
  await checkWithoutSaving(page, 'owner', async ({ availableFrom }) => {
    await page.goto('/#/clients/new')
    await checkClientFields(page, availableFrom)
  })
})

test('Client fields, birthday calendar and time controls fit through rotation and installed tablet portrait', async ({ page, isMobile }) => {
  if (isMobile) await mockPhysicalOrientation(page)
  await checkWithoutSaving(page, 'owner', async ({ availableFrom }) => {
    await page.goto('/#/clients/new')
    await checkClientLayout(page, isMobile, availableFrom)
  })
})

test('Client creation scrolls both ways in a short viewport without changing styles', async ({ page, browserName, isMobile }) => {
  if (isMobile) await mockPhysicalOrientation(page)
  await checkWithoutSaving(page, 'owner', () => checkClientScroll(page, browserName, isMobile))
})

test('Client creation keeps entered details on Stay and returns to Clients on Leave', async ({ page, hasTouch }) => {
  await checkWithoutSaving(page, 'owner', async () => {
    await page.goto('/#/clients')
    await page.getByRole('button', { name: 'Add Client', exact: true }).click()
    await checkClientLeave(page, hasTouch)
  })
})

test('Owner opens Add Client from the dashboard and closes back to the same greeting', async ({ page }) => {
  await checkWithoutSaving(page, 'owner', ({ name }) => checkClientShortcut(page, name))
})

test('Trainer without client creation has no dashboard shortcut or Add Trainer route', async ({ page }) => {
  await checkWithoutSaving(page, 'trainer', async ({ name, directory }) => {
    expect(directory.trainers).toMatchObject([{ status: 'active', can_add_client: false }])
    await checkRestrictedTrainer(page, name)
    await expect(page.getByRole('heading', { name: 'Page unavailable', exact: true })).toBeVisible()
    await expect(page.getByRole('form', { name: 'Trainer creation', exact: true })).toHaveCount(0)
  })
})
