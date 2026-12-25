import { confirmCreation } from './creation-feedback.js'
import { checkCreationDraft } from './dialog-dismissal.js'
import { waitForDialogLayout } from './dialog-layout.js'
import { removeAvailability, checkTimeRow } from './availability-controls.js'
import { mockPhysicalOrientation, expectRequiredFieldHighlights, fillClientRequiredFields, waitForPortal, expect, test, selectDemoIdentity } from './fixtures.js'

// Historical September purchase fixtures need a deterministic, earlier Singapore date.
test.beforeEach(async ({ page }) => { await page.clock.setFixedTime(new Date('2026-08-31T04:00:00Z')) })

const DB_KEY = 'fitfinity-m2-demo-db-v4'
const stepHeading = (page, name) => page.getByRole('heading', { level: 2, name, exact: true })
const continueTo = async (page, name) => {
  if (name === 'Package Details' && await stepHeading(page, 'General Information').isVisible()) {
    await page.getByRole('checkbox', { name: 'Add package now' }).check()
  }
  await page.getByRole('button', { name: `Continue to ${name}`, exact: true }).click()
  const actions = page.locator('.onboarding-step-actions')
  const backButton = actions.getByRole('button', { name: /^Back to / })
  if (await backButton.count()) {
    await waitForDialogLayout(backButton)
    const back = await backButton.boundingBox()
    const next = await actions.locator('button[type="submit"]').boundingBox()
    expect(back.x + back.width).toBeLessThanOrEqual(next.x)
    expect(Math.abs(back.y + back.height - next.y - next.height)).toBeLessThanOrEqual(2)
  }
}
const backTo = async (page, name) => {
  await page.getByRole('button', { name: `Back to ${name}`, exact: true }).click()
}

async function completeBalances(page, names, scores) {
  const menu = page.locator('details.profile-menu')
  await menu.waitFor()
  if (await menu.locator('summary').isVisible() && await menu.getAttribute('open') === null) await menu.locator('summary').click()
  await menu.getByRole('button', { name: 'Health & Assessments', exact: true }).click()
  for (const [index, person] of names.entries()) {
    await page.getByRole('combobox', { name: 'Select client' }).selectOption({ label: person })
    await saveBalance(page, scores[index])
  }
}

async function saveBalance(page, seconds) {
  await page.getByRole('button', { name: /^Static Balance — / }).click()
  const dialog = page.getByRole('dialog', { name: 'Static Balance', exact: true })
  await dialog.getByLabel('Eyes open — trial 1 (seconds)', { exact: true }).fill(seconds)
  await dialog.getByRole('button', { name: 'Complete', exact: true }).click()
  await page.getByRole('dialog', { name: 'Complete form?' }).getByRole('button', { name: 'Confirm', exact: true }).click()
  await expect(dialog).toHaveCount(0)
}

async function beginClient(page, name = 'M3 Created Client', frequency = '1', remarks = '') {
  await page.goto('/#/clients/new')
  await page.getByLabel('Client name', { exact: true }).fill(name)
  await fillClientRequiredFields(page)
  await page.getByLabel('Remarks', { exact: true }).fill(remarks)
  await continueTo(page, 'Package Details')
  await page.getByLabel('Available from', { exact: true }).fill('2026-09-07')
  await page.getByLabel('Weekly frequency', { exact: true }).selectOption(frequency)
}

async function addPreference(page, days = ['Monday']) {
  for (const day of days) await page.getByRole('button', { name: day, exact: true }).click()
  await page.getByLabel('Availability from', { exact: true }).fill('18:00')
  await page.getByLabel('Availability to', { exact: true }).fill('19:00')
  await page.getByRole('button', { name: 'Add Time', exact: true }).click()
}

async function finishMatching(page, days = ['Monday']) {
  await continueTo(page, 'Client Availability')
  await addPreference(page, days)
  await continueTo(page, 'Trainer Matching')
  await expect(page.getByRole('button', { name: 'Find Matching Trainers', exact: true })).toHaveCount(0)
  await expect(page.getByLabel('Matched trainer', { exact: true })).toBeVisible()
}

async function reviewClient(page) {
  if (!(await stepHeading(page, 'Review & Confirm').isVisible())) await continueTo(page, 'Review & Confirm')
  await expect(stepHeading(page, 'Review & Confirm')).toBeVisible()
}

async function createClient(page, name) {
  await reviewClient(page)
  await page.getByRole('button', { name: 'Create Client', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: `Create ${name}?`, exact: true })
  await expect(dialog).toBeVisible()
  await confirmCreation(page)
  await page.locator('[data-created-row]').click()
  await expect(page.getByRole('heading', { name, level: 1, exact: true })).toBeVisible()
}

async function savedClient(page, name) {
  return page.evaluate(({ key, name }) => {
    const db = JSON.parse(localStorage.getItem(key))
    const client = db.clients.find(item => item.name === name)
    return {
      client,
      count: db.clients.filter(item => item.name === name).length,
      sessions: db.sessions.filter(item => item.clientId === client.id),
      messages: db.messages.filter(item => item.clientId === client.id),
    }
  }, { key: DB_KEY, name })
}

async function noHorizontalOverflow(page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
}

