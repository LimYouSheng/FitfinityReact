import { test, expect } from '@playwright/test'
import { assertLoadingLayout, assertPopupHeader, assertProgressReady } from './assert-layout.js'
import { directory } from './oracle/profiles.js'
import { scenario } from './oracle/scenario.js'
import { mockPhysicalOrientation } from '../fixtures.js'

for (const state of ['client', 'trainer', 'clients', 'trainers', 'session', 'messages', 'schedule', 'renewals', 'packages', 'package-detail', 'package-form', 'progress-packages', 'client-packages', 'strength', 'pay-cycles', 'pay-trainers', 'pay-sessions', 'assessments', 'approvals']) {
  test(`loading and loaded parity ${state}`, async ({ page }) => {
    let pendingFieldSizes
    // Exercise the same Health & Assessments route as the Oracle, holding only the read.
    const assessmentRead = state === 'assessments' && Promise.withResolvers()
    if (assessmentRead) {
      await mockPhysicalOrientation(page)
      await page.exposeFunction('waitForAssessmentRead', () => assessmentRead.promise)
      await directory(await scenario(page, 'dark', 25))
    }
    for (const phase of ['loading', 'loaded']) {
      if (assessmentRead) {
        const grid = page.locator('.assessment-grid')
        if (phase === 'loading') {
          await expect(grid.locator('button:disabled .resource-loading-bar')).toHaveCount(11)
          await expect(grid.getByRole('button', { name: /— Not filled$/ })).toHaveCount(0)
        } else {
          assessmentRead.resolve()
          await expect(grid.getByRole('button', { name: /— Not filled$/ })).toHaveCount(11)
          await expect(page.getByRole('button', { name: 'Share All 11 Forms' })).toBeEnabled()
          await expect(page.getByRole('button', { name: 'Import Forms' })).toBeEnabled()
        }
        await expect(page.getByRole('dialog')).toHaveCount(0)
      } else await page.goto(`/tests/visual/loading-parity.fixture.html?state=${state}&phase=${phase}&long`)
      await expect(page.locator('.content')).toBeVisible()
      await page.evaluate(() => document.fonts.ready)
      await assertLoadingLayout(page)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
      if (phase === 'loading') {
        if (state === 'package-form') {
          await expect(page.locator('.pending-field .resource-loading-bar')).toHaveCount(3)
          await expect(page.locator('.select-field-chevron:visible')).toHaveCount(2)
          pendingFieldSizes = await page.locator('.onboarding-field').evaluateAll(fields => fields.map(field => ({ width: field.getBoundingClientRect().width, height: field.getBoundingClientRect().height })))
          for (const control of await page.locator('.pending-field :is(input,select)').all()) await expect(control).toBeDisabled()
        }
        if (state === 'messages') {
          const row = page.locator('.message-title-row')
          await expect(row.locator('.message-title-content .resource-loading-bar')).toHaveCount(1)
          await expect(row.locator('.message-title-time .resource-loading-bar')).toHaveCount(1)
          expect(await row.locator('.message-title-button').evaluate(button => getComputedStyle(button).backgroundColor)).toBe('rgba(0, 0, 0, 0)')
          await expect(row).not.toHaveClass(/unread|read/)
          if (page.viewportSize().width <= 600) {
            const title = await row.locator('.message-title-content').boundingBox(), time = await row.locator('.message-title-time').boundingBox(), status = await row.locator('.message-approval-status').boundingBox()
            expect(time.y).toBeGreaterThanOrEqual(title.y + title.height)
            expect(status.x).toBeGreaterThanOrEqual(Math.max(title.x + title.width, time.x + time.width))
            expect(Math.abs(status.y + status.height / 2 - (title.y + time.y + time.height) / 2)).toBeLessThan(1)
          }
        }
        if (state === 'renewals') {
          await expect(page.locator('.reminder-date .resource-loading-bar')).toHaveCount(1)
          await expect(page.locator('.reminder-date svg')).toBeVisible()
        }
        if (state === 'packages') await expect(page.getByRole('button', { name: 'View package', exact: true })).toBeDisabled()
        if (state === 'strength') {
          await expect(page.locator('button.strength-progress-row')).toBeDisabled()
          await expect(page.locator('svg.strength-progress-chevron path')).toHaveAttribute('d', 'm9 6 6 6-6 6')
          await expect(page.locator('.strength-progress-row .resource-loading-bar')).toHaveCount(4)
        }
        if (state === 'client-packages') {
          for (const toggle of await page.locator('.package-purchase-toggle').all()) expect(await toggle.evaluate(button => getComputedStyle(button).backgroundColor)).toBe('rgba(0, 0, 0, 0)')
          for (const label of ['Trainer', 'Validity', 'Frequency', 'Start Date', 'End Date']) await expect(page.getByText(label, { exact: true })).toBeVisible()
          await expect(page.getByText('No current packages.', { exact: true })).toHaveCount(0)
        }

        const overflow = await page.locator('.resource-loading').evaluateAll(values => values.filter(value => {
          const bounds = value.getBoundingClientRect(), parent = value.parentElement.getBoundingClientRect()
          return bounds.width > 0 && (bounds.left < parent.left - 1 || bounds.right > parent.right + 1)
        }).map(value => value.textContent))
        expect(overflow, 'Each shimmer fits inside its own value container').toEqual([])
      } else {
        await expect(page.locator('.resource-loading')).toHaveCount(0)
        if (state === 'progress-packages') await assertProgressReady(page)
        if (state === 'package-form') expect(await page.locator('.onboarding-field').evaluateAll(fields => fields.map(field => ({ width: field.getBoundingClientRect().width, height: field.getBoundingClientRect().height })))).toEqual(pendingFieldSizes)
      }
      if (state === 'strength' && phase === 'loaded') {
        await expect(page.getByText('2 / 12 sessions completed')).toBeVisible()
        await expect(page.locator('.strength-progress-row > span').last()).toHaveText('2')
      }
      await expect(page).toHaveScreenshot(`${state}-${phase}.png`, { fullPage: true })
    }
    if (assessmentRead) {
      await page.getByRole('button', { name: 'Lifestyle & Health History — Not filled', exact: true }).click()
      const form = page.getByRole('dialog', { name: 'Lifestyle & Health History', exact: true })
      await expect(form).toBeVisible()
      await assertPopupHeader(page)
      for (const name of ['Import this form', 'Export this form']) await expect(form.getByRole('button', { name })).toBeEnabled()
      await expect(form.getByRole('button', { name: /View History|View Revisions|Reassessment/ })).toHaveCount(0)
      await form.getByRole('button', { name: 'Close dialog' }).click()
      await expect(form).toHaveCount(0)
    }
    if (state === 'client-packages') {
      await page.goto('/tests/visual/loading-parity.fixture.html?state=client-packages&phase=loaded&api')
      const add = page.getByRole('button', { name: 'Add Package', exact: true })
      const deactivate = page.getByRole('button', { name: 'Deactivate Package', exact: true }).first()
      const added = await add.boundingBox(), removed = await deactivate.boundingBox()
      const facts = page.locator('.purchase-details').first()
      const label = await facts.locator('.package-fact-trainer dt').boundingBox()
      const details = await facts.boundingBox()
      expect(Math.abs(label.y + label.height / 2 - removed.y - removed.height / 2)).toBeLessThan(1)
      expect(Math.abs(removed.x + removed.width - details.x - details.width)).toBeLessThan(1)
      expect([added.width, added.height]).toEqual([32, 32])
      await expect(add.locator('svg')).toBeVisible()
      await expect(deactivate.locator('svg')).toBeVisible()
      expect(removed.width).toBe(added.width)
      expect(removed.height).toBe(added.height)
      expect(await deactivate.evaluate(button => button.scrollWidth <= button.clientWidth)).toBe(true)
    }
  })
}
