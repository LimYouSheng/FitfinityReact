import { expect } from '@playwright/test'
import { waitForDialogLayout } from './dialog-layout.js'

export async function next(page, name) {
  await page.getByRole('button', { name: `Continue to ${name}`, exact: true }).click()
  const actions = page.locator('.onboarding-step-actions')
  const backButton = actions.getByRole('button', { name: /^Back to / })
  if (!await backButton.count()) return
  await waitForDialogLayout(backButton)
  // A matching response can move the entire row between two browser calls.
  // Measure both controls in one layout, including while results are loading.
  const [back, submit] = await backButton.evaluate(button => {
    const row = button.closest('.onboarding-step-actions')
    const controls = row.querySelectorAll('button[type="submit"]')
    if (controls.length !== 1) throw new Error('Expected a single submit button beside Back.')
    return [button, controls[0]].map(control => {
      const { left, right, bottom, width, height } = control.getBoundingClientRect()
      return { left, right, bottom, width, height }
    })
  })
  for (const control of [back, submit]) {
    expect(control.width).toBeGreaterThan(0)
    expect(control.height).toBeGreaterThan(0)
  }
  expect(back.right).toBeLessThanOrEqual(submit.left)
  expect(Math.abs(back.bottom - submit.bottom)).toBeLessThanOrEqual(2)
}
