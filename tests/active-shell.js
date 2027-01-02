import { expect } from '@playwright/test'

/** A visible dashboard and a downloaded script can both precede activation.
 * Inspect the live registration before asking for the one-shot ready promise,
 * which can otherwise consume the entire test without reporting any state.
 */
export async function expectActiveShell(page, scope) {
  const script = new URL('sw.js', scope).href
  await expect.poll(() => page.evaluate(async () => {
    const workers = navigator.serviceWorker
    const registration = await workers.getRegistration()
    return {
      scope: registration?.scope,
      installing: registration?.installing?.state,
      active: registration?.active?.state,
      script: registration?.active?.scriptURL,
      controller: workers.controller?.state,
      controllingScript: workers.controller?.scriptURL,
    }
  }), { message: 'The installed shell must control this page at its own scope' }).toMatchObject({
    scope, active: 'activated', script, controller: 'activated', controllingScript: script,
  })
  expect(await page.evaluate(async () => (await navigator.serviceWorker.ready).scope)).toBe(scope)
  expect(await page.evaluate(async url => Boolean((await caches.match(url))?.ok), scope)).toBe(true)
}
