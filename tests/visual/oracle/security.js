import { expect } from '@playwright/test'

export async function checkSignOut(page, theme) {
  const dialog = page.getByRole('dialog', { name: 'Sign out?' })
  const confirm = dialog.getByRole('button', { name: 'Sign Out' })
  const cancel = dialog.getByRole('button', { name: 'Cancel' })
  const fill = theme === 'dark' ? 'rgb(255, 255, 255)' : 'rgb(41, 41, 41)'
  await expect(confirm).toBeEnabled()
  await expect(cancel).toBeEnabled()
  await expect(confirm).toHaveCSS('background-color', fill)
  await expect(confirm).toHaveCSS('color', theme === 'dark' ? 'rgb(24, 24, 24)' : 'rgb(255, 255, 255)')
  await expect(cancel).not.toHaveCSS('background-color', fill)
  expect((await confirm.boundingBox()).x).toBeGreaterThan((await cancel.boundingBox()).x)
}

export async function security({ id, page, open, data, tab, click, button, theme }) {
  if (id === 283) {
    await open('admins/jamie')
    await click('Open profile menu')
    await page.getByRole('menuitem', { name: 'Sign Out' }).click()
    return checkSignOut(page, theme)
  }

  if ([285, 293, 295].includes(id)) {
    await open('admins/jamie')
    await tab('Permissions')
    const danger = page.getByRole('region', { name: 'Danger Zone' })
    await expect(page.locator('.approval-group button[aria-expanded="false"]')).toHaveCount(3)
    await expect(page.getByRole('checkbox')).toHaveCount(0)
    const toggle = danger.getByRole('button', { name: 'Danger Zone' })
    await expect(toggle).toHaveCSS('filter', 'none')
    await expect(toggle).toHaveCSS('color', theme === 'dark' ? 'rgb(255, 148, 165)' : 'rgb(161, 23, 52)')
    if (id === 293) return
    if (id === 295) {
      const defaults = page.getByRole('region', { name: 'Default', exact: true })
      await defaults.getByRole('button', { name: 'Default' }).click()
      await expect(defaults.getByRole('heading', { level: 4 })).toHaveText(['Clients', 'Trainers', 'Sessions', 'Packages', 'Sharing'])
      await expect(defaults.getByRole('checkbox', { checked: true })).toHaveCount(15)
      await expect(page.getByRole('checkbox')).toHaveCount(15)
      await expect(defaults.getByRole('checkbox', { name: 'Share session PDFs and recordings', exact: true })).toBeChecked()
      await expect(toggle).toHaveAttribute('aria-expanded', 'false')
      return
    }
    await toggle.click()
    const grant = danger.getByRole('checkbox', { name: /^Reset Trainer Authenticators/ })
    await expect(grant).not.toBeChecked()
    await click('Edit')
    await grant.check()
    await toggle.click()
    await expect(grant).toBeHidden()
    await toggle.click()
    await expect(grant).toBeChecked()
    await click('Save')
    const dialog = page.getByRole('dialog', { name: 'Update permissions?' })
    await expect(dialog).toContainText('sign Jamie Tan out on all devices')
    await dialog.getByRole('button', { name: 'Save' }).click()
    await expect(page.getByText('Permissions updated.', { exact: true })).toBeVisible()
    await click('Dismiss notification')
    await expect(page.locator('.notification-banner')).toHaveCount(0)
    await expect(grant).toBeDisabled()
    await expect(grant).toBeChecked()
    await expect(danger.getByRole('checkbox', { checked: false })).toHaveCount(3)
    return
  }
  const delegated = [287, 289, 291].includes(id)
  if (delegated) {
    data.users.find(user => user.id === 'jamie').dangerZone = {
      trainerRates: false, remuneration: false, trainerGrants: false, resetTrainerAuthenticators: true,
    }
  }
  const trainer = delegated || [263, 267, 279].includes(id)
  const pending = [265, 267, 271].includes(id)
  if (id === 267) data.trainers.find(row => row.id === 't1').awaitingFirstSignIn = true
  if (pending) data.pendingAuthenticatorSetup = [trainer ? 'trainer/t1' : 'admin/jamie']
  await open(trainer ? 'trainers/t1' : 'admins/jamie', delegated ? 'jamie' : 'u-owner')
  await tab('Security')
  if (id === 267) {
    await expect(page.getByText('Pending', { exact: true })).toBeVisible()
    await expect(page.getByText('Waiting for the trainer’s first sign-in')).toBeVisible()
  }
  const reset = button('Reset')
  const status = button(pending ? 'Setup pending' : id === 281 ? 'Reset unavailable' : 'Authenticator registered')
  await expect(status).toBeVisible()
  await expect(status).toHaveText('')
  const arrow = reset.locator('svg path')
  await expect(arrow).toHaveAttribute('d', /.+/)
  expect(await arrow.getAttribute('d')).not.toBe(await status.locator('svg path').getAttribute('d'))
  if (pending || id === 281) await expect(reset).toBeDisabled()
  else await expect(reset).toBeEnabled()

  if (id === 269 || id === 271) {
    await status.click()
    const banner = page.locator('.notification-info')
    await expect(banner.getByRole('status')).toHaveText(pending
      ? 'The staff member must set up their authenticator at next sign-in.'
      : 'This staff member has set up their authenticator.')
    await banner.hover()
    await expect(banner).toHaveAttribute('data-timed', 'false')
    return
  }
  if (![273, 275, 277, 279, 289, 291].includes(id)) return

  await reset.click()
  const dialog = page.getByRole('dialog', { name: 'Reset Authenticator?' })
  const confirm = dialog.getByRole('button', { name: 'Reset', exact: true })
  await expect(confirm).toBeDisabled()
  if (id === 273) return
  if (delegated) await expect(dialog.getByLabel('Owner authenticator code')).toHaveCount(0)
  await dialog.getByLabel(delegated ? 'Your authenticator code' : 'Owner authenticator code').fill('123456')
  await expect(confirm).toBeEnabled()
  if (id === 275 || id === 289) return
  await confirm.click()
  await expect(dialog).toHaveCount(0)
  await expect(reset).toBeDisabled()
  if (id === 279) {
    await expect(button('Reset unconfirmed').locator('.status-badge.red')).toBeVisible()
    await expect(page.getByRole('alert')).toContainText('Reset unconfirmed')
    await click('Dismiss notification')
    await expect(page.locator('.notification-banner')).toHaveCount(0)
  } else {
    await expect(button('Setup pending').locator('.status-badge.amber')).toBeVisible()
    const banner = page.locator('.notification-success')
    await expect(banner.getByRole('status')).toHaveText('Authenticator reset. Setup required at next sign-in.')
    await banner.hover()
    await expect(banner).toHaveAttribute('data-timed', 'false')
  }
}
