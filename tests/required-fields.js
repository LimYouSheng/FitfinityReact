import { expect } from '@playwright/test'
import { waitForDialogLayout } from './dialog-layout.js'

export async function expectRequiredFieldHighlights(page, count) {
  await waitForDialogLayout(page.locator('.onboarding-step-body'))
  for (const marker of await page.locator('.onboarding-step-body .onboarding-required').all()) {
    await expect(marker).toHaveText('*')
    const sameLine = await marker.evaluate(element => {
      const text = element.parentElement.firstChild
      const range = document.createRange()
      range.selectNodeContents(text)
      const last = Array.from(range.getClientRects()).at(-1)
      const star = element.getBoundingClientRect()
      return Boolean(last && star.top < last.bottom && star.bottom > last.top)
    })
    expect(sameLine, 'Required asterisk must stay beside the label').toBe(true)
  }
  const fields = page.locator('.onboarding-step-body :is(input,select,textarea)[aria-required="true"]')
  await expect(fields).toHaveCount(count)
  for (const field of await fields.all()) {
    await expect(field).toHaveAttribute('required', '')
    const invalid = await field.getAttribute('aria-invalid') === 'true'
    if (await field.evaluate(element => Boolean(element.closest('.create-card')))) {
      const phone = field.locator('xpath=ancestor::*[contains(@class,"onboarding-phone-grid")]')
      const border = await phone.count() ? phone : field
      const highlighted = await border.evaluate(element => element.matches('[aria-invalid=true], :has([aria-invalid=true])'))
      await expect(border).toHaveCSS('border-top-color', highlighted ? 'rgb(235, 83, 116)' : 'rgb(59, 66, 81)')
      continue
    }
    const empty = !(await field.inputValue()).trim()
    const normal = await field.evaluate(element => element.tagName === 'SELECT' ? 'rgb(52, 58, 71)' : 'rgb(58, 63, 75)')
    await expect(field).toHaveCSS('border-top-color', invalid ? 'rgb(238, 128, 147)' : empty ? 'rgb(150, 80, 110)' : normal)
  }
}

export async function fillClientRequiredFields(page, prefix = 'Client', email = `${prefix.toLowerCase().replace(/ /g, '-')}@example.com`) {
  await page.getByLabel(`${prefix} phone number`, { exact: true }).fill('91234567')
  await page.getByLabel(`${prefix} email`, { exact: true }).fill(email)
  await page.getByLabel(`${prefix} birthday`, { exact: true }).fill('1990-01-02')
  await page.getByLabel(`${prefix} gender`, { exact: true }).selectOption('Female')
  await page.getByLabel(`${prefix} emergency contact name`, { exact: true }).fill('Emergency Contact')
  await page.getByLabel(`${prefix} emergency contact phone number`, { exact: true }).fill('98765432')
}
