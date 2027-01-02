import { expect } from '@playwright/test'
import { checkProtectedDialog } from './dialog-dismissal.js'
import { waitForDialogLayout } from './dialog-layout.js'
import { expandFilters } from './expand-filters.js'

export async function attachPointerEvents(page, testInfo) {
  if (testInfo.status === testInfo.expectedStatus || page.isClosed()) return
  await testInfo.attach('reassignment-pointer-events', {
    body: JSON.stringify(await page.evaluate(() => window.__reassignmentPointerEvents ?? []), null, 2), contentType: 'application/json',
  })
}

export async function openReplacementReview(page, trainer, clientName, count) {
  await page.goto(new URL('/#/trainers/' + trainer.id, page.url()).href)
  await page.reload()
  await expect(page.getByRole('heading', { name: trainer.name, level: 1, exact: true })).toBeVisible()
  await expect(page.locator('.portal-shell')).toHaveAttribute('aria-busy', 'false')
  const menu = page.locator('details.profile-menu')
  await expect(menu).toBeVisible()
  if (await menu.locator('summary').isVisible() && await menu.getAttribute('open') === null) await menu.locator('summary').click()
  await menu.getByRole('button', { name: 'Deactivate Trainer', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Deactivate ' + trainer.name + '?', exact: true })
  const controls = dialog.getByRole('combobox', { name: 'Reassign ' + clientName, exact: true })
  await expect(controls).toHaveCount(count)
  await expect(controls.first()).toBeEnabled()
  return { dialog, controls }
}

export async function scrollAndChoose({ page, browserName, hasTouch, dialog, clientName, replacementId }) {
  const select = dialog.getByRole('combobox', { name: 'Reassign ' + clientName }).first()
  await expect(select).toBeEnabled()
  await waitForDialogLayout(dialog)
  // Record the native sequence for diagnosis without changing event behavior.
  await select.evaluate(element => {
    window.__reassignmentPointerEvents = []
    for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'click']) {
      element.closest('.modal-backdrop').addEventListener(type, event => {
        queueMicrotask(() => window.__reassignmentPointerEvents.push({ type, pointerType: event.pointerType, trusted: event.isTrusted,
          target: event.target.tagName, role: event.target.getAttribute('role'), prevented: event.defaultPrevented,
          x: event.clientX, y: event.clientY, expanded: element.getAttribute('aria-expanded') }))
      }, true)
    }
  })
  await select.scrollIntoViewIfNeeded()
  await select.dispatchEvent('pointerdown', { pointerId: 1, pointerType: 'touch', clientX: 150, clientY: 280 })
  await expect(select).toHaveAttribute('aria-expanded', 'false')
  await select.dispatchEvent('pointermove', { pointerId: 1, pointerType: 'touch', clientX: 150, clientY: 100 })
  await select.dispatchEvent('pointercancel', { pointerId: 1, pointerType: 'touch' })
  await expect(select).toHaveAttribute('aria-expanded', 'false')
  await expect.poll(() => dialog.locator('.modal-body').evaluate(element => element.scrollHeight - element.clientHeight)).toBeGreaterThan(0)
  const beforeScroll = await dialog.locator('.modal-body').evaluate(element => element.scrollTop)
  if (browserName === 'chromium') {
    const input = await page.context().newCDPSession(page)
    try {
      await input.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 })
      const box = await select.boundingBox()
      // Dispatch the native touch sequence explicitly: synthesizeScrollGesture
      // produced pointer moves but no touchmove/scroll in this nested scroller.
      for (let step = 0; step <= 10; step += 1) {
        await input.send('Input.dispatchTouchEvent', {
          type: step === 0 ? 'touchStart' : 'touchMove',
          touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 - step * 14 }],
        })
      }
      await input.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      expect(await page.evaluate(() => window.__reassignmentPointerEvents.some(event => event.trusted
        && event.type === 'pointercancel' && event.pointerType === 'touch'))).toBe(true)
    } finally {
      await input.send('Emulation.setTouchEmulationEnabled', { enabled: false })
      await input.detach()
    }
  } else {
    // Assert real modal overflow plus the cancelled pointer sequence on WebKit;
    // native swipe cancellation is exercised above with Chromium touch input.
    await dialog.locator('.modal-body').evaluate(element => { element.scrollTop += 140 })
  }
  await expect.poll(() => dialog.locator('.modal-body').evaluate(element => element.scrollTop)).toBeGreaterThan(beforeScroll)
  await expect(page.getByRole('listbox')).toHaveCount(0)
  await expect(select).toHaveValue('')
  await select.scrollIntoViewIfNeeded()
  // Native touch scrolling can still be coasting after pointercancel. Wait for
  // a stable, unobstructed target before deriving the physical mouse position.
  await select.click({ trial: true })
  const box = await select.boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await expect(select).toHaveAttribute('aria-expanded', 'false')
  await page.mouse.up()
  const choices = page.getByRole('listbox', { name: 'Reassign ' + clientName })
  await expect(choices).toBeVisible()
  const replacement = await select.locator(`option[value="${replacementId}"]`).textContent()
  const option = choices.getByRole('option', { name: replacement, exact: true })
  if (hasTouch) await option.tap()
  else await option.click()
  await expect(select).toHaveValue(replacementId)
  await expect(select).toBeEnabled()
  if (hasTouch) {
    await select.tap()
    await expect(choices).toBeVisible()
    await expect(select).toHaveAttribute('aria-expanded', 'true')
    await page.keyboard.press('Escape')
  }
  await checkProtectedDialog(page, hasTouch, dialog)
  await expect(select).toHaveValue(replacementId)
}

export async function cancelAndLeave(page, dialog, controls, replacementId) {
  const cancel = dialog.getByRole('button', { name: 'Cancel', exact: true })
  const leave = page.getByRole('dialog', { name: 'Leave without saving?', exact: true })
  await cancel.click()
  await leave.getByRole('button', { name: 'Stay', exact: true }).click()
  await expect(controls.first()).toHaveValue(replacementId)
  await cancel.click()
  await leave.getByRole('button', { name: 'Leave', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(leave).toHaveCount(0)
  await expect(page.locator('body')).not.toHaveCSS('position', 'fixed')
}

export async function checkAvailable(select, { current, busy, inactive, free }) {
  for (const id of [current, busy, inactive]) {
    await expect(select.locator(`option[value="${id}"]`)).toHaveCount(0)
  }
  await expect(select.locator(`option[value="${free}"]`)).toHaveCount(1)
}

export async function confirmAndReopen(page, dialog, trainer) {
  await dialog.getByRole('button', { name: 'Deactivate Trainer', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page).toHaveURL(/#\/trainers$/)
  await expect(page.locator('.portal-shell')).toHaveAttribute('aria-busy', 'false')
  await expandFilters(page)
  await page.getByLabel('Search trainer', { exact: true }).fill(trainer.name)
  await page.getByLabel('Search trainer', { exact: true }).press('Tab')
  const row = page.getByLabel('Trainer list', { exact: true }).locator('.compact-list-row')
    .filter({ has: page.getByRole('button', { name: 'View ' + trainer.name, exact: true }) })
  await expect(row).toContainText('Inactive')
  await row.getByRole('button', { name: 'View ' + trainer.name, exact: true }).click()
  await expect(page).toHaveURL(url => url.hash === '#/trainers/' + trainer.id)
  await expect(page.getByLabel('Trainer status', { exact: true })).toContainText('Inactive')
}
