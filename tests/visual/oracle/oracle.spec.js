import { expect, test } from '@playwright/test'
import { themeScreens } from './inventory.js'
import { mockPhysicalOrientation } from '../../fixtures.js'
import { assertPopupHeader } from '../assert-layout.js'
import { checkPhoneSessionStatus, sessionReview } from './session-review.js'
import { scenario } from './scenario.js'
import { account, directory, onboarding } from './profiles.js'
import { checkSignOut, security } from './security.js'
import { checkCoverHelp, cover, session, signing, video } from './sessions.js'
import { creation, inbox, remuneration } from './operations.js'

const theme = process.env.FITFINITY_ORACLE_THEME

function workflow(id) {
  if (id >= 337) return cover
  if (id === 335) return inbox
  if (id >= 329) return creation
  if (id === 323 || id === 325) return directory
  if (id >= 297) return sessionReview
  if (id <= 13 || id === 223 || id === 224) return account
  if (id >= 46 && id <= 61) return onboarding
  if (id >= 62 && id <= 69 || id === 78) return session
  if (id >= 70 && id <= 77 || id === 186) return video
  if (id >= 79 && id <= 94 || id === 193) return inbox
  if (id >= 99 && id <= 102 || id >= 111 && id <= 117) return remuneration
  if ([249, 251, 257, 259].includes(id)) return directory
  if (id >= 261 && id <= 295) return security
  if (id >= 213) return signing
  return directory
}

for (const screen of themeScreens(theme)) {
  const { page: number, title, code, state } = screen
  test(`${theme} ${number} ${code} ${title}`, async ({ page }) => {
    await mockPhysicalOrientation(page)
    const ui = await scenario(page, theme, state)
    await workflow(state)(ui)
    if (state === 39) await expect(ui.button('Change Login Email')).toBeEnabled()
    if ([46, 47, 57].includes(state)) {
      const create = page.getByRole('button', { name: state === 57 ? 'Create Trainer' : 'Create Client', exact: true })
      await expect(create).toHaveText('Create')
      await expect(create).toHaveCSS('background-color', theme === 'dark' ? 'rgb(255, 255, 255)' : 'rgb(41, 41, 41)')
      await expect(create).toHaveCSS('color', theme === 'dark' ? 'rgb(24, 24, 24)' : 'rgb(255, 255, 255)')
    }
    expect(await page.evaluate(() => document.characterSet)).toBe('UTF-8')
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
    const saved = { 333: 'Admin created.', 217: 'Client signature saved.', 218: 'Session completed.', 219: 'No-show recorded.' }[state]
    if (saved) {
      const banner = page.locator('.notification-success')
      await expect(banner.getByRole('status')).toHaveText(saved)
      await banner.hover()
      await expect(banner).toHaveAttribute('data-timed', 'false')
    } else if (![269, 271, 277, 291, 317, 323, 325, 339, 343].includes(state)) await page.mouse.move(1, 1)
    await page.evaluate(() => document.fonts.ready)
    if (state === 138 || state === 307) {
      const pending = page.locator('.compact-name-wrap .inline-inactive').filter({ hasText: /^Pending$/ }).first()
      await expect(pending).toBeVisible()
      const { gap, centre } = await pending.evaluate(pill => {
        const label = pill.parentElement.querySelector('.compact-primary')
        const range = document.createRange()
        range.selectNodeContents(label)
        const right = Math.max(...Array.from(range.getClientRects(), line => line.right))
        const name = label.getBoundingClientRect(), badge = pill.getBoundingClientRect()
        return { gap: badge.left - right, centre: (badge.top + badge.bottom - name.top - name.bottom) / 2 }
      })
      expect(Math.abs(gap - 6)).toBeLessThan(.5)
      expect(Math.abs(centre)).toBeLessThan(.5)
    }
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
    if (state === 109 || state === 110) {
      // An availability restriction is independent of the Trainer's own profile.
      const general = page.locator('.panel').filter({ has: page.getByRole('heading', { name: 'General Information', exact: true }) })
      await expect(general.getByText('Public profile', { exact: true })).toHaveCount(0)
      await general.getByRole('button', { name: 'Edit', exact: true }).click()
      await expect(ui.field('Trainer name')).toBeDisabled()
      await expect(ui.field('Trainer email')).toBeDisabled()
      await expect(ui.field('Trainer public profile')).toHaveCount(0)
      await expect(ui.field('Trainer phone number')).toBeEnabled()
      await expect(ui.field('Trainer type')).toBeEnabled()
      await expect(ui.button('Add qualification')).toBeEnabled()
      await general.getByRole('button', { name: 'Cancel', exact: true }).click()
      await expect(general.getByRole('button', { name: 'Edit', exact: true })).toBeEnabled()
    }
    // Capture the resting row before testing the transient touch and focus styles.
    if (state === 337 || state === 341) await checkCoverHelp(ui)
    if (test.info().project.name === 'phone' && [297, 299, 301].includes(state)) {
      await checkPhoneSessionStatus(page)
    }
    if (state === 323 || state === 325) {
      const info = page.getByRole('button', { name: 'About Manage Health Forms', exact: true })
      if (state === 325 && test.info().project.name === 'ipad') {
        // Chromium can collapse the viewport while capturing a full page.
        const viewport = page.viewportSize()
        // A width collapse also closes the inline profile navigation. Its
        // restoration must not leave the tooltip over the icon.
        for (const width of [viewport.width, 1]) {
          await page.setViewportSize({ width, height: 1 })
          await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve())))
          await page.setViewportSize(viewport)
          await expect(page.locator('.profile-menu .profile-tabs')).toBeVisible()
          await expect.poll(() => info.evaluate(button => {
            const icon = button.querySelector('svg').getBoundingClientRect()
            return document.getElementById(button.getAttribute('aria-describedby'))?.getBoundingClientRect().top - icon.bottom
          })).toBeCloseTo(12, 0)
        }
      }
      await expect(info).toHaveAttribute('aria-expanded', 'true')
      await expect(page.getByRole('tooltip')).toBeVisible()
      if (await page.evaluate(() => navigator.maxTouchPoints > 0)) await page.touchscreen.tap(6, 6)
      else await page.mouse.move(1, 1)
      await expect(info).toHaveAttribute('aria-expanded', 'false')
      await expect(page.getByRole('tooltip')).toHaveCount(0)
    }
    if (state === 331) {
      await page.evaluate(() => window.finishCreation())
      await expect(page.locator('[data-created-row]')).toContainText('alex@example.test')
    }
    if (state === 4) {
      await ui.click('Sign out')
      await checkSignOut(page, theme)
      await ui.click('Cancel')
      await expect(ui.button('Sign out')).toBeVisible()
    }
    if ([36, 39].includes(state)) await checkSecurity(ui)
    if (test.info().project.name === 'ipad' && [62, 64, 249, 251].includes(state)) {
      await checkTabletLayout(page, state)
    }
  })
}

