import { waitForDialogLayout } from './dialog-layout.js'
import { expect } from '@playwright/test'

// A signature dialog can be visible while the server reviews the session.
// Coordinate-based mouse input does not wait for an enabled pad.
export async function drawSignature(page, label = 'Draw client signature') {
  const pad = page.getByRole('img', { name: label, exact: true })
  await expect(pad).toHaveAttribute('aria-disabled', 'false')
  await waitForDialogLayout(pad)
  await pad.scrollIntoViewIfNeeded()
  const rect = await pad.boundingBox()
  expect(rect?.width).toBeGreaterThan(0)
  const strokes = pad.locator('path')
  const before = await strokes.count()
  await page.mouse.move(rect.x + rect.width * .1, rect.y + rect.height * .4)
  await page.mouse.down()
  await page.mouse.move(rect.x + rect.width * .3, rect.y + rect.height * .7, { steps: 4 })
  await page.mouse.move(rect.x + rect.width * .6, rect.y + rect.height * .2, { steps: 4 })
  await page.mouse.up()
  await expect(strokes).toHaveCount(before + 1)
  await expect(strokes.last()).toBeVisible()
}
