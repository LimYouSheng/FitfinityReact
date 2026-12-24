import { expandFilters } from './expand-filters.js'
import { test, expect, drawClientSignature, saveClientAndReviewCompletion, selectDemoIdentity, mockPdfSharing } from './fixtures.js'
import { seed } from '../src/data/seed.js'

const KEY = 'fitfinity-m2-demo-db-v4'
const back = page => page.getByRole('button', { name: 'Back', exact: true }).click()
async function tab(page, name) {
  const menu = page.locator('.profile-menu')
  const summary = menu.locator('summary')
  if (await summary.isVisible()) await summary.click()
  await menu.getByRole('button', { name, exact: true }).click()
}
async function fixture(page, customize = () => {}) {
  const data = structuredClone(seed)
  // Explicit ad-hoc date for the existing midnight/signature acceptance cases.
  data.sessions.find(item => item.id === 's1').date = '2026-09-02'
  const source = data.sessions.find(item => item.id === 's0')
  data.sessions.push(...Array.from({ length: 22 }, (_, index) => ({ ...source, id: `physical-history-${index}`, date: '2026-08-01', clientId: 'c1', status: 'completed', sessionNumber: index + 1 })))
  data.contentEntries = [{ id: 'physical-content', title: 'Studio hours', key: 'studio-hours', body: 'Opening hours', status: 'ready', version: 1 }]
  customize(data)
  await page.clock.setFixedTime(new Date('2026-09-02T10:00:00Z'))
  // Seed the complete snapshot before the app loads. Hash navigation keeps its in-memory database.
  await page.addInitScript(({ key, data }) => {
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(data))
  }, { key: KEY, data })
  await page.goto('/#/dashboard')
  await expect(page.getByRole('heading', { name: 'Calendar', exact: true })).toBeVisible()
}

test('M4 Back restores the client history tab, page and scroll position and survives reload', async ({ page }) => {
  await fixture(page)
  await page.goto('/#/clients/c1')
  await tab(page, 'Session History')
  await page.getByRole('button', { name: 'Next', exact: true }).click()
  const list = page.getByLabel('Session History', { exact: true })
  const first = await list.locator('article').first().textContent()
  const view = list.getByRole('button', { name: 'View', exact: true }).last()
  await view.scrollIntoViewIfNeeded()
  const scroll = await page.evaluate(() => window.scrollY)
  await view.click()
  await expect(page.getByRole('heading', { name: 'Session Overview', exact: true })).toBeVisible()
  await back(page)
  await expect(page.getByRole('heading', { name: 'Session History', exact: true })).toBeVisible()
  await expect(page.getByLabel('List pages')).toContainText('Page 2')
  await expect(list.locator('article').first()).toHaveText(first)
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThanOrEqual(Math.max(0, scroll - 50))
  await page.goForward()
  await expect(page.getByRole('heading', { name: 'Session Overview', exact: true })).toBeVisible()
  await page.goBack()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Session History', exact: true })).toBeVisible()
  await expect(page.getByLabel('List pages')).toContainText('Page 2')
})

