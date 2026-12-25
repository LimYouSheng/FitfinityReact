import { test, expect } from '@playwright/test'
import { assertLoadingLayout } from './assert-layout.js'

for (const state of ['schedule', 'session', 'owner', 'health', 'admins', 'admin', 'content', 'history', 'upcoming', 'messages', 'update', 'update-progress', 'update-idle', 'offline-entry']) {
  test(`loading structure ${state}`, async ({ page }) => {
    await page.goto(`/tests/visual/loading.fixture.html?state=${state}`)
    await page.evaluate(() => document.fonts.ready)
    if (state === 'offline-entry') {
      await expect(page.locator('.loading-caption')).toHaveText('Checking your connection…')
      await expect(page.locator('.loading-mark-layers')).toBeVisible()
      await expect(page.locator('.resource-loading')).toHaveCount(0)
    } else if (state.startsWith('update')) {
      await expect(page.getByRole('dialog')).toHaveCount(0)
      await expect(page.locator('.loading-mark-layers,.resource-loading-bar')).toHaveCount(0)
      const reload = page.getByRole('button', { name: 'Update ready. Reload OneFitfinity' })
      await expect(reload).toHaveCount(state === 'update' ? 1 : 0)
      if (state === 'update-progress') await expect(page.getByRole('progressbar')).toHaveAttribute('value', '24')
      if (state === 'update-idle') {
        await expect(page.locator('.topbar .saving-spinner,.update-progress')).toHaveCount(0)
        await expect(page.getByRole('heading', { name: 'Welcome back, Review Owner' })).toBeVisible()
      } else {
        const bounds = await page.locator('.topbar').evaluate(header => {
          const notice = header.querySelector('.app-reload,.update-progress')
          const rect = notice.getBoundingClientRect()
          return { fits: notice.scrollWidth <= notice.clientWidth, height: rect.height, gap: header.querySelector('.topbar-user').getBoundingClientRect().left - rect.right }
        })
        expect(bounds.fits).toBe(true)
        expect(bounds.gap).toBeGreaterThan(0)
        if (state === 'update') {
          expect(bounds.height).toBe(44)
          await expect(reload).toContainText('Update ready')
          await expect(reload.locator('.update-tap:visible,.update-click:visible')).toHaveCount(1)
        }
      }
    } else {
      const counts = await page.locator('.resource-loading').evaluateAll(values => values.map(value => value.querySelectorAll('.resource-loading-bar').length))
      expect(counts.length).toBeGreaterThan(0)
      expect(counts.every(count => count === 1)).toBe(true)
      const sizes = await page.locator('.resource-loading-bar').evaluateAll(bars => bars.filter(bar => { const badge = bar.closest('.profile-autonomy-badge'); return !badge || getComputedStyle(badge).display !== 'none' }).map(bar => ({width:bar.getBoundingClientRect().width,height:bar.getBoundingClientRect().height,checkbox:Boolean(bar.closest(".approval-setting"))})))
      expect(sizes.every(size => size.checkbox ? size.width === 18 && size.height === 18 : size.width >= 24 && size.height >= 4)).toBe(true)
      if (state === 'schedule') {
        await expect(page.locator('.schedule-row > span')).toHaveText('Day')
        await expect(page.locator('.schedule-row .resource-loading-bar')).toHaveCount(1)
        const rightGap = await page.locator('.schedule-row > strong').evaluate(cell => Math.abs(cell.getBoundingClientRect().right - cell.querySelector('.resource-loading').getBoundingClientRect().right))
        expect(rightGap).toBeLessThan(1)
      }
      await assertLoadingLayout(page)
      if (state === 'admin' && page.viewportSize().width <= 600) {
        await page.evaluate(() => {
          const rect = document.querySelector('.resource-loading-bar').getBoundingClientRect()
          const control = document.createElement('button')
          control.id = 'overlap-regression-probe'
          control.textContent = 'Visible overlap probe'
          Object.assign(control.style, { position: 'fixed', left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px`, minHeight: '0', padding: '0', border: '0' })
          document.body.append(control)
        })
        try { await expect(assertLoadingLayout(page)).rejects.toThrow('Shimmers must not overlap') }
        finally { await page.locator('#overlap-regression-probe').evaluate(node => node.remove()) }
      }
      await expect(page.locator('.resource-scaffold')).toHaveCount(0)
      if (state === 'session' || state === 'admin') await expect(page.locator('.status-badge.green,.status-badge.amber,.status-badge.blue,.status-badge.red')).toHaveCount(0)
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await expect(page).toHaveScreenshot(`loading-${state}.png`, { fullPage: true })
    if (state === 'offline-entry') {
      await page.emulateMedia({ reducedMotion: 'no-preference' })
      for (const [stage, time] of [['grey', 0], ['half', 1104], ['colour', 2100]]) {
        await page.locator('.loading-indicator').evaluate((mark, time) => {
          for (const animation of mark.getAnimations({ subtree: true })) { animation.pause(); animation.currentTime = time }
        }, time)
        const clip = await page.locator('.loading-mark-colour').evaluate(mark => getComputedStyle(mark).clipPath)
        expect(clip).toBe(stage === 'grey' ? 'inset(0px 100% 0px 0px)' : stage === 'half' ? 'inset(0px 50% 0px 0px)' : 'inset(0px)')
        await expect(page.locator('.loading-indicator')).toHaveScreenshot(`loading-colour-${stage}.png`, { animations: 'allow' })
      }
    }
  })
}
