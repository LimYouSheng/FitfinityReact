import { chooseInvitationPassword } from '../tests/invitation-password.js'
import { expect, signOut } from './fixtures.js'

const button = (page, name) => page.getByRole('button', { name, exact: true })
const field = (page, name) => page.getByLabel(name, { exact: true })

export async function enterInvitedAccount(page, email, name) {
  await button(page, 'Home').click()
  await signOut(page)
  await field(page, 'Email').fill(email)
  await field(page, 'Password').fill('browser-test-password-only')
  await button(page, 'Sign In').click()
  await chooseInvitationPassword(page, 'enrolled-journey-passphrase')
  await expect(field(page, 'Authenticator setup key')).toBeVisible()
  const alternate = await page.context().newPage()
  await alternate.goto('about:blank')
  await alternate.bringToFront()
  await page.bringToFront()
  await expect(field(page, 'Authenticator setup key')).toBeVisible()
  await expect(field(page, 'Authenticator code')).toBeVisible()
  await alternate.close()
  await field(page, 'Authenticator code').fill('123456')
  await button(page, 'Verify').click()
  await expect(page.getByRole('heading', { name: `Welcome back, ${name}`, exact: true })).toBeVisible()
}