test('M3 Add Client shows only the current section, labels required fields and validates Continue', async ({ page }) => {
  await page.goto('/#/clients/new')
  await waitForPortal(page)
  const before = await page.evaluate(key => localStorage.getItem(key), DB_KEY)
  await expect(stepHeading(page, 'General Information')).toBeVisible()
  await expect(page.locator('.client-onboarding .panel')).toHaveCount(1)
  await expect(page.getByLabel('Available from', { exact: true })).toHaveCount(0)
  await expect(page.getByLabel('Matched trainer', { exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Create Client', exact: true })).toBeVisible()
  await expect(page.getByRole('checkbox', { name: 'Add package now' })).not.toBeChecked()
  await expect(page.getByLabel('Creation progress', { exact: true })).toHaveText('Step 1 of 1')
  await expect(page.getByLabel('Client name', { exact: true })).toHaveAttribute('aria-required', 'true')
  await expect(page.getByLabel('Client birthday', { exact: true })).toHaveAttribute('aria-required', 'true')
  await expectRequiredFieldHighlights(page, 10)
  await expect(page.getByLabel('Client health or limitation notes', { exact: true })).toHaveCount(0)
  for (const label of ['Remarks']) {
    await expect(page.getByLabel(label, { exact: true })).not.toHaveAttribute('required')
    await expect(page.getByLabel(label, { exact: true })).toHaveCSS('border-top-color', 'rgb(59, 66, 81)')
  }

  await continueTo(page, 'Package Details')
  await expect(stepHeading(page, 'General Information')).toBeVisible()
  await expect(page.getByLabel('Creation progress', { exact: true })).toHaveText('Step 1 of 5')
  await expect(page.getByLabel('Client name', { exact: true })).toHaveAttribute('aria-invalid', 'true')
  await expectRequiredFieldHighlights(page, 10)
  await page.getByLabel('Client name', { exact: true }).fill('Sequential Client')
  await expect(page.getByLabel('Client name', { exact: true })).toHaveCSS('border-top-color', 'rgb(59, 66, 81)')
  await page.getByLabel('Client name', { exact: true }).fill(' ')
  await expect(page.getByLabel('Client name', { exact: true })).toHaveCSS('border-top-color', 'rgb(59, 66, 81)')
  await page.getByLabel('Client name', { exact: true }).fill('Sequential Client')
  await fillClientRequiredFields(page)
  await expectRequiredFieldHighlights(page, 10)
  await continueTo(page, 'Package Details')
  await expect(page.getByLabel('Client name', { exact: true })).toHaveCount(0)
  await expect(page.getByLabel('Available from', { exact: true })).toHaveAttribute('aria-required', 'true')
  await continueTo(page, 'Client Availability')
  await expect(stepHeading(page, 'Package Details')).toBeVisible()
  await expect(page.getByLabel('Available from', { exact: true })).toHaveAttribute('aria-invalid', 'true')
  await page.getByLabel('Available from', { exact: true }).fill('2026-09-07')
  await continueTo(page, 'Client Availability')
  await expect(stepHeading(page, 'Package Details')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Find Matching Trainers', exact: true })).toHaveCount(0)
  await continueTo(page, 'Trainer Matching')
  await expect(stepHeading(page, 'Client Availability')).toBeVisible()
  await expect(page.getByRole('alert')).toContainText('Add at least one availability block.')
  expect(await page.evaluate(key => localStorage.getItem(key), DB_KEY)).toBe(before)
  await noHorizontalOverflow(page)
})

test('M3 Add Client reset clears only availability and matching, then rematching works again', async ({ page }) => {
  await beginClient(page, 'Reset Test Client', '2', 'Keep this shared remark')
  await expect(page.getByLabel('Trainer preference', { exact: true })).toHaveCount(0)
  await finishMatching(page, ['Monday', 'Wednesday'])
  await backTo(page, 'Client Availability')
  await removeAvailability(page)
  await expect(page.getByText('No availability blocks added yet.', { exact: true })).toBeVisible()
  await expect(page.getByLabel('Availability from', { exact: true })).toHaveValue('18:00')
  await expect(page.getByLabel('Availability to', { exact: true })).toHaveValue('19:00')
  await backTo(page, 'Package Details')
  await expect(page.getByLabel('Available from', { exact: true })).toHaveValue('07/09/2026')
  await expect(page.getByLabel('Weekly frequency', { exact: true })).toHaveValue('2')
  await expect(page.getByLabel('Trainer preference', { exact: true })).toHaveCount(0)
  await expect(page.getByLabel('Remarks', { exact: true })).toHaveCount(0)
  await backTo(page, 'General Information')
  await expect(page.getByLabel('Remarks', { exact: true })).toHaveValue('Keep this shared remark')
  await expect(page.getByLabel('Client name', { exact: true })).toHaveValue('Reset Test Client')
  await continueTo(page, 'Package Details')
  await continueTo(page, 'Client Availability')
  await addPreference(page, ['Monday', 'Wednesday'])
  await continueTo(page, 'Trainer Matching')
  await expect(page.getByRole('button', { name: 'Find Matching Trainers', exact: true })).toHaveCount(0)
  await expect(page.getByLabel('Matched trainer', { exact: true })).toBeVisible()
  await noHorizontalOverflow(page)
})

test('M3 owner creates a once-weekly 12-session / 90-day client through the service boundary', async ({ page }) => {
  const runtimeErrors = []
  page.on('pageerror', error => runtimeErrors.push(error.message))
  await beginClient(page)
  await continueTo(page, 'Client Availability')
  await page.getByRole('button', { name: 'Monday', exact: true }).click()
  await page.getByRole('button', { name: 'Tuesday', exact: true }).click()
  await page.getByLabel('Availability from').fill('18:00')
  await page.getByLabel('Availability to').fill('20:00')
  await page.getByRole('button', { name: 'Add Time' }).click()
  await continueTo(page, 'Trainer Matching')
  await page.getByLabel('Matched trainer', { exact: true }).selectOption({ label: 'Daniel Lee' })
  const starts = page.getByLabel('Start time', { exact: true })
  await expect(starts).toHaveValue('18:00')
  await page.getByRole('radio', { name: /Tuesday/ }).check()
  await page.getByRole('radio', { name: /Monday/ }).check()
  await starts.fill('19:01')
  await expect(starts).toHaveAttribute('aria-invalid', 'true')
  await starts.fill('18:15')
  await expect(page.getByLabel('End time', { exact: true })).toHaveValue('19:15')
  await reviewClient(page)
  await backTo(page, 'Trainer Matching')
  await expect(starts).toHaveValue('18:15')
  await createClient(page, 'M3 Created Client')
  await expect(page.locator('.info-row').filter({ has: page.getByText('Birthday', { exact: true }) }).locator('strong')).toHaveText('02/01/1990')
  expect(runtimeErrors).toEqual([])
  const saved = await savedClient(page, 'M3 Created Client')
  expect(saved.count).toBe(1)
  expect(saved.client.package).toMatchObject({ durationWeeks: 12, sessionsPerWeek: 1, total: 12, used: 0, validityDays: 90, startDate: '2026-09-07', endDate: '2026-12-05' })
  expect(saved.sessions).toHaveLength(12)
  expect(saved.sessions.at(-1).sessionNumber).toBe(12)
  expect(saved.sessions.every(s => s.from === '18:15' && s.to === '19:15')).toBe(true)
  expect(saved.messages.find(item => item.kind === 'client_assignment').readBy).toEqual({})
  const confirmation = saved.messages.find(item => item.kind === 'client_created')
  expect(confirmation.readBy).toEqual({ 'u-owner': { readAt: confirmation.createdAt } })
  await page.reload()
  await expect(page.getByRole('heading', { name: 'M3 Created Client', level: 1 })).toBeVisible()
})

test('M3 Add Client keeps Client name clear of Client type and uses compact action buttons', async ({ page, isMobile }) => {
  if (isMobile) await mockPhysicalOrientation(page)
  await page.goto('/#/clients/new')
  await waitForDialogLayout(page.locator('.new-person'))
  const type = await page.getByLabel('Client type', { exact: true }).boundingBox()
  const label = await page.locator('.onboarding-field').filter({ has: page.getByLabel('Client name', { exact: true }) }).locator('.onboarding-label').boundingBox()
  const input = await page.getByLabel('Client name', { exact: true }).boundingBox()
  expect(type).not.toBeNull(); expect(label).not.toBeNull(); expect(input).not.toBeNull()
  expect(label.x + label.width).toBeLessThan(type.x)
  expect(input.x + input.width).toBeLessThan(type.x)
  if (page.viewportSize().width < 768) expect(Math.abs(type.y - input.y)).toBeLessThan(2)
  else expect(type.y).toBeGreaterThan(input.y + input.height)
  expect(input.y).toBeGreaterThan(label.y + label.height)
  await noHorizontalOverflow(page)
  await page.getByLabel('Client name', { exact: true }).fill('Size Test')
  await fillClientRequiredFields(page)
  await page.getByLabel('Client gender', { exact: true }).click()
  const choices = page.getByRole('listbox', { name: 'Client gender', exact: true })
  await expect(choices).toBeVisible()
  const menuBox = await choices.boundingBox()
  expect(menuBox.height).toBeLessThan(page.viewportSize().height * .65)
  expect(menuBox.x).toBeGreaterThanOrEqual(0)
  expect(menuBox.x + menuBox.width).toBeLessThanOrEqual(page.viewportSize().width)
  await choices.getByRole('option', { name: 'Female', exact: true }).click()
  await expect(choices).toHaveCount(0)
  const birthday = page.getByLabel('Client birthday', { exact: true })
  await expect(birthday).toHaveAttribute('type', 'text')
  await birthday.click()
  const calendar = page.getByRole('dialog', { name: 'Client birthday calendar', exact: true })
  await expect(calendar).toBeVisible()
  const calendarBox = await calendar.boundingBox()
  expect(calendarBox.width).toBeLessThanOrEqual(310)
  expect(calendarBox.x).toBeGreaterThanOrEqual(0)
  expect(calendarBox.x + calendarBox.width).toBeLessThanOrEqual(page.viewportSize().width)
  await calendar.getByLabel('Calendar picker month', { exact: true }).click()
  await calendar.getByRole('listbox', { name: 'Calendar picker month' }).getByRole('option', { name: 'February', exact: true }).click()
  await calendar.getByRole('button', { name: '03/02/1990', exact: true }).click()
  await expect(birthday).toHaveValue('03/02/1990')
  await expect(calendar).toHaveCount(0)
  if (isMobile) {
    await page.evaluate(() => { screen.orientation.type = /iPad/.test(navigator.userAgent) ? 'portrait-primary' : 'landscape-primary'; screen.orientation.dispatchEvent(new Event('change')) })
    await expect(page.getByRole('dialog', { name: 'Please rotate your device' })).toHaveCount(0)
    // The modal leaves the page behind it inert while the form stays interactive.
    await expect(page.locator('#root')).toHaveAttribute('inert', '')
    const activeName = page.getByLabel('Client name', { exact: true })
    await expect(activeName).toBeEditable()
    await activeName.click()
    await expect(activeName).toBeFocused()
    await page.evaluate(() => { screen.orientation.type = /iPad/.test(navigator.userAgent) ? 'landscape-primary' : 'portrait-primary'; screen.orientation.dispatchEvent(new Event('change')) })
    await expect(page.getByRole('dialog', { name: 'Please rotate your device' })).toHaveCount(0)
    await expect(page.getByLabel('Client name', { exact: true })).toHaveValue('Size Test')
    await expect(birthday).toHaveValue('03/02/1990')
    if (test.info().project.name === 'tablet') {
      // Switch the same open draft from a Safari tab to simulated Home Screen mode.
      const original = page.viewportSize()
      const prompt = page.getByRole('dialog', { name: 'Rotate your iPad' })
      await expect(prompt).toHaveCount(0)
      await page.evaluate(() => {
        Object.defineProperty(navigator, 'standalone', { configurable: true, value: true })
        screen.orientation.type = 'portrait-primary'
        screen.orientation.dispatchEvent(new Event('change'))
      })
      await page.setViewportSize({ width: 820, height: 1180 })
      await expect(prompt).toHaveCount(0)
      await expect(activeName.locator('xpath=ancestor::*[@inert]')).toHaveCount(0)
      await expect(activeName).toBeEditable()
      await expect(activeName).toHaveValue('Size Test')
      await activeName.fill('Edited in portrait')
      await expect(birthday).toHaveValue('03/02/1990')
      await noHorizontalOverflow(page)
      await expect(page.locator('body')).toHaveCSS('position', 'fixed')
      await page.evaluate(() => {
        screen.orientation.type = 'landscape-secondary'
        screen.orientation.dispatchEvent(new Event('change'))
      })
      await page.setViewportSize({ width: 1180, height: 820 })
      await expect(prompt).toHaveCount(0)
      await expect(activeName).toBeFocused()
      await expect(activeName).toHaveValue('Edited in portrait')
      await noHorizontalOverflow(page)
      await page.setViewportSize(original)
      await expect(birthday).toHaveValue('03/02/1990')
    }
  }
  await continueTo(page, 'Package Details')
  await page.getByLabel('Available from', { exact: true }).fill('2026-09-07')
  await continueTo(page, 'Client Availability')
  await checkTimeRow(page)
  await noHorizontalOverflow(page)
})

test('M3 current section scrolls without CSS overrides on desktop and mobile WebKit', async ({ page, browserName, isMobile }) => {
  if (isMobile) await mockPhysicalOrientation(page)
  const originalViewport = page.viewportSize()
  await page.setViewportSize({ width: originalViewport.width, height: 480 })
  await page.goto('/#/clients/new')
  const continueButton = page.getByRole('button', { name: 'Create Client', exact: true })
  // Navigation can finish before React renders the form. Wait for the actual
  // section and its layout before measuring overflow in the short viewport.
  await expect(continueButton).toBeVisible()
  await waitForDialogLayout(continueButton)
  await expect.poll(() => page.locator('.new-person .modal-body').evaluate(node => node.scrollHeight - node.clientHeight)).toBeGreaterThan(0)
  await expect(page.locator('body')).toHaveCSS('position', 'fixed')

  if (browserName === 'chromium') {
    // Exercise native touch scrolling in Chrome's narrow phone emulation too;
    // programmatic scrollTo and mouse-wheel input bypass touch cancellation.
    const input = await page.context().newCDPSession(page)
    try {
      await page.setViewportSize({ width: 390, height: 480 })
      await input.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 })
      await page.locator('.new-person .modal-body').evaluate(node => node.scrollTo(0, 0))
      // Send the actual move sequence: synthesizeScrollGesture in Chromium
      // 1248 emitted start/end without touchmove and never exercised scrolling.
      const swipe = async (start, end) => {
        await input.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 368, y: start }] })
        const step = Math.sign(end - start) * 20
        for (let y = start + step; step > 0 ? y <= end : y >= end; y += step) {
          await input.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 368, y }] })
          await page.evaluate(() => new Promise(requestAnimationFrame))
        }
        await input.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      }
      await swipe(360, 120)
      await expect.poll(() => page.locator('.new-person .modal-body').evaluate(node => node.scrollTop)).toBeGreaterThan(0)
      const lowerPosition = await page.locator('.new-person .modal-body').evaluate(node => node.scrollTop)
      await swipe(140, 300)
      await expect.poll(() => page.locator('.new-person .modal-body').evaluate(node => node.scrollTop)).toBeLessThan(lowerPosition)
    } finally {
      await input.send('Emulation.setTouchEmulationEnabled', { enabled: false })
      await input.detach()
      await page.setViewportSize({ width: originalViewport.width, height: 480 })
      await page.locator('.new-person .modal-body').evaluate(node => node.scrollTo(0, 0))
    }
  }

  if (browserName === 'webkit' && isMobile) {
    // Mobile WebKit has no mouse-wheel command. Exercise document scrolling
    // without modifying styles; physical finger-swipe feel remains manual QA.
    await page.locator('.new-person .modal-body').evaluate(node => node.scrollTo(0, node.scrollHeight))
  } else {
    await page.locator('.new-person .modal-body').hover()
    await page.mouse.wheel(0, 10000)
  }
  await expect.poll(() => page.locator('.new-person .modal-body').evaluate(node => node.scrollTop)).toBeGreaterThan(0)
  await expect(continueButton).toBeInViewport()
  await page.locator('.new-person .modal-body').evaluate(node => node.scrollTo(0, 0))
  await expect.poll(() => page.locator('.new-person .modal-body').evaluate(node => node.scrollTop)).toBe(0)
  await expect(page.getByLabel('Client type', { exact: true })).toBeInViewport()
  await noHorizontalOverflow(page)
})

