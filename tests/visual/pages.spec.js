import { test, expect } from '@playwright/test'
import { assertLayout, assertPopupHeader, assertProgressReady, dismissInboxAlert, assertAttendanceReceipt, dismissOwnConfirmation } from './assert-layout.js'
import { mockPhysicalOrientation } from '../fixtures.js'
import { drawSignature } from '../drawSignature.js'
import { seed } from '../../src/data/seed.js'

const routes = ['dashboard', 'clients', 'clients/new', 'clients/c1', 'trainers', 'trainers/new', 'trainers/t1', 'sessions', 'exercises', 'messages', 'remuneration', 'remuneration/2026-09', 'packages', 'packages/new', 'content', 'admins', 'owner-profile', 'account', 'change-password']

test.beforeEach(async ({ page }) => {
  await mockPhysicalOrientation(page)
  await page.clock.setFixedTime(new Date('2026-09-02T10:00:00Z'))
  const data = structuredClone(seed)
  Object.assign(data.sessions.find(session => session.id === 's1'), { date: '2026-09-02', from: '18:00', to: '19:00' })
  await page.addInitScript(data => {
    if (location.hash === '#/admins/preview-admin') data.users.push({
      id: 'preview-admin', role: 'admin', name: 'Jamie Tan', email: 'office@example.test', status: 'active',
    })
    localStorage.setItem('fitfinity-m2-demo-db-v4', JSON.stringify(data))
    localStorage.setItem('fitfinity-demo-session-v1', JSON.stringify({ userId: location.search === '?signing' ? 'u-marcus' : location.search === '?trainer' ? 'u-daniel' : 'u-owner', expiresAt: Date.now() + 86400000 }))
  }, data)
})

async function open(page, route) {
  await page.goto('/#/' + route)
  await expect(page.locator('.portal-shell')).toHaveAttribute('aria-busy', 'false')
  await expect(page.locator('.sidebar')).toHaveCSS('box-shadow', 'none')
  await page.evaluate(() => document.fonts.ready)
  await expect(page.getByRole('dialog', { name: /Rotate your iPad|Please rotate your device/ })).toHaveCount(0)
}

async function screenshot(page, name, fullPage = true) {
  await assertLayout(page)
  await expect(page).toHaveScreenshot(name + '.png', { fullPage })
}

