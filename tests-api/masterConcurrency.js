import { account, expect, freshContext, read, signIn, test } from './fixtures.js'

const panel = page => page.locator('.client-summary-panel')
const savedSummary = page => panel(page).locator('.client-summary-copy')
const field = page => panel(page).getByLabel('Client-facing summary', { exact: true })
const button = (root, name) => root.getByRole('button', { name, exact: true })
const confirm = page => button(page.getByRole('dialog', { name: 'Save client-facing summary?' }), 'Save Summary')

async function prepare(page, text) {
  await button(panel(page), 'Edit').click()
  await field(page).fill(text)
  await button(panel(page), 'Save').click()
  await expect(confirm(page)).toBeEnabled()
}

async function recover(page, draft, saved) {
  await expect(page.getByRole('alert').filter({ hasText: /changed|reload/i }).first()).toBeVisible()
  await expect(field(page)).toHaveValue(draft)
  await expect(field(page)).toBeEnabled()
  await button(panel(page), 'Cancel').click()
  await expect(savedSummary(page)).toHaveText(saved)
}

// Separate cookies and CSRF bindings, one migrated database. Both users go
// through the actual review and confirmation UI, including the losing writer.
export async function concurrentSummaries(trainer, id) {
  const context = await freshContext(trainer.context().browser(), trainer)
  try {
    const owner = await context.newPage()
    const path = '/api/sessions/' + id
    const details = page => read(page, path + '/details')
    const pages = [owner, trainer]
    const writes = []
    for (const page of pages) page.on('response', response => {
      if (response.request().method() === 'POST' && response.url().endsWith(path + '/summary')) writes.push(response.status())
    })
    await signIn(owner, 'owner', account('journey'), '/#/sessions/' + id)
    const before = await details(trainer)
    await test.step('Keep the Trainer draft when the Owner saves first', async () => {
      const saved = 'Owner reviewed the warm-up.'
      const draft = 'Trainer draft still open.'
      await prepare(trainer, draft)
      await prepare(owner, saved)
      // The textarea already contains the draft while the Owner's save is in flight.
      // Start the stale review only after the API commits and the read-only view returns.
      const committed = owner.waitForResponse(response =>
        response.request().method() === 'POST' && response.url().endsWith(path + '/summary'))
      await confirm(owner).click()
      expect((await committed).status()).toBe(200)
      await expect(savedSummary(owner)).toHaveText(saved)
      expect((await details(owner)).session.version).toBe(before.session.version + 1)
      await confirm(trainer).click()
      await recover(trainer, draft, saved)
      expect(writes).toEqual([200])
      expect((await details(trainer)).clientSummary).toBe(saved)
    })
    await test.step('Race two confirmations and reconcile both screens to one saved summary', async () => {
      const texts = ['Owner reviewed the rounds.', 'Trainer reviewed the rounds.']
      await Promise.all(pages.map((page, i) => prepare(page, texts[i])))
      await Promise.all(pages.map(page => confirm(page).click()))
      // A late review may reject before POST. Two accepted writes are never valid.
      await expect.poll(() => writes.filter(status => status === 200).length).toBe(2)
      const saved = await details(trainer)
      const winner = texts.indexOf(saved.clientSummary)
      expect(winner).toBeGreaterThanOrEqual(0)
      await recover(pages[1 - winner], texts[1 - winner], saved.clientSummary)
      expect([[200, 200], [200, 200, 409]]).toContainEqual(writes.sort())
      for (const page of pages) {
        await expect(savedSummary(page)).toHaveText(saved.clientSummary)
        const current = await details(page)
        expect(current.clientSummary).toBe(saved.clientSummary)
        expect(current.session.version).toBe(before.session.version + 2)
        expect(current.purchase.used).toBe(before.purchase.used)
        expect(current.signoffHistory).toEqual(before.signoffHistory)
      }
    })
  } finally {
    await context.close()
  }
}
