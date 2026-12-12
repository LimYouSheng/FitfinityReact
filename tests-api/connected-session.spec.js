import { test, signIn, account } from './fixtures.js'
import { runSessionJourney } from './sessionJourney.js'

test('invited Trainer plans, records and completes the newly purchased session with client mail', async ({ page, browserName }, testInfo) => {
  // One complete multi-user journey; individual actions retain their existing limits.
  test.setTimeout(60000)
  await signIn(page, 'owner', account('journey'))
  await runSessionJourney(page, browserName, testInfo)
})