for (const route of routes) test(`page ${route}`, async ({ page }) => {
  await open(page, route)
  await screenshot(page, route.replaceAll('/', '-'))
  if (route === 'clients/new') {
    const checkbox = await page.getByRole('checkbox', { name: 'Add package now' }).boundingBox()
    const submit = await page.getByRole('button', { name: 'Create Client', exact: true }).boundingBox()
    expect(checkbox.x + checkbox.width).toBeLessThan(submit.x)
    expect(Math.abs(checkbox.y + checkbox.height / 2 - submit.y - submit.height / 2)).toBeLessThan(2)
  }
  if (route === 'remuneration/2026-09') {
    const group = page.getByRole('button', { name: /^Not ready/ })
    await expect(group).toHaveAttribute('aria-expanded', 'false')
    await group.click()
    const badge = page.locator('.remuneration-trainer-row .remuneration-status').first()
    await expect(badge).toHaveText('Not ready')
    const size = await badge.boundingBox()
    expect(size.height).toBeLessThanOrEqual(28)
    expect(size.width).toBeLessThan(100)
  }
  if (route === 'dashboard') {
    await page.getByRole('button', { name: 'Show sessions for 2026-09-02' }).click()
    const day = page.getByRole('dialog', { name: 'Calendar sessions' })
    await expect(day.locator('.calendar-trainer-group').first()).toBeVisible()
    await screenshot(page, 'dashboard-day', false)
    await day.getByRole('button', { name: 'Close calendar sessions' }).click()
    await expect(day).toHaveCount(0)
    await page.getByRole('button', { name: 'Calendar filters' }).click()
    await page.getByRole('button', { name: 'Monthly', exact: true }).click()
    await expect(page.locator('.calendar-month .session-count-icon').first()).toBeVisible()
    await screenshot(page, 'dashboard-month')
    await page.goto('/?trainer#/dashboard')
    await expect(page.locator('.portal-shell')).toHaveAttribute('aria-busy', 'false')
    await expect(page.locator('.sidebar')).toHaveCSS('box-shadow', 'none')
    await page.evaluate(() => document.fonts.ready)
    const name = page.locator('.dashboard-page-head .welcome-name')
    await expect(name).toHaveText('Daniel Lee')
    const greeting = await name.evaluate(node => {
      const heading = node.closest('h1')
      const first = document.createRange()
      first.selectNodeContents(heading.firstChild)
      return { lines: node.getClientRects().length, gap: node.getBoundingClientRect().top - first.getBoundingClientRect().bottom }
    })
    expect(greeting.lines).toBe(1)
    expect(greeting.gap).toBeGreaterThanOrEqual(0)
    await page.getByRole('button', { name: 'Calendar filters' }).click()
    await expect(page.locator('.trainer-agenda .calendar-event').first()).toBeVisible()
    await expect(page.locator('.calendar-grid, .calendar-summary')).toHaveCount(0)
    await screenshot(page, 'dashboard-trainer-week')
    await page.getByRole('button', { name: 'Monthly', exact: true }).click()
    await expect(page.locator('.trainer-agenda')).toHaveCount(0)
    await expect(page.locator('.calendar-month .session-count-icon').first()).toBeVisible()
    await screenshot(page, 'dashboard-trainer-month')
  }
  if (route === 'messages') {
    await page.evaluate(() => {
      const key = 'fitfinity-m2-demo-db-v4'
      const data = JSON.parse(localStorage.getItem(key))
      const session = data.sessions.find(item => item.id === 's1')
      data.messages.push({
        id: 'time-review', recipientRole: 'owner', title: 'Session time change', body: 'The booking stays unchanged until approval.',
        createdAt: new Date().toISOString(), read: false, status: 'pending', sessionId: session.id, clientId: session.clientId,
        request: { type: 'session_time', sessionId: session.id, trainerId: session.trainerId,
          previous: { date: session.date, from: session.from, to: session.to }, next: { date: session.date, from: '19:00', to: '20:00' } },
      })
      localStorage.setItem(key, JSON.stringify(data))
      window.dispatchEvent(new StorageEvent('storage', { key }))
    })
    await dismissInboxAlert(page)
    await page.getByRole('button', { name: 'Open Session time change', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Session time change' })
    await expect(dialog.getByRole('navigation', { name: 'Related records' }).getByRole('button')).toHaveCount(3)
    await expect(dialog.getByRole('button', { name: 'Open', exact: true })).toHaveCount(0)
    await expect(dialog).toHaveScreenshot('message-time-change.png')
  }
  if (route === 'exercises') {
    await expect(page.locator('.exercise-library-page input[type="checkbox"]')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Select', exact: true })).toHaveCount(0)
    await page.getByRole('button', { name: 'List filters' }).click()
    await expect(page.getByRole('searchbox', { name: 'Search exercises' })).toBeVisible()
    await open(page, 'exercises/library-001')
    await expect(page.getByRole('heading', { name: 'Dumbbell renegade row' })).toBeVisible()
    await screenshot(page, 'exercise-view')
    await open(page, 'exercises/library-005')
    await expect(page.locator('.exercise-name')).toHaveAttribute('title', seed.exerciseLibrary[4].name)
    await screenshot(page, 'exercise-long-name')
  }
  if (route === 'admins') {
    await page.goto('about:blank')
    await open(page, 'admins/preview-admin')
    await expect(page.getByRole('heading', { name: 'Jamie Tan' })).toBeVisible()
    const toggle = page.locator('.profile-menu summary')
    if (await toggle.isVisible()) await toggle.click()
    const action = page.getByRole('button', { name: 'Deactivate Admin', exact: true })
    if (page.viewportSize().width <= 600) await expect(action.locator('svg')).toBeHidden()
    else await expect(action.locator('svg')).toBeVisible()
    await screenshot(page, 'admin-profile-menu')
    await action.click()
    await expect(page.getByRole('dialog', { name: 'Deactivate Jamie Tan?' })).toBeVisible()
    await screenshot(page, 'admin-deactivation')
  }
  if (route === 'account') {
    await page.getByRole('button', { name: 'Open profile menu' }).click()
    await page.getByRole('menuitem', { name: 'App diagnostics', exact: true }).click()
    await expect(page.getByRole('dialog', { name: 'App return diagnostics' })).toBeVisible()
    await screenshot(page, 'account-diagnostics')
    await page.getByRole('button', { name: 'Start recording', exact: true }).click()
    const original = JSON.parse(await page.getByLabel('Diagnostic report').inputValue())
    if (test.info().project.name === 'ipad') {
      await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', '/manifest-owner-ipad.webmanifest')
      expect(original.rows.find(row => row.event === 'orientation')?.rotation).toMatchObject({
        target: 'landscape', actual: 'landscape', installed: false, manifest: 'ipad-role', lock: 'unsupported',
      })
      await page.evaluate(() => {
        screen.orientation.type = 'portrait-primary'
        screen.orientation.dispatchEvent(new Event('change'))
      })
    }
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async text => { window.diagnosticCopy = text } } })
      window.dispatchEvent(new Event('focus'))
    })
    await page.getByRole('button', { name: 'Copy report', exact: true }).click()
    const copied = await page.evaluate(() => JSON.parse(window.diagnosticCopy))
    expect(copied.rows.some(row => row.event === 'focus')).toBe(true)
    if (test.info().project.name === 'ipad') {
      expect(copied.rows.filter(row => row.event === 'orientation').map(row => row.rotation.actual))
        .toEqual(['landscape', 'portrait'])
    }

    await page.reload()
    await page.getByRole('button', { name: 'Open profile menu' }).click()
    await page.getByRole('menuitem', { name: 'App diagnostics', exact: true }).click()
    const restored = JSON.parse(await page.getByLabel('Diagnostic report').inputValue())
    expect(restored.rows.some(row => row.page === original.rows[0].page)).toBe(true)
    expect(restored.rows.some(row => row.page !== original.rows[0].page && row.event === 'page-start')).toBe(true)
    await page.getByRole('button', { name: 'Stop and clear', exact: true }).click()
    await expect(page.getByLabel('Diagnostic report')).toHaveValue(JSON.stringify({ until: 0, rows: [] }, null, 2))
  }
})

