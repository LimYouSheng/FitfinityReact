import { expect, test } from '@playwright/test'
import { themeScreens } from './inventory.js'
import { mockPhysicalOrientation } from '../../fixtures.js'
import { assertPopupHeader } from '../assert-layout.js'
import { scenario } from './scenario.js'
import { account, directory, onboarding } from './profiles.js'
import { session, signing, video } from './sessions.js'
import { inbox, remuneration } from './operations.js'

const theme = process.env.FITFINITY_ORACLE_THEME

function workflow(id) {
  if (id <= 13 || id === 223 || id === 224) return account
  if (id >= 46 && id <= 61) return onboarding
  if (id >= 62 && id <= 69 || id === 78) return session
  if (id >= 70 && id <= 77 || id === 186) return video
  if (id >= 79 && id <= 94 || id === 193) return inbox
  if (id >= 99 && id <= 102 || id >= 111 && id <= 117) return remuneration
  if (id >= 213) return signing
  return directory
}

for (const screen of themeScreens(theme)) {
  const { page: number, title, code, state } = screen
  test(`${theme} ${number} ${code} ${title}`, async ({ page }) => {
    await mockPhysicalOrientation(page)
    const ui = await scenario(page, theme, state)
    await workflow(state)(ui)
    expect(await page.evaluate(() => document.characterSet)).toBe('UTF-8')
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
    const saved = { 217: 'Client signature saved.', 218: 'Session completed.', 219: 'No-show recorded.' }[state]
    if (saved) {
      const banner = page.locator('.notification-success')
      await expect(banner.getByRole('status')).toHaveText(saved)
      await banner.hover()
      await expect(banner).toHaveAttribute('data-timed', 'false')
    } else await page.mouse.move(1, 1)
    await page.evaluate(() => document.fonts.ready)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    const backdrop = page.locator('.modal-backdrop:visible').last()
    const modal = await backdrop.isVisible()
    if (modal) await assertPopupHeader(page)
    if (modal) expect(await backdrop.boundingBox()).toEqual({ x: 0, y: 0, ...page.viewportSize() })
    const acknowledgement = state >= 215 && state <= 222
    if (acknowledgement && !modal) await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
    if (state === 70) await page.locator('.exercise-plan-panel').evaluate(node => node.scrollIntoView())
    const fullPage = !modal && !acknowledgement && state !== 70 && state !== 68
    if (fullPage) {
      // An editor or signature dialog can leave the document scrolled. Anchor
      // the sticky app header at the top of the full-page capture.
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)
    }
    await expect(page).toHaveScreenshot(screen.filename, { fullPage })
  })
}
