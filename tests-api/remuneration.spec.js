import { apiRequest, test, expect, signIn, read, post, account, freshContext, confirm, checkQuietReturn } from './fixtures.js'

/** Bounded private reads require the same current-session binding as the application. */
async function readBound(page, path) {
  const session = await read(page, '/auth/session')
  const response = await apiRequest(page, 'GET', path, { headers: {
    Origin: new URL(page.url()).origin, 'X-CSRF-Token': session.csrfToken,
  } })
  expect(response.status()).toBe(200)
  return response.json()
}

// The client binds fetch during sign-in. Hold only the next real detail
// response once the cycle is selected, before any approval is confirmed.
async function holdBatchDetail(page) {
  await page.addInitScript(() => {
    const fetch = window.fetch.bind(window)
    const gate = new Promise(resolve => { window.releaseReview = resolve })
    window.fetch = async (url, options) => {
      const response = await fetch(url, options)
      if (window.reviewCycle && options?.method === 'GET' && String(url).includes('/api/remuneration/' + window.reviewCycle + '/')) {
        window.reviewCycle = null
        window.reviewHeld = response.status
        await gate
      }
      return response
    }
  })
}

async function reviewBatch(page, info, cycle) {
  const choose = async button => info.project.use.hasTouch ? button.tap() : button.click()
  const action = name => page.getByRole('button', { name, exact: true })
  await choose(action('Show remuneration amounts'))
  await page.evaluate(cycle => { window.reviewCycle = cycle }, cycle)
  const dialog = page.getByRole('dialog', { name: 'Approve all remuneration?' })
  const accept = dialog.getByRole('button', { name: 'Confirm', exact: true })
  try {
    await choose(action('Approve All'))
    await expect(dialog).toBeVisible()
    await expect(accept).toBeDisabled()
    await expect(accept.locator('.saving-spinner')).toBeVisible()
    await expect(page.locator('.saving-spinner')).toHaveCount(1)
    expect(await page.locator('.remuneration-page').evaluate(node => Boolean(node.closest('[inert]')))).toBe(true)
    await expect.poll(() => page.evaluate(() => window.reviewHeld)).toBe(200)
    await choose(dialog.getByRole('button', { name: 'Cancel' }))
    await choose(action('Hide remuneration amounts'))
    await expect(page.locator('.remuneration-totals')).toContainText('••••')
    await expect(dialog).toHaveCount(0)
    await choose(action('Show remuneration amounts'))
    await choose(action('Approve All'))
    // A new approval must be ready without waiting for the cancelled response.
    await expect(accept).toBeEnabled()
  } finally { await page.evaluate(() => window.releaseReview()) }
  await expect(accept).toBeEnabled()
  await expect(dialog.locator('.review-pay')).toContainText('Total')
  await choose(dialog.getByRole('button', { name: 'Cancel' }))
  await choose(action('Hide remuneration amounts'))
}

