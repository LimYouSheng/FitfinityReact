import { expect } from '@playwright/test'

// Existing workflow scenarios expand the destination category before using its link.
// Sidebar-default scenarios do not call this helper.
export async function expandSidebarSection(page, label, { keepOpen = false } = {}) {
  await expect(page.locator('.portal-shell')).toHaveAttribute('aria-busy', 'false')
  const menu = page.getByRole('button', { name: 'Open navigation' })
  const openedHere = await menu.isVisible() && !(await page.locator('.sidebar').getAttribute('class')).includes('mobile-open')
  if (openedHere) {
    await menu.click()
    await expect(menu).toHaveAttribute('aria-expanded', 'true')
    await expect(page.locator('.sidebar')).toHaveClass(/mobile-open/)
  }
  const group = page.locator('.sidebar .nav-group').filter({ has: page.getByRole('button', { name: label, exact: true, includeHidden: true }) })
  if (await group.count()) {
    const toggle = group.locator('.nav-group-toggle')
    await expect(toggle).toHaveCount(1)
    if (await toggle.getAttribute('aria-expanded') === 'false') await toggle.click()
    await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  }
  const destination = page.locator('.sidebar nav').getByRole('button', { name: label, exact: true })
  await destination.scrollIntoViewIfNeeded()
  await expect(destination).toBeInViewport()
  if (openedHere && !keepOpen) {
    const sidebar = await page.locator('.sidebar').boundingBox()
    const viewport = page.viewportSize()
    await page.getByRole('button', { name: 'Close navigation', exact: true }).click({ position: { x: (sidebar.x + sidebar.width + viewport.width) / 2, y: viewport.height / 2 } })
    await expect(page.locator('.sidebar')).not.toHaveClass(/mobile-open/)
  }
}
