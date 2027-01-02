import { expect } from '@playwright/test'

// This function runs in the document. Do not call getRegistration on every
// frame while the browser is still installing its first controller.
async function shellState(requireActive) {
  const workers = navigator.serviceWorker
  if (requireActive && workers.controller?.state !== 'activated') return false
  const registration = await workers.getRegistration()
  const state = {
    scope: registration?.scope,
    installing: registration?.installing?.state,
    waiting: registration?.waiting?.state,
    active: registration?.active?.state,
    script: registration?.active?.scriptURL,
    controller: workers.controller?.state,
    controllingScript: workers.controller?.scriptURL,
  }
  if (requireActive && (state.active !== 'activated' || state.controller !== 'activated')) return false
  return state
}

export async function expectActiveShell(page, scope) {
  const script = new URL('sw.js', scope).href
  // Backoff polling can leave almost a second unobserved. Watch in-page
  // through the same five-second budget, without starting a second install.
  const result = await page.waitForFunction(shellState, true, { timeout: 5000 }).catch(async error => {
    if (error.name !== 'TimeoutError') throw error
    const state = await page.evaluate(shellState, false)
    throw new Error('The installed shell did not take control in time. Last state ' + JSON.stringify(state), { cause: error })
  })
  try {
    expect(await result.jsonValue()).toMatchObject({
      scope, active: 'activated', script, controller: 'activated', controllingScript: script,
    })
  } finally { await result.dispose() }
  expect(await page.evaluate(async () => (await navigator.serviceWorker.ready).scope)).toBe(scope)
  expect(await page.evaluate(async url => Boolean((await caches.match(url))?.ok), scope)).toBe(true)
}
