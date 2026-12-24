import { randomUUID } from 'node:crypto'
import { test, expect, signIn, read, account, freshContext, post } from './fixtures.js'

async function openApprovals(page) {
  const tab = page.getByRole('button', { name: 'Permissions', exact: true })
  await expect(page.getByRole('heading', { name: 'adminapproval admin', exact: true })).toBeVisible()
  if (!await tab.isVisible()) await page.locator('.profile-menu > summary').click()
  await tab.click()
  await expandCategory(page, 'Library & Content')
  await expandCategory(page, 'Danger Zone')
}

async function expandCategory(page, name) {
  const button = page.getByRole('region', { name, exact: true }).getByRole('button', { name, exact: true })
  await expect(button).toHaveAttribute('aria-expanded', 'false')
  await button.click()
}

test('Owner grants persist and restricted content stays read only', async ({ page, browser }) => {
  // Retain this complete multi-account journey; CI traces reach final persistence checks at 30s.
  test.setTimeout(60000)
  await signIn(page, 'owner', account('adminapproval'), '/#/admins')
  const admin = (await read(page, '/api/staff/admins')).find(row => row.details.email === account('adminapproval', 'admin'))
  expect(admin).toBeTruthy()
  await page.goto(`/#/admins/${admin.id}`)
  await openApprovals(page)
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await page.getByRole('checkbox', { name: 'Manage Content', exact: true }).uncheck()
  const danger = page.getByRole('region', { name: 'Danger Zone' })
  const recovery = danger.getByRole('checkbox', { name: /Reset Trainer Authenticators/ })
  await expect(recovery).not.toBeChecked()
  await recovery.check()
  await danger.getByRole('checkbox', { name: /Manage Remuneration/ }).check()
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  const permissionDialog = page.getByRole('dialog', { name: 'Update permissions?', exact: true })
  await expect(permissionDialog).toContainText('sign adminapproval admin out on all devices')
  await permissionDialog.getByRole('button', { name: 'Confirm', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Edit', exact: true })).toBeVisible()
  await page.reload()
  await openApprovals(page)
  await expect(page.getByRole('checkbox', { name: 'Manage Content', exact: true })).not.toBeChecked()
  await expect(danger.getByRole('checkbox', { name: /Manage Remuneration/ })).toBeChecked()
  await expect(recovery).toBeChecked()
  expect((await read(page, `/api/staff/admins/${admin.id}`)).dangerZone).toEqual({ trainerRates: false, remuneration: true, trainerGrants: false, resetTrainerAuthenticators: true })
  const context = await freshContext(browser, page)
  try {
    const adminPage = await context.newPage()
    await signIn(adminPage, 'admin', account('adminapproval', 'admin'), '/#/remuneration')
    const key = `approval/${randomUUID()}`, title = `Reviewed ${randomUUID()}`
    await expect(adminPage.getByRole('button', { name: 'List filters' })).toBeVisible()
    await expect(adminPage.getByRole('button', { name: 'Show remuneration amounts' })).toHaveCount(0)
    await adminPage.getByRole('button', { name: /^View pay cycle / }).first().click()
    await expect(adminPage.getByRole('button', { name: 'Show remuneration amounts' })).toBeVisible()
    const directory = await read(adminPage, '/api/directory')
    expect(directory.remunerationWorkflows).toBe(true)
    expect(directory.trainers.length).toBeGreaterThan(0)
    expect(directory.trainers.every(row => !Object.hasOwn(row, 'peak_rate_cents'))).toBe(true)
    await adminPage.goto('/#/content/new')
    await expect(adminPage.getByText('Content unavailable.', { exact: true })).toBeVisible()
    await expect(adminPage.getByLabel('Content title', { exact: true })).toHaveCount(0)
    const draft = { key, title, body: 'Cannot save this entry', status: 'draft' }
    expect((await post(adminPage, '/api/content', { draft })).status()).toBe(403)
    expect((await read(adminPage, '/api/content')).some(row => row.key === key)).toBe(false)
    expect(await read(adminPage, '/api/admin-requests')).toEqual([])
  } finally { await context.close() }
})

test('blocked catalogue stays readable after reload without a creation action', async ({ page, browser }) => {
  await signIn(page, 'owner', account('admincatalogue'), '/#/admins')
  const admin = (await read(page, '/api/staff/admins')).find(row => row.details.email === account('admincatalogue', 'admin'))
  await page.goto(`/#/admins/${admin.id}`)
  await expect(page.getByRole('heading', { name: 'admincatalogue admin', exact: true })).toBeVisible()
  const tab = page.getByRole('button', { name: 'Permissions', exact: true })
  if (!await tab.isVisible()) await page.locator('.profile-menu > summary').click()
  await tab.click()
  await expandCategory(page, 'Default')
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await page.getByRole('checkbox', { name: 'Manage Package Catalogue', exact: true }).uncheck()
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByRole('dialog', { name: 'Save changes?', exact: true }).getByRole('button', { name: 'Confirm', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Edit', exact: true })).toBeVisible()
  const context = await freshContext(browser, page)
  try {
    const adminPage = await context.newPage()
    await signIn(adminPage, 'admin', account('admincatalogue', 'admin'), '/#/packages')
    const before = (await read(adminPage, '/api/directory')).packages
    expect(before.length).toBeGreaterThan(0)
    await adminPage.reload()
    await expect(adminPage.locator('main')).toContainText(before[0].name)
    await expect(adminPage.getByRole('button', { name: /^(Add|Create) Package$/ })).toHaveCount(0)
    const draft = { name: 'Denied ' + randomUUID(), total: 18, status: 'active' }
    expect((await post(adminPage, '/api/packages', { draft })).status()).toBe(403)
    expect((await read(adminPage, '/api/directory')).packages).toEqual(before)
    expect(await read(adminPage, '/api/admin-requests')).toEqual([])
  } finally { await context.close() }
})


test('blocked client package creation preserves existing purchases', async ({ page, browser }, info) => {
  await signIn(page, 'owner', account('adminpurchase'), '/#/admins')
  const admin = (await read(page, '/api/staff/admins')).find(row => row.details.email === account('adminpurchase', 'admin'))
  await page.goto(`/#/admins/${admin.id}`)
  await expect(page.getByRole('heading', { name: 'adminpurchase admin', exact: true })).toBeVisible()
  const tab = page.getByRole('button', { name: 'Permissions', exact: true })
  if (!await tab.isVisible()) await page.locator('.profile-menu > summary').click()
  await tab.click()
  await expandCategory(page, 'Default')
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await page.getByRole('checkbox', { name: 'Manage Client Packages', exact: true }).uncheck()
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByRole('dialog', { name: 'Save changes?', exact: true }).getByRole('button', { name: 'Confirm', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Edit', exact: true })).toBeVisible()
  const context = await freshContext(browser, page)
  try {
    const adminPage = await context.newPage()
    await signIn(adminPage, 'admin', account('adminpurchase', 'admin'), '/#/clients')
    const before = await read(adminPage, '/api/directory')
    await adminPage.goto('/#/clients/new')
    await expect(adminPage.getByLabel('Client name', { exact: true })).toBeVisible()
    await expect(adminPage.getByRole('checkbox', { name: 'Add package now' })).toHaveCount(0)
    const client = before.clients.find(row => row.name === `${info.project.name} adminpurchase`)
    await adminPage.goto(`/#/clients/${client.id}`)
    await expect(adminPage.getByRole('heading', { name: client.name, exact: true })).toBeVisible()
    const menu = adminPage.locator('details.profile-menu')
    if (await menu.locator('summary').isVisible() && await menu.getAttribute('open') === null) await menu.locator('summary').click()
    await menu.getByRole('button', { name: 'Package', exact: true }).click()
    await expect(adminPage.getByRole('button', { name: /^(Add Package|Deactivate Package|Delete Sessions)/ })).toHaveCount(0)
    const after = await read(adminPage, '/api/directory')
    expect(after.clients.find(row => row.id === client.id).purchases).toEqual(client.purchases)
    expect(await read(adminPage, '/api/admin-requests')).toEqual([])
  } finally { await context.close() }
})
