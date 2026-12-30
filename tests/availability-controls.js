import { waitForDialogLayout } from './dialog-layout.js'
import { expect } from '@playwright/test'

export async function removeAvailability(scope) {
  const rows = scope.locator('.onboarding-preference-row')
  await expect(rows.first()).toBeVisible()
  for (let count = await rows.count(); count > 0; count--) {
    await rows.first().getByRole('button', { name: /^Remove / }).click()
    await expect(rows).toHaveCount(count - 1)
  }
  await expect(scope.getByRole('button', { name: 'Reset Availability' })).toHaveCount(0)
}

export async function checkTimeRow(page) {
  const add = page.getByRole('button', { name: 'Add Time', exact: true })
  await expect(add.locator('svg')).toBeVisible()
  await waitForDialogLayout(add)
  const plus = await add.boundingBox()
  expect([plus.width, plus.height]).toEqual([36, 36])
  const row = page.locator('.onboarding-time-row')
  const hitInset = await add.evaluate(el => -parseFloat(getComputedStyle(el, '::after').right))
  const width = await row.evaluate(el => el.clientWidth - parseFloat(getComputedStyle(el).columnGap) * 2)
  expect(await row.evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0)
  let previousRight
  for (const label of ['Availability from', 'Availability to']) {
    const field = await page.getByLabel(label, { exact: true }).boundingBox()
    const input = page.getByLabel(label, { exact: true })
    const cell = await input.locator('..').boundingBox()
    expect(Math.abs(field.x - cell.x)).toBeLessThan(1)
    expect(Math.abs(field.width - cell.width)).toBeLessThan(1)
    if (previousRight !== undefined) expect(field.x).toBeGreaterThan(previousRight)
    previousRight = field.x + field.width
    expect(Math.abs(field.width - (width - plus.width - hitInset) / 2)).toBeLessThan(1)
    expect(await input.evaluate(el => el.clientWidth === el.scrollWidth)).toBe(true)
    // Test the blank space away from both the digits and the clock icon.
    await input.evaluate(el => {
      el.showPicker = () => { el.dataset.pickerOpened = 'true' }
    })
    await input.click({ position: { x: field.width * .7, y: 22 } })
    await expect(input).toHaveAttribute('data-picker-opened', 'true')
    await input.evaluate(el => { delete el.showPicker })
    expect(field.height).toBe(44)
    expect(field.width).toBeGreaterThan(plus.width)
    expect(Math.abs(field.y + field.height / 2 - plus.y - plus.height / 2)).toBeLessThanOrEqual(1)
  }
  expect(plus.x - hitInset).toBeGreaterThan(previousRight)
  await expect(page.getByRole('button', { name: 'Reset Availability' })).toHaveCount(0)
}