for (const [route, tabs] of [['clients/c1', ['Package', 'Session History', 'Upcoming Sessions', 'Progress']], ['trainers/t1', ['Permissions', 'Availability', 'Assigned Clients']]]) {
  for (const tab of tabs) test(`${route} ${tab}`, async ({ page }) => {
    await open(page, route)
    const toggle = page.locator('.profile-menu summary')
    if (await toggle.isVisible()) await toggle.click()
    await page.locator('.profile-tabs').getByRole('button', { name: tab, exact: true }).click()
    if (tab === 'Permissions') await expect(page.getByRole('heading', { name: 'Permissions', exact: true })).toBeVisible()
    if (tab === 'Progress') await assertProgressReady(page)
    if (tab === 'Session History' || tab === 'Upcoming Sessions') {
      const row = page.locator('.client-session-list .client-record-row').first()
      const layout = await row.evaluate(element => getComputedStyle(element).gridTemplateColumns)
      if (test.info().project.name === 'phone') expect(layout).toBe('none')
      else {
        const widths = layout.split(' ').map(value => Number.parseFloat(value))
        expect(widths).toHaveLength(3)
        expect(Math.max(...widths) - Math.min(...widths)).toBeLessThan(1)
      }
    }
    await screenshot(page, route.replace('/', '-') + '-' + tab.replaceAll(' ', '-'))
  })
}
for (const route of ['clients/c1', 'trainers/t1', 'owner-profile']) test(`edit ${route}`, async ({ page }) => {
  await open(page, route)
  await page.getByRole('button', { name: 'Edit', exact: true }).first().click()
  await screenshot(page, 'edit-' + route.replace('/', '-'))
})
for (const section of ['Operations', 'Remuneration', 'System', 'Management']) test(`navigation ${section}`, async ({ page }) => {
  await open(page, 'dashboard')
  const drawer = page.getByRole('button', { name: 'Open navigation', exact: true })
  if (await drawer.isVisible()) await drawer.click()
  const toggle = page.getByRole('button', { name: section + ' section', exact: true })
  if (await toggle.getAttribute('aria-expanded') === 'false') await toggle.click()
  await screenshot(page, 'navigation-' + section)
  if (section === 'Operations' && page.viewportSize().width >= 700) {
    const collapse = page.getByRole('button', { name: 'Collapse navigation', exact: true })
    await expect(collapse).toHaveCSS('border-width', '0px')
    await expect(collapse).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    await collapse.click()
    await screenshot(page, 'navigation-collapsed')
  }
})
for (const state of ['calendar', 'month', 'year']) test(`birthday ${state}`, async ({ page }) => {
  await open(page, 'clients/new')
  await page.getByLabel('Client birthday', { exact: true }).fill('02/01/1990')
  await page.getByLabel('Client birthday', { exact: true }).click()
  if (state !== 'calendar') await page.getByRole('combobox', { name: 'Calendar picker ' + state, exact: true }).click()
  // Calendar placement follows the visible viewport. Full-page capture briefly
  // resizes it to 1px, triggering genuine repositioning during the photograph.
  await screenshot(page, 'birthday-' + state, false)
})
for (const [name, route, button] of [
  ['account-menu', 'dashboard', 'Open profile menu'], ['client-deactivation', 'clients/c1', 'Deactivate Client'],
  ['trainer-deactivation', 'trainers/t1', 'Deactivate Trainer'], ['session-postpone', 'sessions', 'Postpone'],
  ['session-edit', 'sessions', 'Edit'], ['session-plan', 'sessions', 'Edit exercise plan'],
  ['admin-create', 'admins', 'Create Admin'], ['content-create', 'content', 'Add Content'],
  ['exercise-create', 'exercises', 'Add Exercise'],
]) test(`popup ${name}`, async ({ page }) => {
  if (name === 'session-postpone') await page.clock.setFixedTime(new Date('2026-09-02T09:00:00Z'))
  await open(page, route === 'sessions' ? 'sessions/s1' : route)
  if (name.endsWith('deactivation')) {
    const toggle = page.locator('.profile-menu summary')
    if (await toggle.isVisible()) await toggle.click()
  }
  await page.getByRole('button', { name: button, exact: true }).first().click()
  if (name === 'account-menu') {
    await expect(page.getByRole('menuitem', { name: 'Check for updates' })).toHaveCount(0)
    await expect(page.getByRole('menuitem', { name: 'App diagnostics' })).toBeVisible()
  }
  if (name === 'session-postpone') await expect(page.getByRole('dialog', { name: 'Postpone this session?' })).toBeVisible()
  if (name === 'session-edit') await expect(page.getByLabel('Session date', { exact: true })).toBeVisible()
  if (name === 'session-plan') await expect(page.getByRole('button', { name: 'Add Exercise', exact: true })).toBeVisible()
  await screenshot(page, name)
  if (name === 'session-plan') await checkPlanSave(page)
})

