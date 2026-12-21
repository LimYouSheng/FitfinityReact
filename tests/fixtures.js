import { waitForDialogLayout } from './dialog-layout.js'
import { drawSignature as drawClientSignature } from './drawSignature.js'
import { test as base, expect } from '@playwright/test'
export { expect }
const readFailures = new WeakMap()
export const test = base.extend({
  page: async ({ page }, use) => {
    const failures = []
    readFailures.set(page, failures)
    const record = response => { if (response.request().method() === 'GET' && response.status() >= 500) failures.push(response.url()) }
    page.on('response', record)
    await use(page)
    page.off('response', record)
    readFailures.delete(page)
  },
  demoSignedIn: [true, { option: true }],
  context: async ({ context, demoSignedIn }, use) => {
    if (demoSignedIn) await context.addInitScript(() => {
      const key='fitfinity-demo-session-v1'
      if (!localStorage.getItem(key)) localStorage.setItem(key,JSON.stringify({userId:'u-owner',expiresAt:Date.now()+100*365*86400000}))
    })
    await use(context)
  },
})
export async function waitForPortal(page) {
  await expect(page.locator('.portal-shell')).toHaveAttribute('aria-busy', 'false')
}

export { drawClientSignature }

export async function selectDemoIdentity(page, id) {
  await page.locator('.role-switcher select').selectOption(id)
  await expect(page.locator('.portal-shell')).toHaveAttribute('data-user-id', id)
  await expect(page.locator('.portal-shell')).toHaveAttribute('aria-busy', 'false')
}

// Stub only the OS share boundary; the application still renders its real PDF.
export async function mockPdfSharing(page, { supported = true, outcomes = [] } = {}) {
  await page.evaluate(({ supported, outcomes }) => {
    window.__pdfShares = []
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: ({ files }) => supported && files?.length === 1 && files[0].type === 'application/pdf' })
    Object.defineProperty(navigator, 'share', { configurable: true, value: async data => {
      const active = navigator.userActivation.isActive
      const file = data.files[0], bytes = await file.arrayBuffer()
      const content = new TextDecoder('latin1').decode(bytes)
      const digest = await crypto.subtle.digest('SHA-256', bytes)
      window.__pdfShares.push({ name: file.name, type: file.type, size: file.size, active,
        keys: Object.keys(data), header: content.slice(0, 9), eof: content.endsWith('%%EOF\n'),
        images: (content.match(/\/Subtype \/Image/g) ?? []).length,
        sha256: Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('') })
      const outcome = outcomes.shift()
      if (outcome) throw new DOMException(outcome, outcome)
    } })
  }, { supported, outcomes })
}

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

// Valid personal details for successful creation scenarios under the required-field contract.
export async function fillClientRequiredFields(page, prefix = 'Client') {
  await page.getByLabel(`${prefix} phone number`, { exact: true }).fill('91234567')
  await page.getByLabel(`${prefix} email`, { exact: true }).fill(`${prefix.toLowerCase().replace(/ /g, '-')}@example.com`)
  await page.getByLabel(`${prefix} birthday`, { exact: true }).fill('1990-01-02')
  await page.getByLabel(`${prefix} gender`, { exact: true }).selectOption('Female')
  await page.getByLabel(`${prefix} emergency contact name`, { exact: true }).fill('Emergency Contact')
  await page.getByLabel(`${prefix} emergency contact phone number`, { exact: true }).fill('98765432')
}


// Layout tests resize the browser viewport independently of a phone's physical rotation.
// Dedicated orientation coverage changes this stub and dispatches its change event.
export async function mockPhysicalOrientation(page) {
  await page.addInitScript(() => {
    Object.defineProperty(screen, 'orientation', { configurable: true, value: Object.assign(new EventTarget(), { type: /iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 0) ? 'landscape-primary' : 'portrait-primary' }) })
  })
}