async function checkSecurity({ page, tab, theme, button }) {
  await tab('Security')
  const reset = button('Reset')
  await expect(reset).toBeEnabled()
  const registered = button('Authenticator registered')
  await expect(registered.locator('.status-badge.green svg')).toBeVisible()
  await expect(registered).toHaveText('')
  const panel = page.locator('.detail-surface').filter({ has: reset })
  await expect(panel).toHaveText('AuthenticatorReset')
  await expect(reset.locator('svg')).toBeVisible()
  const heading = await panel.getByRole('heading', { name: 'Authenticator' }).boundingBox()
  const bounds = await reset.boundingBox()
  expect(Math.abs(bounds.x - heading.x)).toBeLessThan(2)
  expect(bounds.y).toBeGreaterThan(heading.y + heading.height)
  const fill = theme === 'dark' ? 'rgb(255, 255, 255)' : 'rgb(41, 41, 41)'
  await expect(reset).toHaveCSS('background-color', fill)
  await reset.click()
  const dialog = page.getByRole('dialog', { name: 'Reset Authenticator?' })
  await expect(dialog).toContainText('identity before resetting')
  const confirm = dialog.getByRole('button', { name: 'Reset' })
  const code = dialog.getByLabel('Owner authenticator code')
  await code.fill('12345')
  await expect(confirm).toBeDisabled()
  await expect(confirm).not.toHaveCSS('background-color', fill)
  await code.fill('123456')
  await expect(confirm).toBeEnabled()
  await expect(confirm).toHaveCSS('background-color', fill)
  await expect(confirm).toHaveCSS('color', theme === 'dark' ? 'rgb(24, 24, 24)' : 'rgb(255, 255, 255)')
  const cancel = dialog.getByRole('button', { name: 'Cancel' })
  await expect(cancel).not.toHaveCSS('background-color', fill)
  expect((await cancel.boundingBox()).y).toBe((await confirm.boundingBox()).y)
  await cancel.click()
  await expect(dialog).toHaveCount(0)
  await reset.click()
  await code.fill('123456')
  await confirm.click()
  const pending = button('Setup pending')
  await expect(pending).toBeVisible()
  await expect(pending).toHaveText('')
  await expect(pending.locator('.status-badge.amber svg')).toBeVisible()
  await expect(reset).toBeDisabled()
  await tab('Overview')
  await tab('Security')
  await expect(pending).toBeVisible()
  await expect(reset).toBeDisabled()
  await pending.click()
  await expect(page.getByText(/must set up their authenticator/)).toBeVisible()
}

async function checkTabletLayout(page, state) {
  for (const [width, height] of [[768, 1024], [820, 1180], [834, 1194], [1024, 768], [1180, 820], [1194, 834]]) {
    await page.setViewportSize({ width, height })
    await page.evaluate(type => {
      screen.orientation.type = type
      screen.orientation.dispatchEvent(new Event('change'))
    }, width > height ? 'landscape-primary' : 'portrait-primary')
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    if (state === 251) {
      await expect(page.locator('.session-compact-list .compact-list-head span').nth(1)).toHaveText('Client')
      await expect(page.locator('.session-client-cell .compact-secondary')).toHaveCount(0)
      continue
    }
    if (state !== 249) {
      const badges = page.locator('.session-overview-statuses .status-badge')
      await expect(badges).toHaveCount(2)
      const [first, second] = await badges.evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().toJSON()))
      expect(first.y).toBe(second.y)
      expect(first.right).toBeLessThan(second.x)
    }
    const panel = page.locator(state === 249 ? '.schedule-panel' : '.session-overview-panel')
    if (state !== 62) {
      const cancel = await panel.getByRole('button', { name: 'Cancel' }).boundingBox()
      const save = await panel.getByRole('button', { name: 'Save' }).boundingBox()
      const bounds = await panel.boundingBox()
      expect(cancel.y).toBe(save.y)
      expect(cancel.x + cancel.width).toBeLessThan(save.x)
      expect(bounds.x + bounds.width - save.x - save.width).toBeLessThan(24)
    }
  }
}