test('M4 nested trainer to client navigation restores Assigned Clients and its filters', async ({ page }) => {
  await fixture(page)
  await page.goto('/#/trainers/t1')
  await tab(page, 'Assigned Clients')
  await expandFilters(page)
    await page.getByLabel('Search assigned clients').fill('Amanda')
  await page.getByLabel('Assigned client list').getByRole('button', { name: 'View Amanda Lim', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Amanda Lim', exact: true })).toBeVisible()
  await tab(page, 'Session History')
  await page.getByLabel('Session History', { exact: true }).getByRole('button', { name: 'View', exact: true }).first().click()
  await expect(page.getByRole('heading', { name: 'Session Overview', exact: true })).toBeVisible()
  await back(page)
  await expect(page.getByRole('heading', { name: 'Session History', exact: true })).toBeVisible()
  await back(page)
  await expect(page.getByRole('heading', { name: 'Assigned Clients', exact: true })).toBeVisible()
  await expandFilters(page)
    await expect(page.getByLabel('Search assigned clients')).toHaveValue('Amanda')
})

for (const [route, search, query, open, ready] of [
  ['clients', 'Search client', 'Amanda', 'View Amanda Lim', 'Amanda Lim'],
  ['trainers', 'Search trainer', 'Marcus', 'View Marcus Tan', 'Marcus Tan'],
  ['sessions', 'Search sessions', 'Amanda', /View session/, 'Session Overview'],
  ['exercises', 'Search exercises', 'Squat', /View exercise/, 'Exercise details'],
  ['content', 'Search content', 'Studio', 'Edit Studio hours', 'Edit Content'],
]) {
  test(`M4 ${route} retains its search after detail Back`, async ({ page }) => {
    await fixture(page)
    await page.goto(`/#/${route}`)
    await expandFilters(page)
    await page.getByLabel(search, { exact: true }).fill(query)
    await page.getByRole('button', { name: open, exact: typeof open === 'string' }).first().click()
    if (route === 'exercises') await expect(page.locator('.library-summary')).toBeVisible()
    else if (route === 'content') {
      await expect(page.getByLabel('Content title')).toHaveValue('Studio hours')
      await page.getByLabel('Content body').fill('Unsaved opening hours')
    }
    else await expect(page.getByRole('heading', { name: ready, exact: true })).toBeVisible()
    await back(page)
    if (route === 'content') await page.getByRole('dialog', { name: 'Leave without saving?' }).getByRole('button', { name: 'Leave', exact: true }).click()
    await expandFilters(page)
    await expect(page.getByLabel(search, { exact: true })).toHaveValue(query)
  })
}

test('M4 export opens on the gym date and signing opens at the scheduled start for both roles', async ({ page }) => {
  await fixture(page)
  for (const user of ['u-owner', 'u-marcus']) {
    await page.goto('/#/dashboard')
    await selectDemoIdentity(page, user)
    await page.clock.setFixedTime(new Date('2026-09-01T15:59:00Z'))
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await page.goto('/#/sessions/s1')
    await expect(page.getByRole('button', { name: 'Client Sign', exact: true })).toBeDisabled()
    const actions = page.locator('.session-acknowledgement-panel')
    const client = await actions.getByRole('button', { name: 'Client Sign', exact: true }).boundingBox()
    const trainer = await actions.getByRole('button', { name: 'Trainer Sign', exact: true }).boundingBox()
    const row = await actions.locator('.signoff-row').first().boundingBox()
    const helper = page.getByText('Signing opens 2 Sept at 6:00 pm', { exact: true })
    await expect(helper).toBeVisible()
    const note = await helper.boundingBox()
    expect(Math.abs(client.width - trainer.width)).toBeLessThan(1)
    expect(Math.abs(client.x - trainer.x)).toBeLessThan(1)
    expect(Math.abs(trainer.x + trainer.width - row.x - row.width)).toBeLessThan(1)
    expect(client.y + client.height).toBeLessThan(trainer.y)
    expect(note.y).toBeGreaterThanOrEqual(trainer.y + trainer.height)
    await expect(actions.locator('.signoff-row')).toHaveCount(2)
    await expect(page.getByRole('button', { name: 'Export Summary', exact: true })).toBeDisabled()
    await page.clock.setFixedTime(new Date('2026-09-01T16:00:00Z'))
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect(page.getByRole('button', { name: 'Client Sign', exact: true })).toBeDisabled()
    await expect(page.getByRole('button', { name: 'Export Summary', exact: true })).toBeEnabled()
    await page.clock.setFixedTime(new Date('2026-09-02T10:00:00Z'))
    await page.reload()
    await expect(page.getByRole('button', { name: 'Client Sign', exact: true })).toBeEnabled()
    await expect(page.getByRole('button', { name: 'Export Summary', exact: true })).toBeEnabled()
  }
})

test('M4 signed completion updates the progress chart from saved plan loads and survives refresh', async ({ page }) => {
  await fixture(page, data => {
    const session = data.sessions.find(item => item.id === 's1')
    session.exercisePlan = [{ id: 'physical-row', name: 'Physical Test Row', weight: '27.5 kg', reps: '8', rounds: '3' }]
    delete session.exerciseResults
  })
  await page.goto('/#/sessions/s1')
  await page.getByRole('button', { name: 'Client Sign', exact: true }).click()
  await drawClientSignature(page)
  await saveClientAndReviewCompletion(page)
  await page.getByRole('dialog', { name: 'Trainer signature' }).getByRole('button', { name: 'Complete Session', exact: true }).click()
  await expect(page.getByLabel('Session status summary')).toContainText('Completed')
  await page.getByRole('button', { name: 'View Client', exact: true }).click()
  await tab(page, 'Progress')
  await expect(page.locator('.package-purchase-toggle').first()).toHaveAttribute('aria-expanded', 'true')
  await page.getByRole('button', { name: 'Show Physical Test Row progress chart', exact: true }).click()
  await expect(page.locator('.strength-chart-summary')).toContainText('27.5')
  await page.reload()
  await expect(page.getByRole('button', { name: 'Hide Physical Test Row progress chart', exact: true })).toHaveAttribute('aria-expanded', 'true')
  await expect(page.locator('.strength-chart-summary')).toContainText('27.5')
  expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)).packageCreditTransactions.filter(item => item.sessionId === 's1').length, KEY)).toBe(1)
})