test('M3 Couple requires both names and creates one account with two people and 24 sessions', async ({ page }) => {
  await page.goto('/#/clients/new')
  await page.getByLabel('Client type', { exact: true }).selectOption('Couple')
  await page.getByLabel('Client 1 name', { exact: true }).fill('Alpha Test')
  await expectRequiredFieldHighlights(page, 10)
  await fillClientRequiredFields(page, 'Client 1')
  await continueTo(page, 'Package Details')
  await expect(stepHeading(page, 'General Information')).toBeVisible()
  await expect(page.getByLabel('Client 2 name', { exact: true })).toHaveAttribute('aria-invalid', 'true')
  await page.getByLabel('Client 2 name', { exact: true }).fill('Beta Test')
  await expectRequiredFieldHighlights(page, 10)
  await fillClientRequiredFields(page, 'Client 2')
  await page.getByLabel('Remarks', { exact: true }).fill('Shared couple remark')
  await page.getByRole('button', { name: 'Client 1', exact: true }).click()
  await expect(page.getByLabel('Client 1 name', { exact: true })).toHaveValue('Alpha Test')
  await continueTo(page, 'Package Details')
  await page.getByLabel('Available from', { exact: true }).fill('2026-09-07')
  await page.getByLabel('PT Package', { exact: true }).selectOption('package-24')
  await page.getByLabel('Weekly frequency', { exact: true }).selectOption('2')
  await finishMatching(page, ['Monday', 'Wednesday'])
  await createClient(page, 'Alpha Test & Beta Test')
  await completeBalances(page, ['Alpha Test', 'Beta Test'], ['10', '20'])
  const saved = await savedClient(page, 'Alpha Test & Beta Test')
  expect(saved.count).toBe(1)
  expect(saved.client.people).toHaveLength(2)
  expect(saved.client.people.map(person => person.assessments.balance.answers.eyes_open_1)).toEqual([10, 20])
  expect(saved.client.remarks).toBe('Shared couple remark')
  expect(saved.client.package.total).toBe(24)
  expect(saved.sessions).toHaveLength(24)
  expect(saved.sessions.every(session => session.date <= saved.client.package.endDate)).toBe(true)
})

