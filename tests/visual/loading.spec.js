import { test, expect } from '@playwright/test'

for (const state of ['session', 'owner', 'health', 'admins', 'admin', 'content', 'update', 'update-edit', 'update-recording', 'offline-entry']) {
  test(`loading structure ${state}`, async ({ page }) => {
    await page.goto(`/tests/visual/loading.fixture.html?state=${state}`)
    await page.evaluate(() => document.fonts.ready)
    if (state === 'offline-entry') {
      await expect(page.locator('.loading-caption')).toHaveText('Checking your connection…')
      await expect(page.locator('.loading-indicator svg')).toBeVisible()
      await expect(page.locator('.resource-loading')).toHaveCount(0)
    } else if (state.startsWith('update')) {
      await expect(page.getByRole('dialog')).toBeVisible()
      if (state !== 'update') await expect(page.getByRole('button', { name: 'Update now' })).toHaveCount(0)
    } else {
      const counts = await page.locator('.resource-loading').evaluateAll(values => values.map(value => value.querySelectorAll('.resource-loading-bar').length))
      expect(counts.length).toBeGreaterThan(0)
      expect(counts.every(count => count === 1)).toBe(true)
      const sizes = await page.locator('.resource-loading-bar').evaluateAll(bars => bars.filter(bar => { const badge = bar.closest('.profile-autonomy-badge'); return !badge || getComputedStyle(badge).display !== 'none' }).map(bar => ({width:bar.getBoundingClientRect().width,height:bar.getBoundingClientRect().height,checkbox:Boolean(bar.closest(".approval-setting"))})))
      expect(sizes.every(size => size.checkbox ? size.width === 18 && size.height === 18 : size.width >= 24 && size.height >= 4)).toBe(true)
      await expect(page.locator('.resource-scaffold')).toHaveCount(0)
      if (state === 'session' || state === 'admin') await expect(page.locator('.status-badge.green,.status-badge.amber,.status-badge.blue,.status-badge.red')).toHaveCount(0)
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await expect(page).toHaveScreenshot(`loading-${state}.png`, { fullPage: true })
  })
}