test('M4 package setup accepts a custom integer and blocks fractional and out-of-range input', async ({ page }) => {
  await fixture(page)
  await page.goto('/#/packages/new')
  await page.getByLabel('Package name').fill('Physical custom package')
  const count = page.getByLabel('Package session count')
  for (const invalid of ['0', '366', '1.5']) {
    await count.fill(invalid)
    await page.getByRole('button', { name: 'Create Package', exact: true }).click()
    await expect(count).toHaveValue(invalid)
    await expect(page.getByText('Enter a whole number from 1 to 365.')).toBeVisible()
  }
  await count.fill('18')
  await page.getByLabel('Package validity in days').fill('135')
  await page.getByRole('button', { name: 'Create Package', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Create Package?' })
  await expect(dialog).toContainText('18 sessions over 135 days')
  await dialog.getByRole('button', { name: 'Confirm', exact: true }).click()
  await page.locator('[data-created-row]').click()
  await expect(page.getByRole('heading', { name: 'Package details' })).toBeVisible()
  await expect(page).toHaveURL(/#\/packages\/(?!new$)[^/]+$/)
  await page.reload()
  await expect(page.locator('.package-details')).toContainText('18')
  await expect(page.locator('.package-details')).toContainText('135 days')
})


// Six exercises with 25 records each. Seven loads fit below the branded chart
// per page. Both delivery paths must contain all four pages per exercise.
const progressPageCount = 6 * 4
const audit = page => page.evaluate(key => JSON.parse(localStorage.getItem(key)).progressReportEvents ?? [], KEY)

test('M4 owner shares a complete progress PDF and retains its audit after reload', async ({ page }) => {
  await fixture(page)
  await page.goto('/#/clients/c1')
  await expect(page.getByText('Renewal status', { exact: true })).toHaveCount(0)
  await expect(page.getByText('Renewal History', { exact: true })).toHaveCount(0)
  await tab(page, 'Progress')
  await mockPdfSharing(page)
  const report = page.getByLabel('Strength progress', { exact: true })
  await expect(report.getByRole('button', { name: /download|history/i })).toHaveCount(0)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(await page.evaluate(() => window.__pdfShares)).toEqual([])
  await report.getByRole('button', { name: 'Share Progress Report PDF' }).click()
  await expect.poll(() => audit(page)).toHaveLength(1)
  const events = await audit(page)
  expect(events[0]).toMatchObject({ kind: 'pdf_share_opened', clientId: 'c1', packageId: 'client-package-c1',
    by: { id: 'u-owner', name: 'Chau' }, at: '2026-09-02T10:00:00.000Z' })
  const files = await page.evaluate(() => window.__pdfShares)
  expect(files).toHaveLength(1)
  expect(files[0]).toMatchObject({ name: 'amanda-lim-progress-report.pdf', type: 'application/pdf', active: true,
    keys: ['files'], header: '%PDF-1.4\n', eof: true, images: progressPageCount, sha256: expect.stringMatching(/^[a-f0-9]{64}$/) })
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.reload()
  await expect(report).toBeVisible()
  expect(await audit(page)).toEqual(events)
  await expect(report.getByRole('button', { name: /download|history/i })).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false)
})

test('M4 trainer report activity retains its actor and purchase without displaying history', async ({ page }) => {
  await fixture(page)
  await selectDemoIdentity(page, 'u-marcus')
  await page.goto('/#/clients/c1')
  await tab(page, 'Progress')
  await expect(page.getByRole('button', { name: /Download Progress|Export.*History/i })).toHaveCount(0)
  await mockPdfSharing(page)
  await page.getByRole('button', { name: 'Share Progress Report PDF' }).click()
  await expect.poll(() => audit(page)).toHaveLength(1)
  const saved = await audit(page)
  expect(saved[0]).toMatchObject({ kind: 'pdf_share_opened', clientId: 'c1', packageId: 'client-package-c1', by: { name: 'Marcus Tan' } })
  await selectDemoIdentity(page, 'u-owner')
  await page.goto('/#/clients/c2')
  await tab(page, 'Progress')
  await expect(page.getByRole('button', { name: /Export.*History/i })).toHaveCount(0)
  expect(await audit(page)).toEqual(saved)
})

test('M4 cancelled file sharing is not logged and retrying failed share history does not share again', async ({ page }) => {
  await fixture(page)
  await page.goto('/#/clients/c1')
  await tab(page, 'Progress')
  await expect(page.locator('.package-purchase-toggle').first()).toHaveAttribute('aria-expanded', 'true')
  await mockPdfSharing(page, { outcomes: ['AbortError'] })
  const dialog = page.getByRole('dialog', { name: 'Share Progress Report' })
  await expect(dialog).toHaveCount(0)
  const share = page.getByRole('button', { name: 'Share Progress Report PDF', exact: true })
  await share.waitFor({ state: 'visible' })
  await share.click()
  await expect.poll(() => page.evaluate(() => window.__pdfShares.length)).toBe(1)
  await expect(share).toBeEnabled()
  await expect(page.getByRole('alert')).toHaveCount(0)
  expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)).progressReportEvents ?? [], KEY)).toEqual([])
  await page.evaluate(key => {
    const save = Storage.prototype.setItem
    Storage.prototype.setItem = function (name, value) {
      if (name === key && JSON.parse(value).progressReportEvents?.length) {
        Storage.prototype.setItem = save
        throw new Error('Simulated history write failure')
      }
      return save.call(this, name, value)
    }
  }, KEY)
  let downloads = 0
  page.on('download', () => { downloads += 1 })
  await share.click()
  await expect(page.getByRole('alert')).toContainText('PDF share opened, but its history could not be saved.')
  await share.click()
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect.poll(() => audit(page)).toHaveLength(1)
  expect(downloads).toBe(0)
  expect(await page.evaluate(() => window.__pdfShares.length)).toBe(2)
})