test('M3 editing earlier scheduling choices clears stale matches and revalidates the cadence', async ({ page }) => {
  await beginClient(page, 'Changed Match Client')
  await finishMatching(page)
  await backTo(page, 'Client Availability')
  await backTo(page, 'Package Details')
  await page.getByLabel('PT Package', { exact: true }).selectOption('package-24')
  await page.getByLabel('Weekly frequency', { exact: true }).selectOption('2')
  await expect(page.getByLabel('Trainer preference', { exact: true })).toHaveCount(0)
  await continueTo(page, 'Client Availability')
  await continueTo(page, 'Trainer Matching')
  await expect(stepHeading(page, 'Client Availability')).toBeVisible()
  await expect(page.getByRole('alert')).toContainText('two possible days')
  await addPreference(page, ['Wednesday'])
  await continueTo(page, 'Trainer Matching')
  await expect(page.getByRole('button', { name: 'Find Matching Trainers', exact: true })).toHaveCount(0)
  await expect(page.getByLabel('Matched trainer', { exact: true })).toBeVisible()
  const matches = page.getByLabel('Matched trainer', { exact: true })
  await expect(matches.locator('option', { hasText: 'Marcus Tan' })).toHaveCount(0)
  await expect(matches.locator('option', { hasText: 'Ethan Ng' })).toHaveCount(1)
  await expect(page.locator('.matching-day')).toHaveCount(2)
})

