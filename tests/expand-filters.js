import { expect } from '@playwright/test'

/** Filters collapse when navigating back to a list. Keep restored selections intact. */
export async function expandFilters(page, name = 'List filters') {
  const toggle = page.getByRole('button', { name, exact: true })
  await expect(toggle).toBeVisible()
  if (await toggle.getAttribute('aria-expanded') === 'false') await toggle.click()
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
}