test('session detail and signing controls', async ({ page }) => {
  await open(page, 'sessions/s1')
  await expect(page.getByRole('button', { name: 'Client Sign', exact: true })).toBeEnabled()
  await screenshot(page, 'session-detail')
  await page.getByRole('button', { name: 'Export Summary' }).click()
  const dialog = page.getByRole('dialog', { name: 'Export Summary' })
  await expect(dialog.getByRole('button', { name: 'Download PDF' })).toBeEnabled()
  await expect(dialog.getByRole('checkbox')).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: 'Share PDF' }).locator('svg')).toHaveCount(1)
  await screenshot(page, 'session-export')
  await dialog.getByRole('button', { name: 'Close dialog' }).click()
  await page.getByRole('button', { name: 'Client Sign', exact: true }).click()
  await expect(page.getByRole('img', { name: 'Draw client signature' })).toBeVisible()
  await screenshot(page, 'session-client-signature')
  await page.getByRole('button', { name: 'Close dialog' }).click()
  await page.goto('/?signing#/sessions/s1')
  const panel = page.locator('.session-acknowledgement-panel')
  const button = name => page.getByRole('button', { name, exact: true })
  await button('Trainer Sign').click()
  await drawSignature(page, 'Draw trainer signature')
  await page.getByRole('checkbox', { name: 'Record late / no-show instead' }).check()
  await button('Complete Session').click()
  await expect(page.getByLabel('Session status summary')).toHaveText('CompletedNo-show')
  await assertAttendanceReceipt(page, 'session_no_show')
  await dismissOwnConfirmation(page)
  await expect(panel).toHaveScreenshot('signing-no-show.png')
  await page.clock.setFixedTime(new Date('2026-09-02T10:15:00Z'))
  await button('Correct').click()
  await drawSignature(page)
  await button('Save Signature').click()
  await expect(page.getByLabel('Session status summary')).toHaveText('Completed')
  await assertAttendanceReceipt(page, 'session_corrected')
  await dismissOwnConfirmation(page)
  await expect(panel.locator('.exercise-video-saved-badge')).toHaveCount(2)
  await expect(panel.locator('.status-badge')).toHaveCount(0)
  await expect(panel).toHaveScreenshot('signing-corrected.png')
  await button('View Trainer Signature').click()
  const evidence = page.getByRole('dialog', { name: 'View Signature' })
  await expect(evidence).toContainText('Original reason')
  await expect(evidence).toContainText('Corrected')
  await expect(evidence).toHaveScreenshot('signing-evidence.png')
  await button('Close dialog').click()
  await button('Open profile menu').click()
  await page.getByRole('menuitem', { name: 'Switch to Light Mode' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await button('View Trainer Signature').click()
  await expect(evidence).toHaveScreenshot('signing-evidence-light.png')
  await button('Close dialog').click()
  await expect(panel).toHaveScreenshot('signing-corrected-light.png')
})