test('M4 unsupported file sharing offers the actual PDF for manual attachment without a popup or invented audit', async ({ page }) => {
  await fixture(page)
  await page.goto('/#/clients/c1')
  await tab(page, 'Progress')
  await expect(page.locator('.package-purchase-toggle').first()).toHaveAttribute('aria-expanded', 'true')
  await mockPdfSharing(page, { supported: false })
  const share = page.getByRole('button', { name: 'Share Progress Report PDF' })
  await share.click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('alert')).toContainText('PDF sharing is unavailable in this browser')
  await expect(page.getByRole('button', { name: /Download Progress/i })).toHaveCount(0)
  await page.evaluate(() => { window.open = url => { window.__reportUrl = url; return { opener: window } } })
  await page.getByRole('button', { name: 'Open PDF' }).click()
  const details = await page.evaluate(async () => {
    const blob = await (await fetch(window.__reportUrl)).blob()
    const content = new TextDecoder('latin1').decode(await blob.arrayBuffer())
    return { header: content.slice(0, 9), eof: content.endsWith('%%EOF\n'), images: (content.match(/\/Subtype \/Image/g) ?? []).length, type: blob.type }
  })
  expect(details).toEqual({ header: '%PDF-1.4\n', eof: true, images: progressPageCount, type: 'application/pdf' })
  expect(await audit(page)).toEqual([])
  expect(await page.evaluate(() => window.__pdfShares)).toEqual([])
})
