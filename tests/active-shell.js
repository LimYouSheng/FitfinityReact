import { expect } from '@playwright/test'

async function shellState() {
  const workers = navigator.serviceWorker
  const registration = await workers.getRegistration()
  return {
    scope: registration?.scope,
    installing: registration?.installing?.state,
    waiting: registration?.waiting?.state,
    active: registration?.active?.state,
    script: registration?.active?.scriptURL,
    controller: workers.controller?.state,
    controllingScript: workers.controller?.scriptURL,
  }
}

export async function expectActiveShell(page, scope) {
  const script = new URL('sw.js', scope).href
  // Test the controller synchronously on each frame. Playwright treats a
  // Promise as truthy even when it will resolve to false.
  const active = await page.waitForFunction(() =>
    navigator.serviceWorker.controller?.state === 'activated', undefined, { timeout: 5000 }).catch(async error => {
    if (error.name !== 'TimeoutError') throw error
    const state = await page.evaluate(shellState)
    throw new Error('The installed shell did not take control in time. Last state ' + JSON.stringify(state), { cause: error })
  })
  await active.dispose()
  expect(await page.evaluate(shellState)).toMatchObject({
    scope, active: 'activated', script, controller: 'activated', controllingScript: script,
  })
  expect(await page.evaluate(async () => (await navigator.serviceWorker.ready).scope)).toBe(scope)
  expect(await page.evaluate(async url => Boolean((await caches.match(url))?.ok), scope)).toBe(true)
}
