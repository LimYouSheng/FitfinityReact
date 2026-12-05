import { test, expect, signIn, account } from './fixtures.js'

test('login warms account values and repeated profile navigation reuses fresh reads without document reloads', async ({ page }, info) => {
  const reads = [], documents = []
  let warmedContent = false
  page.on('request', request => {
    const url = new URL(request.url())
    if (request.resourceType() === 'document') documents.push(url.pathname)
    if (request.method() === 'GET' && (url.pathname.startsWith('/api/') || ['/me', '/auth/email-change'].includes(url.pathname))) reads.push(url.pathname + url.search)
  })
  page.on('response', response => {
    if (new URL(response.url()).pathname === '/api/portal/content' && response.ok()) warmedContent = true
  })
  await signIn(page, 'owner', account('ownerprofile'))
  await expect.poll(() => warmedContent).toBe(true)
  const initial = [...reads]
  expect(initial.filter(path => path === '/api/owner-profile')).toHaveLength(1)
  expect(initial.filter(path => path === '/auth/email-change')).toHaveLength(1)
  expect(initial).not.toContain('/api/directory')
  expect(initial).not.toContain('/api/exercise-library')
  const documentCount = documents.length
  for (let visit = 0; visit < 2; visit++) {
    await page.getByRole('button', { name: 'Open profile menu', exact: true }).click()
    await page.getByRole('menuitem', { name: 'My Profile', exact: true }).click()
    await expect(page.getByRole('region', { name: 'Owner login email' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Edit', exact: true })).toBeEnabled()
    await page.getByRole('button', { name: 'Home', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Owner Dashboard', exact: true })).toBeVisible()
  }
  expect(reads).toEqual(initial)
  expect(documents).toHaveLength(documentCount)
  await info.attach('cold-login-and-revisit-reads', { body: JSON.stringify({ initial, afterRevisits: reads, documentCount }, null, 2), contentType: 'application/json' })
})
