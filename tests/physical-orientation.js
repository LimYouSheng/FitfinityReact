// Layout tests resize the browser viewport independently of a phone's physical rotation.
// Dedicated orientation coverage changes this stub and dispatches its change event.
export async function mockPhysicalOrientation(page) {
  await page.addInitScript(() => {
    Object.defineProperty(screen, 'orientation', { configurable: true, value: Object.assign(new EventTarget(), { type: /iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 0) ? 'landscape-primary' : 'portrait-primary' }) })
  })
}