async function open(page, info, purpose) {
  if (purpose === 'pay') await holdBatchDetail(page)
  await signIn(page, 'owner', account(purpose), '/#/remuneration')
  const trainer = (await read(page, '/api/directory')).trainers.find(t => t.name === `${info.project.name} ${purpose} Trainer`)
  expect(trainer).toBeTruthy()
  // Read bounded cycle pages and this trainer's review, not the legacy all-trainer matrix.
  let review, cycle
  for (let number = 1; !review; number++) {
    const cycles = await readBound(page, `/api/portal/remuneration-cycles?page=${number}`)
    for (const item of cycles.items) {
      const candidate = await read(page, `/api/remuneration/${item.key}/${trainer.id}`)
      if (candidate.sessions === 2) { review = candidate; cycle = item.key; break }
    }
    if (number >= cycles.pageCount) break
  }
  expect(review).toBeTruthy()
  const [year, month] = cycle.split('-')
  const filters = page.getByRole('button', { name: 'List filters' })
  await filters.click()
  await expect(page.getByLabel('Year', { exact: true }).locator('option[value="' + year + '"]')).toHaveCount(1)
  await page.getByLabel('Year', { exact: true }).selectOption(year)
  await page.getByLabel('Month', { exact: true }).selectOption(month)
  const cycleRow = page.getByRole('button', { name: 'View pay cycle ' + cycle })
  await expect(cycleRow).toBeVisible()
  const status = page.getByLabel('Cycle status', { exact: true })
  await status.selectOption('current')
  await expect(page.getByText('No matching pay cycles.')).toBeVisible()
  await status.selectOption('closed')
  await expect(cycleRow).toBeVisible()
  await filters.click()
  await expect(filters).toHaveText('3 filters')
  await cycleRow.click()
  await expect(page.getByRole('button', { name: /^Ready / })).toBeVisible()
  const overview = await readBound(page, `/api/portal/remuneration?cycle=${cycle}`)
  expect(overview.trainers.some(row => row.trainerId !== trainer.id)).toBe(true)
  if (purpose === 'pay') await reviewBatch(page, info, cycle)
  await page.goto(`/#/remuneration/${cycle}/${trainer.id}`)
  await expect(page.getByRole('heading', { name: trainer.name, exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Show remuneration amounts' }).click()
  await expect(page.getByRole('button', { name: 'Approve Remuneration', exact: true })).toBeEnabled()
  return { trainer, cycle, review }
}

test('Owner approval survives fresh Trainer login with original amounts and Admin financial denial', async ({ page, browser }, info) => {
  const { trainer, cycle, review } = await open(page, info, 'pay')
  const response = page.waitForResponse(r => r.url().endsWith(`/api/remuneration/${cycle}/${trainer.id}/approval`) && r.request().method() === 'POST')
  await confirm(page, 'Approve Remuneration')
  expect((await response).status()).toBe(200)
  await expect(page.getByText('Approved', { exact: true })).toBeVisible()
  await page.reload()
  await expect(page.getByText('Approved', { exact: true })).toBeVisible()
  const context = await freshContext(browser, page), staff = await context.newPage()
  await signIn(staff, 'trainer', `${info.project.name}-pay@example.test`, `/#/remuneration/${cycle}`)
  const views = await read(staff, '/api/remuneration')
  expect(views.every(v => v.trainers.every(r => r.trainerId === trainer.id))).toBe(true)
  await staff.goto(`/#/remuneration/${cycle}`)
  await expect(staff.getByText('Approved', { exact: true })).toBeVisible()
  await expect(staff.getByRole('button', { name: 'Approve Remuneration', exact: true })).toHaveCount(0)
  const saved = await read(staff, `/api/remuneration/${cycle}/${trainer.id}`)
  expect(saved).toMatchObject({ amountCents: review.amountCents, minutes: review.minutes, sessions: 2, status: 'Approved' })
  await context.close()
  const adminContext = await freshContext(browser, page), admin = await adminContext.newPage()
  await signIn(admin, 'admin', account('pay', 'admin'), '/#/account')
  await expect(admin.getByRole('heading', { name: 'pay admin', exact: true })).toBeVisible()
  expect((await apiRequest(admin, 'GET', '/api/remuneration')).status()).toBe(403)
  expect((await apiRequest(admin, 'GET', `/api/remuneration/${cycle}/${trainer.id}`)).status()).toBe(403)
  expect((await post(admin, `/api/remuneration/${cycle}/${trainer.id}/approval`, { revision: review.revision })).status()).toBe(403)
  await adminContext.close()
})

test('changed rates reject stale UI approval and Trainer cannot read foreign pay or Owner receipts', async ({ page, browser }, info) => {
  const { trainer, cycle, review } = await open(page, info, 'paystale')
  // Freeze the reviewed amount in the open confirmation before a competing write.
  await page.getByRole('button', { name: 'Approve Remuneration', exact: true }).click()
  // An open financial decision is different from viewing the cached cycle.
  const dialog = page.getByRole('dialog')
  const confirmReview = dialog.getByRole('button', { name: 'Confirm', exact: true })
  await expect(confirmReview).toBeEnabled()
  const reviewed = await dialog.innerText()
  await checkQuietReturn(page, `/api/remuneration/${cycle}/${trainer.id}`, async () => {
    await expect(confirmReview).toBeDisabled()
    await expect(dialog.getByRole('button', { name: 'Cancel', exact: true })).toBeEnabled()
    expect(await dialog.innerText()).toBe(reviewed)
  })
  await expect(confirmReview).toBeEnabled()
  expect(await page.evaluate(() => window.flash)).toEqual([])
  const changed = await post(page, `/api/trainers/${trainer.id}/rates`, { expectedVersion: trainer.version, rates: { peak: 12345, offPeak: 6789 } })
  expect(changed.status()).toBe(200)
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm', exact: true }).click()
  await expect(page.getByRole('alert')).toHaveText('Remuneration approval wasn’t saved because the record changed or is read-only.')
  expect((await read(page, `/api/remuneration/${cycle}/${trainer.id}`)).status).toBe('Pending approval')
  await page.reload()
  await expect(page.getByRole('button', { name: 'Approve Remuneration', exact: true })).toBeEnabled()
  await expect(page.getByRole('button', { name: 'Hide remuneration amounts' })).toBeVisible()
  const revisedTotal = review.rows.reduce((sum, row) => sum + (row.band === 'peak' ? 12345 : 6789), 0)
  await expect(page.getByText(new Intl.NumberFormat('en-SG', { style: 'currency', currency: 'SGD' }).format(revisedTotal / 100), { exact: true })).toBeVisible()
  await confirm(page, 'Approve Remuneration')
  await expect(page.getByText('Approved', { exact: true })).toBeVisible()
  const foreign = (await readBound(page, `/api/portal/remuneration?cycle=${cycle}`)).trainers.find(r => r.trainerId !== trainer.id)
  expect(foreign).toBeTruthy()
  const context = await freshContext(browser, page), staff = await context.newPage()
  await signIn(staff, 'trainer', `${info.project.name}-paystale@example.test`)
  expect((await apiRequest(staff, 'GET', `/api/remuneration/${cycle}/${foreign.trainerId}`)).status()).toBe(404)
  expect((await post(staff, `/api/remuneration/${cycle}/${trainer.id}/approval`, { revision: review.revision })).status()).toBe(403)
  expect((await apiRequest(staff, 'GET', `/api/remuneration-approvals/${crypto.randomUUID()}`)).status()).toBe(403)
  await context.close()
})

for (const recovery of ['inline', 'refresh']) test(`lost committed approval uses ${recovery} recovery with one original write`, async ({ page, browser }, info) => {
  await page.addInitScript(() => {
    const fetch = window.fetch.bind(window)
    // Hold delivery of the real receipt without intercepting or rerouting the request.
    const gate = new Promise(resolve => { window.releasePayReceipt = resolve })
    let lost = false
    window.fetch = async (url, options) => {
      const response = await fetch(url, options)
      if (!lost && options?.method === 'POST' && /\/api\/remuneration\/[^/]+\/[^/]+\/approval$/.test(String(url)) && response.ok) {
        lost = true
        await response.clone().text()
        throw new TypeError('Lost committed approval')
      }
      if (lost && options?.method === 'GET' && String(url).includes('/api/remuneration-approvals/')) await gate
      return response
    }
  })
  const purpose = recovery === 'refresh' ? 'payrefresh' : 'payloss'
  const { trainer, cycle, review } = await open(page, info, purpose)
  const writes = []
  page.on('request', request => {
    if (request.method() === 'POST' && /\/api\/remuneration\/.*\/approval$/.test(request.url())) writes.push(request)
  })
  try {
    const receipt = page.waitForResponse(response => response.request().method() === 'GET' && response.url().includes('/api/remuneration-approvals/'))
    await confirm(page, 'Approve Remuneration')
    const response = await receipt
    expect(writes).toHaveLength(1)
    expect(new URL(writes[0].url()).pathname).toBe(`/api/remuneration/${cycle}/${trainer.id}/approval`)
    const key = await writes[0].headerValue('Idempotency-Key')
    expect(key).toBeTruthy()
    expect(new URL(response.url()).pathname).toBe(`/api/remuneration-approvals/${key}`)
    expect(response.status()).toBe(200)
    const saving = page.getByRole('dialog').getByRole('button', { name: 'Confirm', exact: true })
    await expect(saving).toBeDisabled()
    await expect(saving.locator('.saving-spinner')).toBeVisible()
    if (recovery === 'refresh') await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect(page.getByRole('button', { name: 'Check original remuneration approval', exact: true })).toHaveCount(0)
  } finally {
    await page.evaluate(() => window.releasePayReceipt())
  }
  await expect(page.getByText('Approved', { exact: true })).toBeVisible()
  expect(writes).toHaveLength(1)
  const context = await freshContext(browser, page), staff = await context.newPage()
  await signIn(staff, 'trainer', `${info.project.name}-${purpose}@example.test`)
  const saved = await read(staff, `/api/remuneration/${cycle}/${trainer.id}`)
  expect(saved).toMatchObject({ amountCents: review.amountCents, sessions: 2, status: 'Approved' })
  await context.close()
})