for (let index = 0; index < 11; index += 1) test(`health form ${index + 1}`, async ({ page }) => {
  await open(page, 'clients/c1')
  const toggle = page.locator('.profile-menu summary')
  if (await toggle.isVisible()) await toggle.click()
  await page.locator('.profile-tabs').getByRole('button', { name: 'Health & Assessments', exact: true }).click()
  await page.locator('.assessment-card').nth(index).click()
  const dialog = page.locator('.assessment-dialog')
  await expect(dialog).toBeVisible()
  await assertPopupHeader(page)
  const sections = dialog.locator('.assessment-paper-pages > section')
  await dialog.locator('.assessment-paper-art').evaluateAll(images => Promise.all(images.map(image => image.decode())))
  for (const sheet of await dialog.locator('.assessment-paper-scroll').all()) {
    const overflow = await sheet.evaluate(el => {
      const width = el.scrollWidth - el.clientWidth
      el.scrollLeft = width
      const reached = el.scrollLeft
      el.scrollLeft = 0
      return { width, reached }
    })
    expect(overflow.reached).toBe(overflow.width)
    if (page.viewportSize().width < 816) expect(overflow.width).toBeGreaterThan(0)
  }
  expect(await sections.count()).toBeGreaterThan(0)
  for (const section of await sections.all()) expect(await section.evaluate(element => element.scrollWidth - element.clientWidth)).toBe(0)
  const body = dialog.locator('.modal-body')
  const dimensions = await body.evaluate(element => ({ height: element.clientHeight, total: element.scrollHeight }))
  expect(dimensions.height).toBeGreaterThan(80)
  const offsets = []
  for (let top = 0; top < dimensions.total; top += dimensions.height - 80) {
    const bounded = Math.min(top, dimensions.total - dimensions.height)
    if (!offsets.includes(bounded)) offsets.push(bounded)
  }
  for (let part = 0; part < offsets.length; part += 1) {
    await body.evaluate((element, top) => { element.scrollTop = top }, offsets[part])
    await expect(page).toHaveScreenshot(`health-${index + 1}-segment-${part + 1}.png`)
  }
})

async function checkPlanSave(page) {
  const panel = page.locator('.exercise-plan-panel')
  await panel.getByLabel('Exercise 1 weight', { exact: true }).fill('21 kg')
  await page.evaluate(async () => {
    const { sessionService } = await import('/src/services/sessionService.js')
    const save = sessionService.saveExercisePlan.bind(sessionService)
    const gate = Promise.withResolvers()
    window.releasePlan = gate.resolve
    sessionService.saveExercisePlan = async (...args) => {
      await gate.promise
      return save(...args)
    }
  })
  await panel.getByRole('button', { name: 'Save', exact: true }).click()
  const popup = page.getByRole('dialog', { name: 'Save exercise plan?' })
  await popup.getByRole('button', { name: 'Confirm' }).click()
  const saving = popup.getByRole('button', { name: 'Confirm', description: 'Save Plan', exact: true })
  await expect(saving).toHaveAttribute('aria-busy', 'true')
  await expect(saving).toBeDisabled()
  await expect(saving.locator('.saving-spinner')).toBeVisible()
  await expect(popup.getByRole('button', { name: 'Cancel' })).toBeDisabled()
  await expect(popup.getByRole('button', { name: 'Close dialog' })).toBeDisabled()
  await expect(popup).toHaveScreenshot('exercise-plan-saving.png')
  await page.evaluate(() => window.releasePlan())
  await expect(popup).toHaveCount(0)
  await expect(page).toHaveURL(/#\/sessions\/s1$/)
  await expect(panel.getByRole('button', { name: 'Edit exercise plan' })).toBeEnabled()
  await expect(panel.locator('.exercise-display-list')).toContainText('21 kg')
  await expect(page.locator('.notification-banner')).toBeVisible()
  await expect.poll(() => panel.evaluate(section => {
    const heading = section.querySelector('h2').getBoundingClientRect()
    const banner = document.querySelector('.notification-banner')?.getBoundingClientRect()
    return banner && heading.top >= banner.bottom && heading.bottom < innerHeight
  })).toBe(true)
}
