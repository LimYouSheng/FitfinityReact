import { test, expect, signIn, read, account, freshContext } from './fixtures.js'

for (const verifier of ['Owner', 'Admin']) test(`Owner starts an Admin email change and the ${verifier} verifies it`, async ({ page, browser }, info) => {
  const purpose = verifier === 'Owner' ? 'admincreate' : 'interrupted'
  const original = account(purpose, 'admin')
  const address = `${info.project.name}-managed-by-${verifier.toLowerCase()}@example.test`
  await signIn(page, 'owner', account(purpose), '/#/admins')
  const admin = (await read(page, '/api/staff/admins')).find(row => row.details.email === original)
  expect(admin).toBeTruthy()
  await page.goto(`/#/admins/${admin.id}`)
  await page.getByRole('button', { name: 'Change Login Email', exact: true }).click()
  await page.getByLabel('New Admin login email', { exact: true }).fill(address)
  await page.getByRole('button', { name: 'Send code', exact: true }).click()
  await page.getByRole('dialog', { name: 'Change login email?' }).getByRole('button', { name: 'Confirm', exact: true }).click()
  await expect(page.getByLabel('Email verification code')).toBeVisible()
  const details = () => read(page, `/api/staff/admins/${admin.id}`)
  expect((await details()).details.email).toBe(original)
  const other = verifier === 'Admin' ? await freshContext(browser, page) : null
  try {
    const target = other ? await other.newPage() : page
    if (other) {
      await signIn(target, 'admin', original, '/#/account')
      await target.getByRole('button', { name: 'Change Login Email' }).click()
    }
    const verification = target.getByRole('region', { name: 'Email verification' })
    await expect(verification).toContainText(address)
    await verification.getByLabel('Email verification code').fill('100001')
    await verification.getByRole('button', { name: 'Verify Email', exact: true }).click()
    if (other) await expect(target.getByRole('button', { name: 'Sign In', exact: true })).toBeVisible()
    else {
      // The pending address is already visible inside the verification form.
      await expect(verification).toHaveCount(0)
      await expect(page.getByRole('button', { name: 'Change Login Email', exact: true })).toBeVisible()
      await expect(page.locator('.profile-fields').getByText(address, { exact: true })).toBeVisible()
    }
    expect((await details()).details.email).toBe(address)
    expect((await read(page, '/me')).user.role).toBe('owner')
  } finally { await other?.close() }
})
