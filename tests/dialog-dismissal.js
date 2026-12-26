import { expect } from '@playwright/test'
import { waitForDialogLayout } from './dialog-layout.js'

export async function checkProtectedDialog(page, hasTouch, dialog) {
  await waitForDialogLayout(dialog)
  if (hasTouch) await page.touchscreen.tap(4, 4)
  else await page.mouse.click(4, 4)
  await page.keyboard.press('Escape')
  await expect(dialog).toBeVisible()
  await expect(page.locator('[role=dialog]:visible')).toHaveCount(1)
}

// Exercise real touch events on WebKit, including the compatibility mouse events.
export async function checkCreationDraft(page, hasTouch, field, value, packageOnly = false) {
  const dialog = page.getByRole('dialog', { name: /^Add (Client|Trainer|Admin|Package)/ })
  const leave = page.getByRole('dialog', { name: 'Leave without saving?' })
  const press = control => hasTouch ? control.tap() : control.click()
  const shade = () => hasTouch ? page.touchscreen.tap(4, 4) : page.mouse.click(4, 4)
  await waitForDialogLayout(dialog)
  if (!packageOnly) {
    await press(field)
    await expect(field).toBeFocused()
    const email = dialog.locator('input[type=email]').first()
    await press(email)
    await expect(email).toBeFocused()
  }
  const menu = dialog.getByLabel(packageOnly ? 'Weekly frequency' : / gender$/i).first()
  await press(menu)
  await expect(menu).toHaveAttribute('aria-expanded', 'true')
  // The card must not become a second scroll container while a menu is open.
  await expect(dialog).toHaveCSS('overflow-y', 'clip')
  await expect(dialog).toHaveJSProperty('scrollTop', 0)
  await shade()
  await expect(dialog).toHaveJSProperty('scrollTop', 0)
  await expect(menu).toHaveAttribute('aria-expanded', 'false')
  await expect(leave).toHaveCount(0)
  const date = packageOnly ? field : dialog.getByLabel(/ birthday$/i).first()
  await press(date)
  await expect(page.locator('.date-calendar')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('.date-calendar')).toHaveCount(0)
  await checkProtectedDialog(page, hasTouch, dialog)
  await expect(leave).toHaveCount(0)
  await expect(field).toHaveValue(value)
}
