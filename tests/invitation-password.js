import { expect } from '@playwright/test'

// SignInPage moves focus to the heading after rendering the challenge.
// On WebKit an earlier fill can lose the first input to that focus change.
export async function chooseInvitationPassword(page, value) {
  const heading = page.getByRole('heading', { name: 'Choose a new password', exact: true })
  await expect(heading).toBeVisible()
  await expect(heading).toBeFocused()
  const password = page.getByLabel('New password', { exact: true })
  const confirmation = page.getByLabel('Confirm new password', { exact: true })
  await password.fill(value)
  await confirmation.fill(value)
  await expect(password).toHaveValue(value)
  await expect(confirmation).toHaveValue(value)
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
}
