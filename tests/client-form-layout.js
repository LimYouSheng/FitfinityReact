import { expect, test } from '@playwright/test'
import { checkTimeRow } from './availability-controls.js'
import { fillClientRequiredFields } from './required-fields.js'
import { continueTo, noHorizontalOverflow } from './client-onboarding.js'
import { waitForDialogLayout } from './dialog-layout.js'

export async function checkClientLayout(page, isMobile, availableFrom) {
  await waitForDialogLayout(page.locator('.new-person'))
  const type = await page.getByLabel('Client type', { exact: true }).boundingBox()
  const label = await page.locator('.onboarding-field').filter({ has: page.getByLabel('Client name', { exact: true }) }).locator('.onboarding-label').boundingBox()
  const input = await page.getByLabel('Client name', { exact: true }).boundingBox()
  expect(type).not.toBeNull(); expect(label).not.toBeNull(); expect(input).not.toBeNull()
  expect(label.x + label.width).toBeLessThan(type.x)
  expect(input.x + input.width).toBeLessThan(type.x)
  if (page.viewportSize().width < 768) expect(Math.abs(type.y - input.y)).toBeLessThan(2)
  else expect(type.y).toBeGreaterThan(input.y + input.height)
  expect(input.y).toBeGreaterThan(label.y + label.height)
  await noHorizontalOverflow(page)
  await page.getByLabel('Client name', { exact: true }).fill('Size Test')
  await fillClientRequiredFields(page)
  await page.getByLabel('Client gender', { exact: true }).click()
  const choices = page.getByRole('listbox', { name: 'Client gender', exact: true })
  await expect(choices).toBeVisible()
  const menuBox = await choices.boundingBox()
  expect(menuBox.height).toBeLessThan(page.viewportSize().height * .65)
  expect(menuBox.x).toBeGreaterThanOrEqual(0)
  expect(menuBox.x + menuBox.width).toBeLessThanOrEqual(page.viewportSize().width)
  await choices.getByRole('option', { name: 'Female', exact: true }).click()
  await expect(choices).toHaveCount(0)
  const birthday = page.getByLabel('Client birthday', { exact: true })
  await expect(birthday).toHaveAttribute('type', 'text')
  await birthday.click()
  const calendar = page.getByRole('dialog', { name: 'Client birthday calendar', exact: true })
  await expect(calendar).toBeVisible()
  const calendarBox = await calendar.boundingBox()
  expect(calendarBox.width).toBeLessThanOrEqual(310)
  expect(calendarBox.x).toBeGreaterThanOrEqual(0)
  expect(calendarBox.x + calendarBox.width).toBeLessThanOrEqual(page.viewportSize().width)
  await calendar.getByLabel('Calendar picker month', { exact: true }).click()
  await calendar.getByRole('listbox', { name: 'Calendar picker month' }).getByRole('option', { name: 'February', exact: true }).click()
  await calendar.getByRole('button', { name: '03/02/1990', exact: true }).click()
  await expect(birthday).toHaveValue('03/02/1990')
  await expect(calendar).toHaveCount(0)
  if (isMobile) {
    await page.evaluate(() => { screen.orientation.type = /iPad/.test(navigator.userAgent) ? 'portrait-primary' : 'landscape-primary'; screen.orientation.dispatchEvent(new Event('change')) })
    await expect(page.getByRole('dialog', { name: 'Please rotate your device' })).toHaveCount(0)
    // The modal leaves the page behind it inert while the form stays interactive.
    await expect(page.locator('#root')).toHaveAttribute('inert', '')
    const activeName = page.getByLabel('Client name', { exact: true })
    await expect(activeName).toBeEditable()
    await activeName.click()
    await expect(activeName).toBeFocused()
    await page.evaluate(() => { screen.orientation.type = /iPad/.test(navigator.userAgent) ? 'landscape-primary' : 'portrait-primary'; screen.orientation.dispatchEvent(new Event('change')) })
    await expect(page.getByRole('dialog', { name: 'Please rotate your device' })).toHaveCount(0)
    await expect(page.getByLabel('Client name', { exact: true })).toHaveValue('Size Test')
    await expect(birthday).toHaveValue('03/02/1990')
    if (test.info().project.name === 'tablet') {
      // Switch the same open draft from a Safari tab to simulated Home Screen mode.
      const original = page.viewportSize()
      const prompt = page.getByRole('dialog', { name: 'Rotate your iPad' })
      await expect(prompt).toHaveCount(0)
      await page.evaluate(() => {
        Object.defineProperty(navigator, 'standalone', { configurable: true, value: true })
        screen.orientation.type = 'portrait-primary'
        screen.orientation.dispatchEvent(new Event('change'))
      })
      await page.setViewportSize({ width: 820, height: 1180 })
      await expect(prompt).toHaveCount(0)
      await expect(activeName.locator('xpath=ancestor::*[@inert]')).toHaveCount(0)
      await expect(activeName).toBeEditable()
      await expect(activeName).toHaveValue('Size Test')
      await activeName.fill('Edited in portrait')
      await expect(birthday).toHaveValue('03/02/1990')
      await noHorizontalOverflow(page)
      await expect(page.locator('body')).toHaveCSS('position', 'fixed')
      await page.evaluate(() => {
        screen.orientation.type = 'landscape-secondary'
        screen.orientation.dispatchEvent(new Event('change'))
      })
      await page.setViewportSize({ width: 1180, height: 820 })
      await expect(prompt).toHaveCount(0)
      await expect(activeName).toBeFocused()
      await expect(activeName).toHaveValue('Edited in portrait')
      await noHorizontalOverflow(page)
      await page.setViewportSize(original)
      await expect(birthday).toHaveValue('03/02/1990')
    }
  }
  await continueTo(page, 'Package Details')
  await page.getByLabel('Available from', { exact: true }).fill(availableFrom)
  await continueTo(page, 'Client Availability')
  await checkTimeRow(page)
  await noHorizontalOverflow(page)
}