test('M3 final confirmation can be cancelled without creating records and then retried', async ({ page }) => {
  await beginClient(page, 'Confirmation Client')
  await finishMatching(page)
  await reviewClient(page)
  const before = await page.evaluate(key => localStorage.getItem(key), DB_KEY)
  await page.getByRole('button', { name: 'Create Client', exact: true }).click()
  await page.getByRole('dialog', { name: 'Create Confirmation Client?', exact: true }).getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(stepHeading(page, 'Review & Confirm')).toBeVisible()
  expect(await page.evaluate(key => localStorage.getItem(key), DB_KEY)).toBe(before)
  await createClient(page, 'Confirmation Client')
  expect((await savedClient(page, 'Confirmation Client')).count).toBe(1)
})

test('M3 cancel uses the existing unsaved-edit guard without losing the draft when staying', async ({ page, hasTouch }) => {
  await page.goto('/#/clients/new')
  await page.getByLabel('Client name', { exact: true }).fill('Keep My Draft')
  await checkCreationDraft(page, hasTouch, page.getByLabel('Client name', { exact: true }), 'Keep My Draft')
  await fillClientRequiredFields(page)
  await page.getByRole('button', { name: 'Close dialog', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Leave without saving?', exact: true })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Stay', exact: true }).click()
  await expect(page.getByLabel('Client name', { exact: true })).toHaveValue('Keep My Draft')
  await page.getByRole('button', { name: 'Close dialog', exact: true }).click()
  await dialog.getByRole('button', { name: 'Leave', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Clients', level: 1, exact: true })).toBeVisible()
})

test('M3 automatic matching shows the dropdown and a recoverable no-results state without another button', async ({ page }) => {
  await beginClient(page, 'No Match Client')
  await continueTo(page, 'Client Availability')
  await addPreference(page, ['Sunday'])
  await continueTo(page, 'Trainer Matching')
  await expect(page.getByLabel('Matched trainer', { exact: true })).toBeVisible()
  await expect(page.getByLabel('Matched trainer', { exact: true })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Find Matching Trainers', exact: true })).toHaveCount(0)
  await expect(page.getByRole('status')).toContainText('No active trainer is free for every session')
  const before = await page.evaluate(key => localStorage.getItem(key), DB_KEY)
  await expect(page.getByRole('button', { name: 'Continue to Review & Confirm', exact: true })).toBeDisabled()
  await expect(stepHeading(page, 'Trainer Matching')).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(1)
  await expect(page.getByRole('dialog', { name: /Add Client/ })).toBeVisible()
  expect(await page.evaluate(key => localStorage.getItem(key), DB_KEY)).toBe(before)
  await backTo(page, 'Client Availability')
  await removeAvailability(page)
  await addPreference(page)
  await continueTo(page, 'Trainer Matching')
  await expect(page.getByLabel('Matched trainer', { exact: true })).toBeEnabled()
  await expect(page.getByLabel('Matched trainer', { exact: true })).not.toHaveValue('')
})

test('booking-aware onboarding excludes occupied package dates and reserves a new client slot immediately', async ({ page }) => {
  await page.goto('/')
  await waitForPortal(page)
  await page.evaluate(key => {
    const db = JSON.parse(localStorage.getItem(key))
    for (const trainer of db.trainers) {
      trainer.status = ['t1', 't2'].includes(trainer.id) ? 'active' : 'inactive'
      trainer.availability = { Monday: [['18:00', '21:00']] }
    }
    const client = db.clients.find(item => item.id === 'c2')
    client.status = 'active'; client.package.status = 'active'
    db.sessions = [{ id: 'occupied-date', clientId: client.id, packageId: client.package.id, trainerId: 't1',
      date: '2026-09-14', from: '18:30', to: '19:30', sessionNumber: 1, packageTotal: 12, status: 'planned', exercisePlan: [] }]
    localStorage.setItem(key, JSON.stringify(db))
  }, DB_KEY)
  await page.reload()
  await waitForPortal(page)
  await beginClient(page, 'Reserved Slot Client')
  await finishMatching(page)
  const select = page.getByLabel('Matched trainer', { exact: true })
  await expect(select.locator('option[value="t1"]')).toHaveCount(0)
  await expect(select).toHaveValue('t2')
  await createClient(page, 'Reserved Slot Client')
  const saved = await savedClient(page, 'Reserved Slot Client')
  expect(saved.sessions).toHaveLength(12)
  expect(saved.sessions.every(session => session.trainerId === 't2')).toBe(true)
  await beginClient(page, 'Conflicting Client')
  await finishMatching(page)
  await expect(page.getByLabel('Matched trainer', { exact: true })).toBeDisabled()
  await expect(page.locator('.onboarding-matching').getByRole('status')).toContainText('No active trainer is free for every session')
  expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)).clients.some(client => client.name === 'Conflicting Client'), DB_KEY)).toBe(false)
})

