import { checkContentAndUnknownPage, checkOwnerProfileHistory, checkTrainerProfileScope } from './staff-navigation.js'
import { test, selectDemoIdentity } from './fixtures.js'

test('M4 owner profile uses stored account details and preserves native Back', async ({ page }) => {
  await page.goto('/#/clients')
  await checkOwnerProfileHistory(page, 'Chau')
})

test('M4 content is available, unknown routes are explicit and owner profile is scoped', async ({ page }) => {
  await page.goto('/#/content')
  await checkContentAndUnknownPage(page)
  await selectDemoIdentity(page, 'u-marcus')
  await checkTrainerProfileScope(page, 'Marcus Tan', 'Marcus Tan', 'This profile is available to the owner.')
})