export async function checkClientScroll(page, browserName, isMobile) {
  const originalViewport = page.viewportSize()
  await page.setViewportSize({ width: originalViewport.width, height: 480 })
  await page.goto('/#/clients/new')
  const continueButton = page.getByRole('button', { name: 'Create Client', exact: true })
  // Navigation can finish before React renders the form. Wait for the actual
  // section and its layout before measuring overflow in the short viewport.
  await expect(continueButton).toBeVisible()
  await waitForDialogLayout(continueButton)
  await expect.poll(() => page.locator('.new-person .modal-body').evaluate(node => node.scrollHeight - node.clientHeight)).toBeGreaterThan(0)
  await expect(page.locator('body')).toHaveCSS('position', 'fixed')

  if (browserName === 'chromium') {
    // Exercise native touch scrolling in Chrome's narrow phone emulation too;
    // programmatic scrollTo and mouse-wheel input bypass touch cancellation.
    const input = await page.context().newCDPSession(page)
    try {
      await page.setViewportSize({ width: 390, height: 480 })
      await input.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 })
      await page.locator('.new-person .modal-body').evaluate(node => node.scrollTo(0, 0))
      // Send the actual move sequence: synthesizeScrollGesture in Chromium
      // 1248 emitted start/end without touchmove and never exercised scrolling.
      const swipe = async (start, end) => {
        await input.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 368, y: start }] })
        const step = Math.sign(end - start) * 20
        for (let y = start + step; step > 0 ? y <= end : y >= end; y += step) {
          await input.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 368, y }] })
          await page.evaluate(() => new Promise(requestAnimationFrame))
        }
        await input.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      }
      await swipe(360, 120)
      await expect.poll(() => page.locator('.new-person .modal-body').evaluate(node => node.scrollTop)).toBeGreaterThan(0)
      const lowerPosition = await page.locator('.new-person .modal-body').evaluate(node => node.scrollTop)
      await swipe(140, 300)
      await expect.poll(() => page.locator('.new-person .modal-body').evaluate(node => node.scrollTop)).toBeLessThan(lowerPosition)
    } finally {
      await input.send('Emulation.setTouchEmulationEnabled', { enabled: false })
      await input.detach()
      await page.setViewportSize({ width: originalViewport.width, height: 480 })
      await page.locator('.new-person .modal-body').evaluate(node => node.scrollTo(0, 0))
    }
  }

  if (browserName === 'webkit' && isMobile) {
    // Mobile WebKit has no mouse-wheel command. Exercise document scrolling
    // without modifying styles; physical finger-swipe feel remains manual QA.
    await page.locator('.new-person .modal-body').evaluate(node => node.scrollTo(0, node.scrollHeight))
  } else {
    await page.locator('.new-person .modal-body').hover()
    await page.mouse.wheel(0, 10000)
  }
  await expect.poll(() => page.locator('.new-person .modal-body').evaluate(node => node.scrollTop)).toBeGreaterThan(0)
  await expect(continueButton).toBeInViewport()
  await page.locator('.new-person .modal-body').evaluate(node => node.scrollTo(0, 0))
  await expect.poll(() => page.locator('.new-person .modal-body').evaluate(node => node.scrollTop)).toBe(0)
  await expect(page.getByLabel('Client type', { exact: true })).toBeInViewport()
  await noHorizontalOverflow(page)
}
