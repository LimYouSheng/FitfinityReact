import { checkContentAndUnknownPage, checkOwnerProfileHistory, checkTrainerProfileScope } from './staff-navigation.js'
import { openNavigation, switchToTrainer, test } from './navigation-api-fixture.js'

test('M4 owner profile uses stored account details and preserves native Back', async ({ page, staffApi }) => {
  await openNavigation(page, staffApi)
  await page.goto(staffApi.origin + '/#/clients')
  await checkOwnerProfileHistory(page, 'Owner')
})

test('M4 content is available, unknown routes are explicit and owner profile is scoped', async ({ page, staffApi }) => {
  await openNavigation(page, staffApi)
  await page.goto(staffApi.origin + '/#/content')
  await checkContentAndUnknownPage(page)
  await switchToTrainer(page, staffApi)
  await checkTrainerProfileScope(page, 'API Trainer', 'API Trainer')
})
