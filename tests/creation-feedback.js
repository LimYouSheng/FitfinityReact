import { expect } from '@playwright/test'

// Sample before every paint, starting at the actual click. A later successful
// assertion cannot erase a one-frame return to the form or an early banner.
export async function watchCreation(page) {
  const confirm = page.getByRole('button', { name: 'Confirm', exact: true })
  await confirm.evaluate(button => {
    button.addEventListener('click', () => {
      const dialog = button.closest('[role="dialog"]')
      const visible = selector => [...document.querySelectorAll(selector)].filter(node => node.getClientRects().length)
      const initial = visible('[role="dialog"]')
      const form = initial.find(node => node !== dialog) ?? document.querySelector('main form')
      const contents = () => form?.innerText
      const original = contents()
      const trace = { violations: [], done: false, samples: 0 }
      window.creationFeedback = trace
      const fail = reason => {
        if (!trace.violations.includes(reason)) trace.violations.push(reason)
      }
      const frame = () => {
        trace.samples++
        const dialogs = visible('[role="dialog"]')
        const banners = visible('.notification-banner')
        const rows = visible('[data-created-row]')
        const spinners = visible('.saving-spinner')
        if (visible('.resource-loading-bar,.resource-spinner,.loading-indicator').length) fail('loading placeholder')
        if (visible('[role="alert"]').length) fail('unexpected alert')
        if (dialogs.includes(dialog)) {
          if (trace.done) fail('confirmation reopened')
          if (banners.length || rows.length) fail('early banner or outline')
          if (dialogs.length !== initial.length || initial.some(node => !dialogs.includes(node))) fail('dialog changed')
          if (!button.disabled || button.getAttribute('aria-busy') !== 'true' ||
            dialog.querySelector('button:enabled')) fail('action enabled during save')
          if (spinners.length !== 1 || !button.contains(spinners[0])) fail('spinner outside Confirm or missing')
          if (form && (!form.isConnected || contents() !== original)) fail('underlying form changed')
        } else {
          if (dialogs.length || spinners.length || form?.isConnected) fail('form, dialog or spinner after confirmation')
          if (banners.length !== 1 || rows.length !== 1) fail('list, banner and row did not arrive together')
          else trace.done = true
        }
        trace.id = requestAnimationFrame(frame)
      }
      trace.id = requestAnimationFrame(frame)
    }, { capture: true, once: true })
  })
}

export async function expectCreated(page) {
  const row = page.locator('[data-created-row]')
  await expect(row).toBeVisible()
  const result = await page.evaluate(async () => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    const trace = window.creationFeedback
    cancelAnimationFrame(trace.id)
    delete window.creationFeedback
    return trace
  })
  expect(result.violations).toEqual([])
  expect(result.done).toBe(true)
  expect(result.samples).toBeGreaterThan(0)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.locator('.notification-banner')).toHaveCount(1)
}

export async function confirmCreation(page) {
  await watchCreation(page)
  await page.getByRole('button', { name: 'Confirm', exact: true }).click()
  await expectCreated(page)
}