test('M3 owner dashboard Add Client quick action opens the canonical form and returns to the dashboard', async ({ page }) => {
  await page.goto('/#/dashboard')
  const action = page.getByRole('button', { name: 'Add Client', exact: true })
  await expect(action).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Calendar', exact: true })).toBeVisible()
  expect((await action.boundingBox()).height).toBe(36)
  await noHorizontalOverflow(page)
  await action.click()
  await expect(page).toHaveURL(/#\/clients\/new$/)
  await expect(page.getByRole('heading', { name: 'Add Client', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Close dialog', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Welcome back, Chau', exact: true })).toBeVisible()
})

test('M3 trainer has no owner dashboard quick action or trainer-creation route', async ({ page }) => {
  await page.goto('/#/dashboard')
  await selectDemoIdentity(page, 'u-marcus')
  await expect(page.getByRole('heading', { name: 'Welcome back, Marcus Tan', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Add Client', exact: true })).toHaveCount(0)
  await page.evaluate(() => { location.hash = '#/trainers/new' })
  await expect(page.getByRole('heading', { name: 'Add Trainer', exact: true })).toHaveCount(0)
  await expect(page.getByRole('form', { name: 'Trainer creation', exact: true })).toHaveCount(0)
})

const clientSummary = (page, title) => page.getByRole('region', { name: title, exact: true })
const returnToClientReview = page => page.getByRole('button', { name: 'Return to Review & Confirm', exact: true }).click()

test('M3 client summary displays all entered information and section-specific Edit links before saving', async ({ page }) => {
  await page.goto('/#/clients/new')
  await waitForPortal(page)
  const before = await page.evaluate(key => localStorage.getItem(key), DB_KEY)
  await page.getByLabel('Client name', { exact: true }).fill('Summary Client')
  await fillClientRequiredFields(page)
  await page.getByLabel('Client phone number', { exact: true }).fill('9123 4567')
  await page.getByLabel('Client email', { exact: true }).fill('summary@example.com')
  await page.getByLabel('Client birthday', { exact: true }).fill('1994-04-12')
  await page.getByLabel('Client gender', { exact: true }).selectOption('Female')
  await page.getByLabel('Client emergency contact name', { exact: true }).fill('Emergency Person')
  await page.getByLabel('Client emergency contact relationship', { exact: true }).selectOption('Sibling')
  await page.getByLabel('Client emergency contact country code', { exact: true }).selectOption('+60')
  await page.getByLabel('Client emergency contact phone number', { exact: true }).fill('123456789')
  await page.getByLabel('Remarks', { exact: true }).fill('Shared review remark')
  await continueTo(page, 'Package Details')
  await page.getByLabel('Available from', { exact: true }).fill('2026-09-07')
  await finishMatching(page)
  const trainerName = await page.getByLabel('Matched trainer', { exact: true }).locator('option:checked').innerText()
  await expect(page.getByRole('button', { name: 'Create Client', exact: true })).toHaveCount(0)
  await reviewClient(page)
  await expect(page.getByLabel('Creation progress', { exact: true })).toHaveText('Step 5 of 5')
  await expect(page.getByLabel('Form summary', { exact: true }).locator('input,select,textarea')).toHaveCount(0)
  for (const text of ['Summary Client', '+65 9123 4567', 'summary@example.com', '12/04/1994', 'Female', 'Emergency Person', 'Sibling', '+60 123456789']) {
    await expect(clientSummary(page, 'General Information')).toContainText(text)
  }
  await expect(clientSummary(page, 'Health & Assessments')).toHaveCount(0)
  await expect(clientSummary(page, 'General Information')).toContainText('Shared review remark')
  await expect(clientSummary(page, 'Client Availability')).toContainText('Monday · 18:00–19:00')
  await expect(clientSummary(page, 'Trainer Matching')).toContainText(trainerName)
  for (const title of ['General Information', 'Package Details', 'Client Availability', 'Trainer Matching']) {
    await expect(page.getByRole('button', { name: `Edit ${title}`, exact: true })).toBeVisible()
  }
  expect(await page.evaluate(key => localStorage.getItem(key), DB_KEY)).toBe(before)
  await noHorizontalOverflow(page)
})

test('M3 client summary quick edit validates the selected section and returns directly with all other values retained', async ({ page }) => {
  await beginClient(page, 'Before Quick Edit', '1', 'Keep account remark')
  await finishMatching(page)
  const trainerId = await page.getByLabel('Matched trainer', { exact: true }).inputValue()
  await reviewClient(page)
  const before = await page.evaluate(key => localStorage.getItem(key), DB_KEY)
  await page.getByRole('button', { name: 'Edit General Information', exact: true }).click()
  await expect(page.getByLabel('Client name', { exact: true })).toHaveValue('Before Quick Edit')
  await page.getByLabel('Client name', { exact: true }).fill('')
  await returnToClientReview(page)
  await expect(stepHeading(page, 'General Information')).toBeVisible()
  await expect(page.getByLabel('Client name', { exact: true })).toHaveAttribute('aria-invalid', 'true')
  await page.getByLabel('Client name', { exact: true }).fill('After Quick Edit')
  await returnToClientReview(page)
  await expect(stepHeading(page, 'Review & Confirm')).toBeVisible()
  await expect(clientSummary(page, 'General Information')).toContainText('After Quick Edit')
  await expect(clientSummary(page, 'General Information')).toContainText('Keep account remark')
  expect(await page.evaluate(key => localStorage.getItem(key), DB_KEY)).toBe(before)
  await createClient(page, 'After Quick Edit')
  const saved = await savedClient(page, 'After Quick Edit')
  expect(saved.client.trainerId).toBe(trainerId)
  expect(saved.client.remarks).toBe('Keep account remark')
  expect(saved.count).toBe(1)
})

test('M3 client summary scheduling edit revalidates availability and matching instead of saving stale choices', async ({ page }) => {
  await beginClient(page, 'Review Schedule Client')
  await finishMatching(page)
  await reviewClient(page)
  await page.getByRole('button', { name: 'Edit Package Details', exact: true }).click()
  await page.getByLabel('PT Package', { exact: true }).selectOption('package-24')
  await page.getByLabel('Weekly frequency', { exact: true }).selectOption('2')
  await returnToClientReview(page)
  await expect(stepHeading(page, 'Client Availability')).toBeVisible()
  await expect(page.getByRole('alert')).toContainText('two possible days')
  // Sunday evening satisfies the day count but no trainer can cover both days.
  await addPreference(page, ['Sunday'])
  await returnToClientReview(page)
  await expect(stepHeading(page, 'Trainer Matching')).toBeVisible()
  await expect(page.getByText(/No active trainer is free for every session/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Return to Review & Confirm' })).toBeDisabled()
  await backTo(page, 'Client Availability')
  const blocks = page.getByLabel('Client availability blocks', { exact: true })
  await expect(blocks).toContainText('Monday')
  await blocks.getByRole('button', { name: 'Remove Sunday 18:00–19:00', exact: true }).click()
  await addPreference(page, ['Wednesday'])
  await returnToClientReview(page)
  await expect(stepHeading(page, 'Trainer Matching')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Find Matching Trainers', exact: true })).toHaveCount(0)
  await expect(page.locator('.matching-day')).toHaveCount(2)
  await expect(page.getByLabel('Matched trainer', { exact: true })).toHaveAttribute('aria-invalid', 'false')
  await expect(page.getByText('Choose a matched trainer.', { exact: true })).toHaveCount(0)
  await returnToClientReview(page)
  await expect(stepHeading(page, 'Review & Confirm')).toBeVisible()
  await expect(clientSummary(page, 'Package Details')).toContainText('Twice per week')
  await expect(clientSummary(page, 'Trainer Matching')).toContainText('Wednesday')
  await expect(clientSummary(page, 'Client Availability')).not.toContainText('Sunday')
  await createClient(page, 'Review Schedule Client')
  const saved = await savedClient(page, 'Review Schedule Client')
  expect(saved.count).toBe(1)
  expect(saved.sessions).toHaveLength(24)
  expect(saved.client.fixedWeeklySchedule.map(slot => slot.day).sort()).toEqual(['Monday', 'Wednesday'])
})

test('M3 Couple summary shows both people and the saved profile isolates their completed forms', async ({ page }) => {
  await page.goto('/#/clients/new')
  await page.getByLabel('Client type', { exact: true }).selectOption('Couple')
  await page.getByLabel('Client 1 name', { exact: true }).fill('Review Alpha')
  await fillClientRequiredFields(page, 'Client 1')
  await page.getByRole('button', { name: 'Client 2', exact: true }).click()
  await page.getByLabel('Client 2 name', { exact: true }).fill('Review Beta')
  await fillClientRequiredFields(page, 'Client 2')
  await continueTo(page, 'Package Details')
  await page.getByLabel('Available from', { exact: true }).fill('2026-09-07')
  await finishMatching(page)
  await reviewClient(page)
  await expect(clientSummary(page, 'General Information')).toContainText('Review Alpha')
  await expect(clientSummary(page, 'General Information')).toContainText('Review Beta')
  await expect(clientSummary(page, 'Health & Assessments')).toHaveCount(0)
  await createClient(page, 'Review Alpha & Review Beta')
  await completeBalances(page, ['Review Alpha', 'Review Beta'], ['10', '25'])
  const beforeView = await page.evaluate(() => localStorage.getItem('fitfinity-m2-demo-db-v4'))
  for (const [person, expected] of [['Review Alpha', '10'], ['Review Beta', '25']]) {
    await page.getByRole('combobox', { name: 'Select client' }).selectOption({ label: person })
    const button = page.getByRole('button', { name: 'Static Balance — Filled', exact: true })
    await button.click()
    const popup = page.getByRole('dialog', { name: 'Static Balance', exact: true })
    await expect(popup.getByLabel('Eyes open — trial 1 (seconds)', { exact: true })).toHaveText(expected)
    await expect(popup.locator('input:not([type=file]), textarea, select, [contenteditable]')).toHaveCount(0)
    await expect(popup.getByRole('button', { name: 'Import this form' })).toBeVisible()
    await expect(popup.getByRole('button', { name: 'Edit', exact: true })).toBeVisible()
    await expect(popup.getByRole('button', { name: 'Save', exact: true })).toHaveCount(0)
    await popup.getByRole('button', { name: 'Close dialog', exact: true }).click()
    await expect(button).toBeFocused()
    await expect(stepHeading(page, 'Health & Assessments')).toBeVisible()
  }
  expect(await page.evaluate(() => localStorage.getItem('fitfinity-m2-demo-db-v4'))).toBe(beforeView)
  await expect(page.getByRole('button', { name: /Hurdle Step Screen — Not filled/ })).toBeVisible()
  expect((await savedClient(page, 'Review Alpha & Review Beta')).client.people.map(person => person.assessments.balance.answers.eyes_open_1))
    .toEqual([10, 25])
})