export async function expectRequiredFieldHighlights(page, count) {
  await waitForDialogLayout(page.locator('.onboarding-step-body'))
  for (const marker of await page.locator('.onboarding-step-body .onboarding-required').all()) {
    await expect(marker).toHaveText('*')
    const sameLine = await marker.evaluate(element => {
      const text = element.parentElement.firstChild
      const range = document.createRange()
      range.selectNodeContents(text)
      const last = Array.from(range.getClientRects()).at(-1)
      const star = element.getBoundingClientRect()
      return Boolean(last && star.top < last.bottom && star.bottom > last.top)
    })
    expect(sameLine, 'Required asterisk must stay beside the label').toBe(true)
  }
  const fields = page.locator('.onboarding-step-body :is(input,select,textarea)[aria-required="true"]')
  await expect(fields).toHaveCount(count)
  for (const field of await fields.all()) {
    await expect(field).toHaveAttribute('required', '')
    const invalid = await field.getAttribute('aria-invalid') === 'true'
    if (await field.evaluate(element => Boolean(element.closest('.create-card')))) {
      const phone = field.locator('xpath=ancestor::*[contains(@class,"onboarding-phone-grid")]')
      const border = await phone.count() ? phone : field
      const highlighted = await border.evaluate(element => element.matches('[aria-invalid=true], :has([aria-invalid=true])'))
      await expect(border).toHaveCSS('border-top-color', highlighted ? 'rgb(235, 83, 116)' : 'rgb(59, 66, 81)')
      continue
    }
    const empty = !(await field.inputValue()).trim()
    const normal = await field.evaluate(element => element.tagName === 'SELECT' ? 'rgb(52, 58, 71)' : 'rgb(58, 63, 75)')
    await expect(field).toHaveCSS('border-top-color', invalid ? 'rgb(238, 128, 147)' : empty ? 'rgb(150, 80, 110)' : normal)
  }
}

// Warm read failures leave the current workspace visible instead of replacing it.
export async function expectBackgroundReadFailure(page) {
  await expect.poll(() => readFailures.get(page)?.length ?? 0).toBeGreaterThan(0)
  await expect(page.locator('.portal-load-error,.resource-read-error')).toHaveCount(0)
  await expect(page.locator('.portal-shell')).toBeVisible()
  await expect(page.locator('.account-loading,.page-loading-overlay')).toHaveCount(0)
}

// Accepted navigation recovers reads without exposing refresh controls or replaying writes.
export async function recoverPortalOnReturn(page) {
  await expect(page.getByRole('button', { name: 'Retry', exact: true })).toHaveCount(0)
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('fitfinity:navigation', { detail: { path: location.hash } })))
  await expect(page.getByRole('heading', { name: /^(Temporarily unavailable|Maintenance in progress)$/, exact: true })).toHaveCount(0)
}

/** Use the assigned trainer identity and real UI before reviewing completion. */
export async function openSessionCompletion(page) {
  const url = page.url()
  const actor = await page.locator('.portal-shell').getAttribute('data-user-id')
  const trainer = await page.evaluate(() => {
    const db = JSON.parse(localStorage.getItem('fitfinity-m2-demo-db-v4'))
    const id = location.hash.split('/').at(-1)
    const session = db.sessions.find(row => row.id === id)
    return db.users.find(row => row.role === 'trainer' && row.trainerId === session.trainerId).id
  })
  if (actor !== trainer) {
    await selectDemoIdentity(page, trainer)
    await page.goto(url)
  }
  await waitForPortal(page)
  await page.getByRole('button', { name: 'Trainer Sign', exact: true }).click()
  await drawClientSignature(page, 'Draw trainer signature')
}

export async function saveClientAndReviewCompletion(page, note) {
  await page.getByRole('dialog', { name: 'Client signature', exact: true }).getByRole('button', { name: 'Save Signature', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await waitForPortal(page)
  await openSessionCompletion(page)
  if (note !== undefined) await page.getByLabel('Acknowledgement note').fill(note)
  await expect(page.getByRole('dialog', { name: 'Trainer signature' }).getByRole('button', { name: 'Complete Session' })).toBeEnabled()
}
