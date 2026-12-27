import { checkProtectedDialog } from './dialog-dismissal.js'
import { waitForDialogLayout } from './dialog-layout.js'
import { expandFilters } from './expand-filters.js'
import { seed } from '../src/data/seed.js'
import { test, expect, drawClientSignature, saveClientAndReviewCompletion, openSessionCompletion, selectDemoIdentity, expandSidebarSection } from './fixtures.js'

async function navIsOnScreen(sidebar) {
  return sidebar.evaluate(element => {
    const rect = element.getBoundingClientRect()
    const style = getComputedStyle(element)

    return (
      element.classList.contains('mobile-open') &&
      style.visibility !== 'hidden' &&
      style.display !== 'none' &&
      rect.right > 0 &&
      rect.left < window.innerWidth &&
      rect.width > 0
    )
  })
}

async function openNavIfNeeded(page, label = 'Messages') {
  await expandSidebarSection(page, label, { keepOpen: true })
  await expect(page.locator('.portal-shell')).toHaveAttribute('aria-busy', 'false')
  const menu = page.getByRole('button', { name: 'Open navigation' })
  if (!(await menu.isVisible())) return

  const sidebar = page.locator('.sidebar')
  await expect(menu).toHaveAttribute('aria-expanded', 'true')
  await expect.poll(() => navIsOnScreen(sidebar)).toBe(true)
}

async function clickNav(page, name) {
  await openNavIfNeeded(page, name)

  const item = page.locator('.sidebar nav').getByRole('button', {
    name,
    exact: true,
  })

  await expect(item).toBeVisible()
  await item.scrollIntoViewIfNeeded()

  if (await page.getByRole('button', { name: 'Open navigation' }).isVisible()) {
    const itemIsOnScreen = async () => {
      const box = await item.boundingBox()
      const width = await page.evaluate(() => window.innerWidth)
      return Boolean(box && box.x < width && box.x + box.width > 0)
    }

    if (!(await itemIsOnScreen())) {
      await openNavIfNeeded(page, name)
      await item.scrollIntoViewIfNeeded()
    }
    await expect.poll(itemIsOnScreen, { timeout: 5000 }).toBe(true)
  }

  await item.click()
}

async function clickMessages(page) {
  await clickNav(page, 'Messages')
}

async function expectSameRow(locators) {
  const boxes = await Promise.all(locators.map(locator => locator.boundingBox()))
  const ys = boxes.map(box => Math.round(box?.y ?? -999))
  expect(Math.max(...ys) - Math.min(...ys)).toBeLessThanOrEqual(3)
}

async function expectSameHeight(locators) {
  const boxes = await Promise.all(locators.map(locator => locator.boundingBox()))
  const heights = boxes.map(box => Math.round(box?.height ?? -999))
  expect(Math.max(...heights) - Math.min(...heights)).toBeLessThanOrEqual(1)
}

async function expectStandardSectionHeadings(page) {
  const styles = await page.locator('.panel h2').evaluateAll(elements =>
    elements.map(element => {
      const style = getComputedStyle(element)
      return { color: style.color, fontSize: style.fontSize }
    })
  )

  expect([...new Set(styles.map(style => style.fontSize))]).toEqual(['20px'])
  expect([...new Set(styles.map(style => style.color))]).toEqual(['rgb(207, 213, 255)'])
}

async function confirmAction(page, title, confirmLabel) {
  const dialog = page.getByRole('dialog', { name: title })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: ['Stay', 'Leave', 'Reset Demo Data'].includes(confirmLabel) ? confirmLabel : 'Confirm' }).click()
}

async function openSession(page, {
  client = 'Amanda Lim',
  status = '',
} = {}) {
  await expandFilters(page)
  await page.getByLabel('Search sessions').fill(client)
  await page.getByLabel('Filter sessions by status').selectOption(status)
  const firstMatch = page.getByLabel('Session list').locator('.session-list-row').first()
  await expect(firstMatch).toBeVisible()
  await firstMatch.getByRole('button', { name: /View session/ }).click()
}

async function clickProfileTab(page, name) {
  const menu = page.locator('.profile-menu')
  await expect(menu).toBeVisible()
  if (await menu.locator('summary').isVisible()) await menu.locator('summary').click()
  const tab = menu.getByRole('button', { name, exact: true })
  await expect(tab).toBeVisible()
  await tab.click()
}

test.beforeEach(async ({ page }, testInfo) => {
  await page.clock.setFixedTime(new Date('2026-09-02T04:00:00Z'))
  // These session workflows exercise a known ad-hoc booking on the clock date.
  const data = structuredClone(seed)
  if (testInfo.title.startsWith('assigned trainer can edit fixed') || testInfo.title.startsWith('trainer session details use inline')) {
    Object.assign(data.trainers.find(row => row.id === 't1').approvalNeeded, {
      availability: false, sessionTime: false, trainerReassignment: false, fixedWeeklySchedule: false,
    })
  }
  data.sessions.find(item => item.id === 's1').date = '2026-09-02'
  if (['blank exercise blocks save and cancelling it releases Add Exercise', 'exercise plan saves to display rows and overall Edit returns to editor'].includes(testInfo.title)) {
    // These two workflows explicitly require an empty plan; the demo now plans every booking.
    Object.assign(data.sessions.find(item => item.id === 's2'), { status: 'not_planned', exercisePlan: [] })
  }
  await page.addInitScript(data => { if (!localStorage.getItem('fitfinity-m2-demo-db-v4')) localStorage.setItem('fitfinity-m2-demo-db-v4', JSON.stringify(data)) }, data)
  await page.goto('/#/dashboard')
})

test('dashboard places renewal Messages above the calendar without statistics', async ({ page }) => {
  await expect(page.getByRole('heading', { name: 'Calendar' })).toBeVisible()
  await expect(page.locator('.stats-grid')).toHaveCount(0)
  await expect(page.getByLabel('Renewal messages')).toBeVisible()
  const renewalBox = await page.locator('.dashboard-renewals').boundingBox()
  const calendarBox = await page.getByRole('heading', { name: 'Calendar', exact: true }).boundingBox()
  expect(renewalBox.y + renewalBox.height).toBeLessThan(calendarBox.y)
  await expect(page.getByText('Fitfinity Staff', { exact: true })).toHaveCount(0)
  await expect(page.getByText('Owner portal', { exact: true })).toHaveCount(0)

  if (page.viewportSize().width > 780) {
    const sidebar = page.locator('.sidebar')
    await expect(sidebar).toHaveCSS('position', 'fixed')
    await page.evaluate(() => {
      document.body.style.minHeight = '200vh'
      window.scrollTo(0, document.documentElement.scrollHeight)
    })
    await expect.poll(async () => Math.round((await sidebar.boundingBox()).y)).toBe(0)
  }
})

test('client filters are one compact row', async ({ page }) => {
  await clickNav(page, 'Clients')
  await expect(page.locator('.record-panel .list-count')).toHaveText(/^\d+ clients$/)

  await expandFilters(page)
  await expectSameHeight([
    page.getByLabel('Search client'),
    page.getByLabel('Filter clients by status'),
    page.getByLabel('Filter clients by type'),
    page.getByLabel('Filter clients by trainer'),
  ])

  const status = page.getByLabel('Filter clients by status')
  const last = page.getByLabel('Filter clients by trainer')
  await expectSameRow([status, page.getByLabel('Filter clients by type')])
  if ((await page.locator('.list-controls').boundingBox()).width <= 760) {
    expect((await last.boundingBox()).y).toBeGreaterThan((await status.boundingBox()).y)
    expect((await last.boundingBox()).width).toBeGreaterThan((await status.boundingBox()).width)
  } else await expectSameRow([status, last])
})

test('trainer filters are one compact row', async ({ page }) => {
  await clickNav(page, 'Trainers')
  await expect(page.locator('.record-panel .list-count')).toHaveText(/^\d+ trainers$/)

  await expandFilters(page)
  await expectSameHeight([
    page.getByLabel('Search trainer'),
    page.getByLabel('Filter trainers by status'),
    page.getByLabel('Filter trainers by type'),
    page.getByLabel('Filter trainers by gender'),
  ])

  const status = page.getByLabel('Filter trainers by status')
  const last = page.getByLabel('Filter trainers by gender')
  await expectSameRow([status, page.getByLabel('Filter trainers by type')])
  if ((await page.locator('.list-controls').boundingBox()).width <= 760) {
    expect((await last.boundingBox()).y).toBeGreaterThan((await status.boundingBox()).y)
    expect((await last.boundingBox()).width).toBeGreaterThan((await status.boundingBox()).width)
  } else await expectSameRow([status, last])
})

test('trainer client filters keep same layout', async ({ page }) => {
  await selectDemoIdentity(page, 'u-marcus')
  await expect(page.getByRole('heading', { name: 'Welcome back, Marcus Tan' })).toBeVisible()
  await clickNav(page, 'Clients')

  const status = page.getByLabel('Filter clients by status')
  const type = page.getByLabel('Filter clients by type')
  const trainer = page.getByLabel('Filter clients by trainer')

  await expect(status).toBeEnabled()
  await expect(trainer).toHaveCount(0)
  await expectSameRow([status, type])
})

test('owner can edit trainer rates', async ({ page, isMobile }) => {
  await clickNav(page, 'Trainers')
  const selectedRow = page.getByLabel('Trainer list').locator('.selectable-record-row').filter({ hasText: 'Marcus Tan' }).locator('.compact-primary')
  await (isMobile ? selectedRow.tap() : selectedRow.click())
  await expect(page.locator('.page-head .eyebrow')).toHaveText('Trainer')

  const ratesPanel = page.locator('.panel').filter({
    has: page.getByRole('heading', { name: 'Training & Rates' }),
  })

  await ratesPanel.getByRole('button', { name: 'Edit' }).click()
  await ratesPanel.getByLabel('Peak rate', { exact: true }).fill('85')
  await ratesPanel.getByLabel('Off-peak rate', { exact: true }).fill('60')
  await ratesPanel.getByRole('button', { name: 'Save' }).click()
  await confirmAction(page, 'Save trainer rates?', 'Save Rates')

  await expect(ratesPanel.getByText('$85 / session')).toBeVisible()
  await expect(ratesPanel.getByText('$60 / session')).toBeVisible()
})

test('browser back returns client detail to list', async ({ page, isMobile }) => {
  await clickNav(page, 'Clients')
  const selectedRow = page.getByLabel('Client list').locator('.selectable-record-row').filter({ hasText: 'Amanda Lim' }).locator('.compact-primary')
  await (isMobile ? selectedRow.tap() : selectedRow.click())
  await expect(page.locator('.page-head .eyebrow')).toHaveText('Client')
  await expect(page).toHaveURL(/#\/clients\/c1$/)

  await page.goBack()
  await expect(page).toHaveURL(/#\/clients$/)
})

test('client deactivation retains read-only client and session access for the trainer', async ({ page }) => {
  await clickNav(page, 'Clients')
  await page.getByRole('button', { name: 'View Amanda Lim' }).click()
  await expect(page.locator('.profile-menu')).toBeVisible()
  if (await page.locator('.profile-menu summary').isVisible()) {
    await page.locator('.profile-menu summary').click()
  }
  await page.getByRole('button', { name: 'Deactivate Client' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Deactivate Client' }).click()

  await expect(page.getByRole('heading', { name: 'Clients', exact: true })).toBeVisible()
  await selectDemoIdentity(page, 'u-marcus')
  await expect(page.getByRole('heading', { name: 'Welcome back, Marcus Tan' })).toBeVisible()
  await clickNav(page, 'Clients')
  await expandFilters(page)
  await page.getByLabel('Filter clients by status').selectOption('inactive')
  await page.getByRole('button', { name: 'View Amanda Lim' }).click()
  await expect(page.getByLabel('Client status')).toContainText('Inactive')
  await expect(page.getByRole('button', { name: 'Edit', exact: true })).toHaveCount(0)
  await clickProfileTab(page, 'Upcoming Sessions')
  await page.getByLabel('Upcoming Sessions').getByRole('button', { name: 'View', exact: true }).first().click()
  await expect(page.getByText('Client inactive', { exact: true })).toBeVisible()
  await expect(page.locator('.session-overview-panel').getByRole('button', { name: 'Edit', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Client Sign', exact: true })).toHaveCount(0)
})

test('trainer profile keeps status in the name card and account status leaves rates panel', async ({ page }) => {
  await clickNav(page, 'Trainers')
  await page.getByRole('button', { name: 'View Marcus Tan' }).click()

  await expect(page.getByLabel('Trainer status')).toContainText('Active')

  const ratesPanel = page.locator('.panel').filter({
    has: page.getByRole('heading', { name: 'Training & Rates' }),
  })
  await expect(ratesPanel.getByText('Account status')).toHaveCount(0)
  await expect(ratesPanel.getByText('Assigned clients', { exact: true })).toHaveCount(0)

  const generalPanel = page.locator('.panel').filter({
    has: page.getByRole('heading', { name: 'General Information' }),
  })
  const approvalPanel = page.locator('.panel').filter({
    has: page.getByRole('heading', { name: 'Permissions' }),
  })
  await expect(approvalPanel).toHaveCount(0)
  await expect(page.locator('.profile-tabs').getByRole('button', { name: 'Autonomy & Approvals' })).toHaveCount(0)
  await expect(page.getByText(/Uncheck and save/)).toHaveCount(0)

  const [generalBox, ratesBox] = await Promise.all([
    generalPanel.boundingBox(),
    ratesPanel.boundingBox(),
  ])
  expect(ratesBox.y).toBeGreaterThanOrEqual(generalBox.y + generalBox.height - 2)

  if (page.viewportSize().width >= 700) {
    const rowTops = await generalPanel.locator('.profile-info-grid .info-row').evaluateAll(elements =>
      elements.slice(0, 2).map(element => element.getBoundingClientRect().top)
    )
    expect(Math.abs(rowTops[0] - rowTops[1])).toBeLessThanOrEqual(2)
  }

  await clickProfileTab(page, 'Permissions')
  await expect(approvalPanel).toBeVisible()
  await expect(generalPanel).toHaveCount(0)
  const menu = page.locator('.profile-menu')
  await expect(menu).toBeVisible()
  if (await menu.locator('summary').isVisible()) await menu.locator('summary').click()
  await expect(menu.getByRole('button', { name: 'Deactivate Trainer' })).toBeVisible()
  await menu.getByRole('button', { name: 'Availability', exact: true }).click()
  await expect(page.getByText(/Owner view is read-only by design/)).toHaveCount(0)

  await expect(menu.locator('.profile-link[aria-current=true]')).toHaveText('Availability')
  await expect(page.getByRole('heading', { name: 'Approved Availability' })).toBeVisible()
})

test('trainer sidebar exposes Messages and Profile under System', async ({ page }) => {
  await selectDemoIdentity(page, 'u-marcus')
  await expect(page.getByRole('heading', { name: 'Welcome back, Marcus Tan' })).toBeVisible()
  await openNavIfNeeded(page)

  const sidebar = page.locator('.sidebar')
  const system = sidebar.locator('.nav-group').filter({ hasText: 'System' })
  await expect(system.getByRole('button', { name: 'Messages', exact: true })).toBeVisible()
  await expect(system.getByRole('button', { name: 'Profile', exact: true })).toBeVisible()
})

test('System follows Remuneration while topbar controls remain available', async ({ page }) => {
  await openNavIfNeeded(page)
  const sidebar = page.locator('.sidebar')
  const groupLabels = await sidebar.locator('.nav-group-label').allTextContents()

  expect(groupLabels.indexOf('System')).toBe(groupLabels.indexOf('Remuneration') + 1)
  await expect(sidebar.getByRole('button', { name: 'Messages', exact: true })).toBeVisible()
  await expect(sidebar.getByRole('button', { name: 'Profile', exact: true })).toBeVisible()
  const topbarMessages = page.getByRole('banner').getByRole('button', { name: 'Messages' })
  const profile = page.getByRole('button', { name: 'Open profile menu' })
  await expect(topbarMessages).toBeVisible()
  await expect(topbarMessages.locator('.message-icon')).toBeVisible()
  await expect(profile).toBeVisible()
  await expect(profile.locator('.user-avatar')).toBeVisible()
})

test('client status is visible at the card edge and lifecycle action is last', async ({ page }) => {
  await clickNav(page, 'Clients')
  await page.getByRole('button', { name: 'View Amanda Lim' }).click()

  await expect(page.getByLabel('Client status')).toContainText('Active')

  const menu = page.locator('.profile-menu')
  await expect(menu).toBeVisible()
  if (await menu.locator('summary').isVisible()) await menu.locator('summary').click()
  await expect(menu.locator('.profile-tabs button').last()).toHaveText('Deactivate Client')

  // Amanda's package expires on 14 November with nine sessions unused.
  await page.clock.setFixedTime(new Date('2026-11-15T04:00:00Z'))
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Amanda Lim', exact: true })).toBeVisible()
  const header = page.locator('.client-identity')
  await expect(header.getByText('Active', { exact: true })).toBeVisible()
  await expect(header).not.toContainText(/credits left/i)
  await expect(page.getByLabel('Client status')).toHaveText('Active')
  await clickProfileTab(page, 'Package')
  const purchase = page.locator('[data-package-id="client-package-c1"]')
  await expect(purchase.getByText('Expired', { exact: true })).toBeVisible()
  await expect(purchase.getByRole('progressbar', { name: 'Sessions completed' })).toHaveText('3 / 12 sessions completed')
  await expect(header).not.toContainText(/credits left/i)
})

test('assigned trainer can edit fixed weekly schedule directly', async ({ page }) => {
  await selectDemoIdentity(page, 'u-marcus')
  await expect(page.getByRole('heading', { name: 'Welcome back, Marcus Tan' })).toBeVisible()

  await clickNav(page, 'Clients')
  await page.getByRole('button', { name: 'View Amanda Lim' }).click()

  const schedule = page.locator('.schedule-panel')
  await schedule.getByRole('button', { name: 'Edit' }).click()

  const dayBox = await schedule.getByLabel('Training day 1').boundingBox()
  const fromBox = await schedule.getByLabel('Monday from').boundingBox()
  const toBox = await schedule.getByLabel('Monday to').boundingBox()
  const row = await schedule.locator('.schedule-row').first().boundingBox()
  expect(dayBox).not.toBeNull()
  expect(fromBox).not.toBeNull()
  expect(toBox).not.toBeNull()
  expect(fromBox.y).toBe(toBox.y)
  expect(fromBox.x + fromBox.width).toBeLessThan(toBox.x)
  expect(Math.abs(fromBox.width - toBox.width)).toBeLessThan(1)
  expect(toBox.x + toBox.width).toBeLessThanOrEqual(row.x + row.width + 1)
  if (row.width <= 430) {
    expect(dayBox.y + dayBox.height).toBeLessThan(fromBox.y)
    expect(Math.abs(dayBox.width - row.width)).toBeLessThan(1)
  } else {
    expect(dayBox.x + dayBox.width).toBeLessThan(fromBox.x)
    expect(Math.abs(dayBox.width - fromBox.width)).toBeLessThan(1)
    expect(dayBox.y + dayBox.height).toBe(fromBox.y + fromBox.height)
  }

  await schedule.getByLabel('Monday from').fill('18:30')
  await schedule.getByRole('button', { name: 'Save' }).click()
  await confirmAction(page, 'Save fixed weekly schedule?', 'Save Schedule')
  await expect(schedule.getByRole('button', { name: 'Edit', exact: true })).toBeVisible()

  await selectDemoIdentity(page, 'u-owner')
  await expect(page.getByRole('heading', { name: 'Welcome back, Chau' })).toBeVisible()

  await clickMessages(page)
  const notice = page.getByRole('button', { name: 'Open Weekly schedule updated · Amanda Lim', exact: true })
  await expect(notice.getByText('Weekly schedule updated', { exact: true })).toBeVisible()
  await expect(notice.getByText('Marcus Tan updated Amanda Lim’s weekly schedule and moved 9 sessions.', { exact: true })).toBeVisible()
})

test('message becomes read on close and retains consistent row styling', async ({ page }) => {
  // Keep the read action later than every seeded message, on the same business day.
  await page.clock.setFixedTime(new Date('2026-09-02T15:00:00Z'))
  await clickMessages(page)

  await expandFilters(page, 'Message filters')
  const messageFilters = page.locator('#inbox-filters')
  const messageDateControls = messageFilters.locator('.date-filter-control')
  const messageRows = page.getByLabel('Message list').locator('.message-title-row')
  await expect(messageRows).toHaveCount(10)
  await expect(messageRows.locator('.message-title-time')).toHaveCount(10)
  await expect(messageRows.locator('.message-title-time').first()).toHaveAttribute('datetime', /\d{4}-\d{2}-\d{2}T/)
  if (page.viewportSize().width > 620) {
    await expect(page.locator('.message-title-head')).toHaveCount(0)
    await expect(page.getByRole('tab', { name: 'All', exact: true })).toHaveAttribute('aria-selected', 'true')
  }
  await expect(messageFilters.getByText('Start date', { exact: true })).toBeVisible()
  await expect(messageFilters.getByText('End date', { exact: true })).toBeVisible()

  await expectSameHeight([
    page.getByLabel('Search messages'),
    messageDateControls.nth(0),
    messageDateControls.nth(1),
  ])

  if (page.viewportSize().width <= 850) {
    const searchBox = await page.getByLabel('Search messages').boundingBox()
    const fromBox = await messageDateControls.nth(0).boundingBox()
    const toBox = await messageDateControls.nth(1).boundingBox()

    expect(searchBox.y + searchBox.height).toBeLessThanOrEqual(fromBox.y)
    expect(Math.abs(fromBox.y - toBox.y)).toBeLessThanOrEqual(1)
    expect(fromBox.x + fromBox.width).toBeLessThanOrEqual(toBox.x)
    expect(Math.abs(fromBox.width - toBox.width)).toBeLessThanOrEqual(1)
  }

  const row = page.getByLabel('Message list').locator('.message-title-row').filter({
    hasText: 'Renewal follow-up · Nadia Koh',
  })

  await expect(
    page.getByRole('button', { name: 'Open Renewal follow-up · Nadia Koh' }).locator('xpath=ancestor::article[contains(concat(" ", normalize-space(@class), " "), " unread ")]')
  ).toBeVisible()

  const beforeBorder = await row.evaluate(element => getComputedStyle(element).borderTopColor)
  expect(beforeBorder).not.toBe('rgba(0, 0, 0, 0)')

  await page.getByRole('button', { name: 'Open Renewal follow-up · Nadia Koh' }).locator('xpath=ancestor::article[contains(concat(" ", normalize-space(@class), " "), " unread ")]').click()
  await expect(page.getByRole('dialog', { name: 'Open and mark as read?' })).toHaveCount(0)

  const dialog = page.getByRole('dialog', { name: 'Renewal follow-up · Nadia Koh' })
  await expect(dialog).toBeVisible()

  await page.goBack()
  await expect(dialog).toHaveCount(0)

  await expect(
    page.getByRole('button', { name: 'Open Renewal follow-up · Nadia Koh' }).locator('xpath=ancestor::article[contains(concat(" ", normalize-space(@class), " "), " read ")]')
  ).toBeVisible()
  await expect(row).toHaveCSS('border-top-color', beforeBorder)
  await expect(page.getByLabel('Selected message actions')).toHaveCount(0)
  await expect(row.getByRole('button', { name: 'Pin Renewal follow-up · Nadia Koh' })).toBeVisible()
  await expect(row.getByRole('button', { name: 'Mark as Unread' })).toHaveCount(0)

  const search = page.getByLabel('Search messages')
  await search.fill('2 sessions remaining')
  await expect(page.getByLabel('Message list').locator('.message-title-row')).toHaveCount(1)
  await expect(page.getByText('Renewal follow-up · Nadia Koh', { exact: true })).toBeVisible()

  await search.fill('')
  await page.getByLabel('Messages from date').fill('2026-09-02')
  await page.getByLabel('Messages to date').fill('2026-09-02')
  await expect(messageFilters.getByText('Start date', { exact: true })).toHaveCount(0)
  await expect(messageFilters.getByText('End date', { exact: true })).toHaveCount(0)
  await expect(page.getByText('Renewal follow-up · Nadia Koh', { exact: true })).toBeVisible()
  await expect(page.getByText('Messages foundation ready', { exact: true })).toHaveCount(0)

  await page.getByLabel('Messages from date').fill('')
  await page.getByLabel('Messages to date').fill('')
  await page.getByRole('button', { name: 'Open Renewal follow-up · Nadia Koh' }).locator('xpath=ancestor::article[contains(concat(" ", normalize-space(@class), " "), " read ")]').click()
  const reopenedDialog = page.getByRole('dialog', { name: 'Renewal follow-up · Nadia Koh' })
  await waitForDialogLayout(reopenedDialog)
  const footerButtons = reopenedDialog.locator('.message-popup-actions button')
  const sizes = await footerButtons.evaluateAll(buttons => buttons.map(button => ({ width: button.getBoundingClientRect().width, height: button.getBoundingClientRect().height })))
  expect(sizes).toHaveLength(2)
  await expect(reopenedDialog.getByRole('button', { name: 'Mark as Unread' })).toBeVisible()
  for (const size of sizes) {
    expect(size.height).toBeGreaterThanOrEqual(32)
    expect(size.width).toBeGreaterThanOrEqual(44)
  }
  const records = reopenedDialog.getByRole('navigation', { name: 'Related records' })
  const cards = records.getByRole('button')
  await expect(cards).toHaveCount(2)
  await expect(reopenedDialog.getByText('Open', { exact: true })).toHaveCount(0)
  const [first, second] = await cards.evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().toJSON()))
  expect(first.height).toBeGreaterThanOrEqual(44)
  expect(first.width).toBeCloseTo(second.width, 0)
  expect(first.height).toBe(second.height)
  await records.getByRole('button', { name: 'Client · Nadia Koh' }).getByText('Nadia Koh', { exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Nadia Koh' })).toBeVisible()
  await expect(page.locator('.page-head .eyebrow')).toHaveText('Client')
})

test('swipe back visibly moves the whole page before navigating', async ({ page }) => {
  await clickNav(page, 'Clients')
  await page.getByRole('button', { name: 'View Amanda Lim' }).click()

  const portal = page.locator('.portal-main')
  const backBox = await page.getByRole('button', { name: 'Back' }).boundingBox()
  expect(backBox).not.toBeNull()
  const startX = Math.round(backBox.x + backBox.width / 2)

  await page.evaluate(({ startX }) => {
    window.dispatchEvent(new PointerEvent('pointerdown', {
      bubbles: true,
      pointerId: 7,
      pointerType: 'touch',
      clientX: startX,
      clientY: 260,
      isPrimary: true,
    }))

    window.dispatchEvent(new PointerEvent('pointermove', {
      bubbles: true,
      pointerId: 7,
      pointerType: 'touch',
      clientX: startX + 90,
      clientY: 266,
      isPrimary: true,
    }))
  }, { startX })

  await expect.poll(async () =>
    portal.evaluate(element => {
      const transform = getComputedStyle(element).transform
      return transform !== 'none' && transform !== 'matrix(1, 0, 0, 1, 0, 0)'
    })
  ).toBe(true)

  await page.evaluate(({ startX }) => {
    window.dispatchEvent(new PointerEvent('pointerup', {
      bubbles: true,
      pointerId: 7,
      pointerType: 'touch',
      clientX: startX + 140,
      clientY: 270,
      isPrimary: true,
    }))
  }, { startX })

  await expect(page).toHaveURL(/#\/clients$/)
})

test('topbar chevron navigates back without previous-page text', async ({ page }) => {
  await clickNav(page, 'Clients')
  await page.getByRole('button', { name: 'View Amanda Lim' }).click()

  const back = page.getByRole('button', { name: 'Back' })
  await expect(back).toHaveText('')
  await expect(back.locator('svg.control-icon')).toBeVisible()
  await expect(back.locator('svg path')).toHaveAttribute('d', 'm15 6-6 6 6 6')
  await back.click()

  await expect(page).toHaveURL(/#\/clients$/)
  await expect(page.getByRole('button', { name: 'Back', exact: true })).toBeVisible()
})

test('clicking transparent profile-menu scrim closes dropdown', async ({ page }) => {
  await clickNav(page, 'Clients')
  await page.getByRole('button', { name: 'View Amanda Lim' }).click()

  const menu = page.locator('.profile-menu')
  await expect(menu).toBeVisible()
  if (!(await menu.locator('summary').isVisible())) return
  await menu.locator('summary').click()
  await expect(menu).toHaveAttribute('open', '')

  const viewport = page.viewportSize()
  await page.mouse.click(viewport.width - 8, viewport.height - 8)

  await expect(menu).not.toHaveAttribute('open', '')
})


test('detail screen exposes topbar Back without profile-local back control', async ({ page }) => {
  await clickNav(page, 'Clients')
  await expect(page.getByRole('button', { name: 'Back', exact: true })).toBeVisible()

  await page.getByRole('button', { name: 'View Amanda Lim' }).click()

  const back = page.getByRole('button', { name: 'Back' })
  await expect(back).toBeVisible()
  await expect(back).toHaveText('')
  await expect(back.locator('svg.control-icon')).toBeVisible()
  await expect(back.locator('svg path')).toHaveAttribute('d', 'm15 6-6 6 6 6')

  await expect(page.locator('.profile-identity-card .back-link')).toHaveCount(0)
  await expect(page.locator('.profile-back-row')).toHaveCount(0)
})

test('when hamburger is visible Back sits to its left', async ({ page }) => {
  await clickNav(page, 'Clients')
  await page.getByRole('button', { name: 'View Amanda Lim' }).click()

  const back = page.getByRole('button', { name: 'Back' })
  const menu = page.getByRole('button', { name: 'Open navigation' })

  await expect(back).toBeVisible()

  if (await menu.isVisible()) {
    const backBox = await back.boundingBox()
    const menuBox = await menu.boundingBox()

    expect(backBox).not.toBeNull()
    expect(menuBox).not.toBeNull()
    expect(backBox.x).toBeLessThan(menuBox.x)
  }
})

test('Home is square and matches visible hamburger footprint', async ({ page }) => {
  const home = page.getByRole('button', { name: 'Home' })
  const menu = page.getByRole('button', { name: 'Open navigation' })

  await expect(home).toBeVisible()

  const homeBox = await home.boundingBox()
  expect(homeBox).not.toBeNull()
  expect(Math.abs(homeBox.width - homeBox.height)).toBeLessThanOrEqual(1)

  if (await menu.isVisible()) {
    const menuBox = await menu.boundingBox()

    expect(menuBox).not.toBeNull()
    expect(Math.abs(homeBox.width - menuBox.width)).toBeLessThanOrEqual(1)
    expect(Math.abs(homeBox.height - menuBox.height)).toBeLessThanOrEqual(1)
  }
})

test('detail screen exposes Back without profile-local back controls', async ({ page }) => {
  await clickNav(page, 'Clients')
  await expect(page.getByRole('button', { name: 'Back', exact: true })).toBeVisible()

  await page.getByRole('button', { name: 'View Amanda Lim' }).click()

  await expect(page.getByRole('button', { name: 'Back' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Back' })).toHaveText('')
  await expect(page.getByRole('button', { name: 'Back' }).locator('svg.control-icon')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Back' }).locator('svg path')).toHaveAttribute('d', 'm15 6-6 6 6 6')
  await expect(page.locator('.profile-identity-card .back-link')).toHaveCount(0)
  await expect(page.locator('.profile-back-row')).toHaveCount(0)
})

test('when hamburger is visible Back remains to its left', async ({ page }) => {
  await clickNav(page, 'Clients')
  await page.getByRole('button', { name: 'View Amanda Lim' }).click()

  const back = page.getByRole('button', { name: 'Back' })
  const menu = page.getByRole('button', { name: 'Open navigation' })

  await expect(back).toBeVisible()

  if (await menu.isVisible()) {
    const backBox = await back.boundingBox()
    const menuBox = await menu.boundingBox()

    expect(backBox).not.toBeNull()
    expect(menuBox).not.toBeNull()
    expect(backBox.x).toBeLessThan(menuBox.x)
  }
})

test('Home icon is visible in a square button matching visible hamburger', async ({ page }) => {
  const home = page.getByRole('button', { name: 'Home' })
  const icon = home.locator('.home-icon')
  const menu = page.getByRole('button', { name: 'Open navigation' })

  await expect(home).toBeVisible()
  await expect(icon).toBeVisible()

  const homeBox = await home.boundingBox()
  expect(homeBox).not.toBeNull()
  expect(Math.abs(homeBox.width - homeBox.height)).toBeLessThanOrEqual(1)

  if (await menu.isVisible()) {
    const menuBox = await menu.boundingBox()
    expect(menuBox).not.toBeNull()
    expect(Math.abs(homeBox.width - menuBox.width)).toBeLessThanOrEqual(1)
    expect(Math.abs(homeBox.height - menuBox.height)).toBeLessThanOrEqual(1)
  }
})

test('viewport and CSS suppress zoom and pull refresh gestures', async ({ page }) => {
  const viewport = page.locator('meta[name="viewport"]')

  await expect(viewport).toHaveAttribute('content', /maximum-scale=1/)
  await expect(viewport).toHaveAttribute('content', /user-scalable=no/)

  const guards = await page.evaluate(() => ({
    touchAction: getComputedStyle(document.documentElement).touchAction,
    overscrollY: getComputedStyle(document.documentElement).overscrollBehaviorY,
  }))

  expect(guards.touchAction).toBe('pan-y')
  expect(guards.overscrollY).toBe('none')
  const cancelled = await page.locator('.portal-main').evaluate(target => {
    const emit = (type, y, count = 1) => {
      const point = { identifier: 31, clientX: innerWidth / 2, clientY: y }
      const event = new Event(type, { bubbles: true, cancelable: true })
      Object.assign(event, { touches: type === 'touchend' ? [] : Array(count).fill(point), changedTouches: [point] })
      target.dispatchEvent(event)
      return event.defaultPrevented
    }
    const start = emit('touchstart', 180), down = emit('touchmove', 185), up = emit('touchmove', 100)
    emit('touchend', 100)
    const pinchStart = emit('touchstart', 180, 2), pinchMove = emit('touchmove', 200, 2)
    emit('touchend', 200)
    return { start, down, up, pinchStart, pinchMove }
  })
  expect(cancelled).toEqual({ start: false, down: false, up: false, pinchStart: true, pinchMove: true })
})

test('sidebar unread badge content is centred in a compact bubble', async ({ page }) => {
  await openNavIfNeeded(page)
  const badge = page.locator('.nav-count').first()

  if (await badge.isVisible()) {
    const box = await badge.boundingBox()
    const styles = await badge.evaluate(element => {
      const style = getComputedStyle(element)
      return {
        alignItems: style.alignItems,
        justifyContent: style.justifyContent,
      }
    })

    expect(box).not.toBeNull()
    expect(Math.abs(box.width - box.height)).toBeLessThanOrEqual(1)
    expect(styles.alignItems).toBe('center')
    expect(styles.justifyContent).toBe('center')
  }
})

test('sidebar Messages carries the unread count and opens the message list', async ({ page }) => {
  await openNavIfNeeded(page)
  const button = page.locator('.sidebar nav').getByRole('button', { name: 'Messages', exact: true })
  await expect(button.locator('.nav-count')).toBeVisible()
  await button.click()
  await expect(page.getByRole('heading', { name: 'Messages' })).toBeVisible()
})

test('sidebar Messages remains available when every message is read', async ({ page }) => {
  await clickMessages(page)
  const unreadRows = page.getByLabel('Message list').locator('.message-title-row.unread')

  const unreadCount = page.locator('.message-panel .list-count')
  await expect(unreadCount).toHaveText(/^[1-9]\d* new$/)
  let remaining = Number.parseInt(await unreadCount.innerText(), 10)
  while (true) {
    if (await unreadRows.count()) {
      await unreadRows.first().locator('.message-title-button').click()
      await expect(page.getByRole('dialog', { name: 'Open and mark as read?' })).toHaveCount(0)
      await page.getByRole('button', { name: 'Close message' }).click()
      // Closing a message can finish before its read receipt updates the list.
      await expect(page.locator('.message-detail-modal')).toHaveCount(0)
      remaining -= 1
      await expect(unreadCount).toHaveText(`${remaining} new`)
      continue
    }

    const next = page.getByRole('button', { name: 'Next', exact: true })
    if (!(await next.isEnabled())) break
    await next.click()
  }

  expect(remaining).toBe(0)
  await openNavIfNeeded(page)
  const messagesButton = page.locator('.sidebar nav').getByRole('button', { name: 'Messages', exact: true })
  await expect(messagesButton).toBeVisible()
  await expect(messagesButton.locator('.nav-count')).toHaveCount(0)
})

test('dark area anywhere outside message card closes message detail', async ({ page }) => {
  await clickMessages(page)

  const first = page.getByLabel('Message list').locator('.message-title-row').first()
  await first.locator('.message-title-button').click()
  const backdrop = page.locator('.modal-backdrop')
  const dialog = page.locator('.message-detail-modal')

  await expect(backdrop).toBeVisible()
  await expect(dialog).toBeVisible()
  await expect.poll(() => page.evaluate(() => ({
    bodyPosition: document.body.style.position,
    rootOverflow: document.documentElement.style.overflow,
  }))).toEqual({ bodyPosition: 'fixed', rootOverflow: 'hidden' })

  const viewport = page.viewportSize()
  await page.mouse.click(viewport.width - 6, viewport.height - 6)

  await expect(dialog).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => ({
    bodyPosition: document.body.style.position,
    rootOverflow: document.documentElement.style.overflow,
  }))).toEqual({ bodyPosition: '', rootOverflow: '' })
})

test('message dialog is centred against the full viewport', async ({ page }) => {
  await clickMessages(page)
  await page.getByLabel('Message list').locator('.message-title-row').first()
    .locator('.message-title-button').click()
  const dialog = page.locator('.message-detail-modal')
  await waitForDialogLayout(dialog)
  const box = await dialog.boundingBox()
  const viewport = page.viewportSize()

  expect(box).not.toBeNull()
  expect(Math.abs((box.x + box.width / 2) - viewport.width / 2)).toBeLessThanOrEqual(2)
})

test('owner opens session details with client trainer weekday and status', async ({ page }) => {
  await clickNav(page, 'Sessions')
  await openSession(page, { date: '02/09/2026', status: 'planned' })

  await expect(page).toHaveURL(/#\/sessions\/s1$/)
  await expect(page.getByText(/Wednesday,/).first()).toBeVisible()
  await expect(page.getByText('Amanda Lim', { exact: true }).first()).toBeVisible()
  await expect(page.getByText('Marcus Tan', { exact: true }).first()).toBeVisible()
  await expect(page.getByText('Planned', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'View Client' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'View Trainer' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Client Sign' })).toBeVisible()
})

test('client, trainer and session lists share row metrics and middle column position', async ({ page }) => {
  await clickNav(page, 'Clients')
  const clientColumns = await page.locator('.client-compact-grid').first().evaluate(element =>
    getComputedStyle(element).gridTemplateColumns.split(' ').map(parseFloat)
  )
  if (page.viewportSize().width < 768) expect(clientColumns[0]).toBeGreaterThan(clientColumns[1])
  else expect(clientColumns[0]).toBeCloseTo(clientColumns[1], 0)

  await clickNav(page, 'Trainers')
  const trainerColumns = await page.locator('.trainer-compact-grid').first().evaluate(element =>
    getComputedStyle(element).gridTemplateColumns.split(' ').map(parseFloat)
  )
  if (page.viewportSize().width < 768) expect(trainerColumns[0]).toBeGreaterThan(trainerColumns[1])
  else expect(trainerColumns[0]).toBeCloseTo(trainerColumns[1], 0)
  expect(trainerColumns).toEqual(clientColumns)
  const metrics = element => {
    const style = selector => getComputedStyle(element.querySelector(selector))
    return [getComputedStyle(element).gridTemplateColumns, element.children[1].getBoundingClientRect().left,
      getComputedStyle(element).minHeight, style('.compact-primary').fontSize, style('.compact-secondary').fontSize]
  }
  const expected = await page.locator('.trainer-compact-grid.compact-list-row').first().evaluate(metrics)
  await clickNav(page, 'Sessions')
  const rows = page.locator('.session-list-row')
  await expect(rows).toHaveCount(10)
  if (page.viewportSize().width <= 550) {
    await expect(page.locator('.session-compact-grid.compact-list-head')).toBeHidden()
    const first = rows.first()
    const client = await first.locator('.session-client-cell').boundingBox()
    const date = await first.locator('.session-date-cell').boundingBox()
    const arrow = await first.locator('.session-action-cell').boundingBox()
    expect(client.x).toBe(date.x)
    expect(client.width).toBe(date.width)
    expect(client.y + client.height).toBeLessThanOrEqual(date.y)
    expect(client.x + client.width).toBeLessThanOrEqual(arrow.x)
    await expect(first.locator('.session-client-cell .compact-primary')).toHaveCSS('font-size', expected[3])
    await expect(first.locator('.session-coach')).toHaveCSS('font-size', expected[4])
    const time = await first.locator('.session-time').boundingBox()
    const count = await first.locator('.session-number').boundingBox()
    expect(time.x + time.width).toBeCloseTo(count.x + count.width)
    await expectSameRow([first.locator('.session-day'), first.locator('.session-time')])
    await expectSameRow([first.locator('.session-coach'), first.locator('.session-number')])
  } else {
    expect(await rows.first().evaluate(metrics)).toEqual(expected)
    const middle = await page.locator('.session-compact-grid.compact-list-head span').nth(1).boundingBox()
    expect(middle.x).toEqual(expected[1])
  }
  if (page.viewportSize().width > 780) {
    await clickNav(page, 'Messages')
    const timestamp = page.getByLabel('Message list').locator('time.message-title-time').first()
    await expect(timestamp).toBeVisible()
    expect((await timestamp.boundingBox()).x).toEqual(expected[1])
  }
})

test('trainer session list includes only that trainer sessions', async ({ page }) => {
  await selectDemoIdentity(page, 'u-marcus')
  await clickNav(page, 'Sessions')

  const list = page.getByLabel('Session list')
  await expect(list.getByText('Amanda Lim', { exact: true }).first()).toBeVisible()
  if (page.viewportSize().width <= 550) {
    const first = list.locator('.session-list-row').first()
    await expect(list.getByText(/^Trainer:/)).toHaveCount(0)
    await expectSameRow([first.locator('.session-client-name'), first.locator('.session-time')])
    await expectSameRow([first.locator('.session-day'), first.locator('.session-number')])
  }
  await expect(list.getByText('Daniel & Mei Wong', { exact: true })).toHaveCount(0)
  await expect(list.getByText('Farah Noor', { exact: true })).toHaveCount(0)
})

test('blank exercise blocks save and cancelling it releases Add Exercise', async ({ page }) => {
  await selectDemoIdentity(page, 'u-marcus')
  await clickNav(page, 'Sessions')
  await openSession(page, { date: '07/09/2026', status: 'not_planned' })
  const emptyPlan = page.getByRole('button', { name: 'Start Plan' })
  await expect(emptyPlan).toContainText('Start Plan')
  await expect(page.locator('.exercise-plan-head').getByRole('button')).toHaveCount(0)
  await emptyPlan.click()

  const editor = page.locator('.exercise-editor')
  const plan = page.locator('.exercise-plan-panel')
  const addExercise = plan.getByRole('button', { name: 'Add Exercise' })
  const save = plan.getByRole('button', { name: 'Save', exact: true })
  await expect(addExercise).toBeDisabled()
  await expect(save).toBeDisabled()
  await expect(editor.getByLabel('Exercise 1 name')).toHaveClass(/pending-empty/)
  await expect(editor.getByLabel('Exercise 1 details 1')).toHaveCount(0)
  await editor.getByRole('button', { name: 'Add details for exercise 1' }).click()
  await editor.getByRole('button', { name: 'Add details for exercise 1' }).click()
  await expect(editor.getByLabel('Exercise 1 details 1', { exact: true })).toBeVisible()
  await expect(editor.getByLabel('Exercise 1 details 2', { exact: true })).toBeVisible()

  const weightBox = await editor.getByLabel('Exercise 1 weight').boundingBox()
  const detailBox = await editor.getByLabel('Exercise 1 details 1', { exact: true }).boundingBox()
  expect(Math.abs(weightBox.height - detailBox.height)).toBeLessThanOrEqual(1)
  await expect(editor).not.toContainText('Editing 1 exercise')

  await editor.locator('.exercise-editor-row').getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(addExercise).toBeEnabled()
  await expect(save).toBeDisabled()
})

test('exercise plan saves to display rows and overall Edit returns to editor', async ({ page }) => {
  await selectDemoIdentity(page, 'u-marcus')
  await clickNav(page, 'Sessions')
  await openSession(page, { date: '07/09/2026', status: 'not_planned' })
  await page.getByRole('button', { name: 'Start Plan' }).click()
  await page.getByLabel('Exercise 1 name').click()
  await page.getByRole('button', { name: 'Custom Exercise', exact: true }).click()
  await page.getByLabel('Exercise 1 custom name').fill('Romanian Deadlift')
  await page.getByLabel('Exercise 1 reps').fill('8')
  await page.getByLabel('Exercise 1 rounds').fill('3')
  await page.locator('.exercise-plan-panel').getByRole('button', { name: 'Save', exact: true }).click()
  await confirmAction(page, 'Save exercise plan?', 'Save Plan')

  await expect(page.getByLabel('Exercise plan', { exact: true }).getByText('Romanian Deadlift')).toBeVisible()
  const planHeader = page.locator('.exercise-plan-head')
  await expect(planHeader).toHaveCSS('border-bottom-style', 'solid')
  await expect(planHeader).not.toContainText(/\d+ exercises?/)
  const aligned = await planHeader.evaluate(header => {
    const middle = selector => {
      const box = header.querySelector(selector).getBoundingClientRect()
      return box.top + box.height / 2
    }
    return Math.abs(middle('h2') - middle('button[data-action-size="edit"]')) < 1
  })
  expect(aligned).toBe(true)
  const rows = page.getByLabel('Exercise plan', { exact: true })
  await expect(rows).toHaveCSS('border-style', 'none')
  await expect(rows.locator('.exercise-display-row').first()).toHaveCSS('border-top-style', 'none')
  await page.locator('.exercise-plan-panel').getByRole('button', { name: 'Edit exercise plan', exact: true }).click()
  await expect(page.getByLabel('Exercise 1 name')).toContainText('Romanian Deadlift')
  const plan = page.locator('.exercise-plan-panel')
  await plan.getByRole('button', { name: 'Remove exercise 1 from plan' }).click()
  await plan.getByRole('button', { name: 'Save', exact: true }).click()
  await confirmAction(page, 'Save exercise plan?', 'Save Plan')
  await expect(plan.getByRole('button', { name: 'Start Plan' })).toBeVisible()
  await page.reload()
  await expect(plan.getByRole('button', { name: 'Start Plan' })).toBeVisible()
  await expect(page.getByText('Not planned', { exact: true }).first()).toBeVisible()
})

test('exercise dropdown starts with Custom Exercise, keeps Oracle categories and supports search', async ({ page }) => {
  await selectDemoIdentity(page, 'u-marcus')
  await clickNav(page, 'Sessions')
  await openSession(page, { date: '02/09/2026', status: 'planned' })

  const plan = page.locator('.exercise-plan-panel')
  await plan.getByRole('button', { name: 'Edit exercise plan', exact: true }).click()
  const selector = plan.getByLabel('Exercise 1 name')
  await selector.click()
  const menu = plan.getByLabel('Exercise 1 choices')
  await expect(menu.getByRole('button', { name: 'Custom Exercise', exact: true })).toBeVisible()
  await expect(menu.locator('.exercise-picker-group')).toHaveCount(6)
  await expect(menu.locator('.exercise-picker-group').first().locator('strong')).toHaveText('Full Body')
  await expect(menu.locator('.exercise-picker-group button')).toHaveCount(49)
  await plan.getByLabel('Search exercise 1').fill('smith')
  await expect(menu.getByRole('button', { name: 'Smith chest press', exact: true })).toBeVisible()
  await expect(menu.getByRole('button', { name: 'Wall Ball', exact: true })).toHaveCount(0)
})

test('video attaches after planning and remains available for read-only playback after completion', async ({ page, hasTouch }) => {
  await selectDemoIdentity(page, 'u-marcus')
  await clickNav(page, 'Sessions')
  await openSession(page, { date: '02/09/2026', status: 'planned' })

  const plan = page.locator('.exercise-plan-panel')
  await plan.getByRole('button', { name: 'Edit exercise plan', exact: true }).click()
  await expect(plan.getByRole('button', { name: /video/i })).toHaveCount(0)
  await plan.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(plan.getByRole('button', { name: /video for/i }).first()).toBeVisible()
  await expect(plan.locator('.exercise-display-camera.attached')).toHaveCount(0)
  const camera = plan.getByRole('button', { name: /Manage video for/i }).first()
  const exerciseName = (await camera.getAttribute('aria-label')).replace('Manage video for ', '')
  await camera.click()
  const videoDialog = page.getByRole('dialog', { name: exerciseName, exact: true })
  const recordInput = videoDialog.getByLabel(/Record new video for/)
  const attachInput = videoDialog.getByLabel(/Attach video for/)
  await expect(recordInput).toHaveRole('button')
  await expect(videoDialog.locator('input[capture]')).toHaveCount(0)
  await expect(attachInput).toBeAttached()
  await expect(videoDialog.locator('.modal-actions')).toHaveCount(0)
  await checkProtectedDialog(page, hasTouch, videoDialog)
  await videoDialog.getByRole('button', { name: 'Close dialog' }).click()
  await expect(videoDialog).toHaveCount(0)
  await camera.click()
  await expect(videoDialog).toContainText('Maximum video length: 1 minute')
  await attachInput.setInputFiles('tests/fixtures/silent-one-second.webm')
  const originalWarning = videoDialog.getByText(/with any audio and no added captions/)
  await expect.poll(async () => !await videoDialog.count() || await originalWarning.isVisible(), { timeout: 15000 }).toBe(true)
  if (await originalWarning.isVisible()) await videoDialog.getByRole('button', { name: 'Save Video' }).click()
  await expect(videoDialog).toHaveCount(0)
  await expect(plan.locator('.exercise-display-camera.attached').first()).toBeVisible()
  const cameraColours = await plan.locator('.exercise-display-camera svg').evaluateAll(elements =>
    elements.map(element => ({ attached: element.closest('.exercise-display-camera').classList.contains('attached'),
      icon: getComputedStyle(element).color, control: getComputedStyle(element.closest('.exercise-display-camera')).color }))
  )
  expect(cameraColours.some(item => item.attached)).toBe(true)
  expect(cameraColours.some(item => !item.attached)).toBe(true)
  for (const item of cameraColours) {
    expect(item.icon).toBe(item.attached ? 'rgb(200, 206, 255)' : 'rgb(143, 152, 168)')
    expect(item.icon).toBe(item.control)
  }
  await page.clock.setFixedTime(new Date('2026-09-02T10:00:00Z'))
  await page.reload()
  await page.getByRole('button', { name: 'Client Sign' }).click()
  await drawClientSignature(page)
  await saveClientAndReviewCompletion(page)
  await page.getByRole('dialog', { name: 'Trainer signature' }).getByRole('button', { name: 'Complete Session' }).click()
  await expect(page.getByLabel('Session status summary')).toHaveText('Completed')
  await page.reload()
  await expect(page.locator('.portal-shell')).toHaveAttribute('aria-busy', 'false')
  await plan.getByRole('button', { name: /View video for/i }).first().click()
  await expect(videoDialog.locator('video')).toHaveAttribute('src', /^blob:/)
  await expect(videoDialog.locator('video')).toHaveAttribute('controls', '')
  await expect(videoDialog.getByLabel(/Record new video|Attach video/)).toHaveCount(0)
  await expect(videoDialog.getByRole('button', { name: /Save Video|Remove saved video/ })).toHaveCount(0)
  await expect(videoDialog).toContainText('Available until')
  const savedVideo = await page.evaluate(() => JSON.parse(localStorage.getItem('fitfinity-m2-demo-db-v4')).sessions.find(item => item.id === 's1').exercisePlan.find(item => item.videoAttached).video)
  expect(Date.parse(savedVideo.expiresAt) - Date.parse(savedVideo.attachedAt)).toBe(7 * 24 * 60 * 60 * 1000)
  await expect(videoDialog.locator('time')).toHaveAttribute('datetime', savedVideo.expiresAt)
  await videoDialog.getByRole('button', { name: 'Close dialog' }).click()
  await page.getByRole('button', { name: 'Export Summary', exact: true }).click()
  const exportDialog = page.getByRole('dialog', { name: 'Export Summary' })
  const videos = exportDialog.getByRole('group', { name: 'Selected Videos' })
  await expect(videos.getByRole('checkbox')).toHaveCount(1)
  await expect(videos.getByRole('checkbox')).toBeChecked()
  await expect(exportDialog.getByRole('checkbox', { name: 'Include Client-Facing Summary' })).toBeChecked()
  const attachedName = await plan.locator('.exercise-display-camera.attached').getAttribute('aria-label')
  await expect(videos.locator('strong')).toHaveText(attachedName.replace('View video for ', '').split(' — ')[0])
  await videos.getByRole('checkbox').uncheck()
  await expect(videos.getByRole('checkbox')).not.toBeChecked()
  await exportDialog.getByRole('button', { name: 'Close dialog', exact: true }).click()
  await clickNav(page, 'Messages')
  await expect(page.getByRole('button', { name: 'Open Session completed · Amanda Lim', exact: true })).toBeVisible()
  await expect(page.getByText('Exercise video saved: Amanda Lim', { exact: true })).toHaveCount(0)
})

test('only one section edits at a time and navigation warns before discarding it', async ({ page }) => {
  await clickNav(page, 'Trainers')
  await page.getByRole('button', { name: 'View Marcus Tan' }).click()

  const ratesPanel = page.locator('.panel').filter({ has: page.getByRole('heading', { name: 'Training & Rates' }) })
  const generalPanel = page.locator('.panel').filter({ has: page.getByRole('heading', { name: 'General Information' }) })
  await ratesPanel.getByRole('button', { name: 'Edit' }).click()

  await expect(ratesPanel).toHaveClass(/editing-section/)
  await expect(page.locator('.content')).toHaveClass(/edit-active/)
  await expect.poll(() => page.locator('.content').evaluate(element =>
    getComputedStyle(element, '::before').backgroundColor
  )).toBe('rgba(3, 4, 7, 0.62)')
  await page.evaluate(() => document.documentElement.dataset.theme = 'light')
  await expect.poll(() => page.locator('.content').evaluate(element =>
    getComputedStyle(element, '::before').backgroundColor
  )).toBe('rgba(246, 247, 251, 0.62)')
  await expect(ratesPanel.getByLabel('Peak rate', { exact: true })).toBeVisible()
  await page.evaluate(() => document.documentElement.dataset.theme = 'dark')
  await expect(generalPanel.getByRole('button', { name: 'Edit' })).toBeDisabled()
  const save = ratesPanel.getByRole('button', { name: 'Save', exact: true })
  const peak = ratesPanel.getByLabel('Peak rate', { exact: true })
  await expect(save).toBeDisabled()
  const originalRate = await peak.inputValue()
  const revisedRate = String(Number(originalRate) + 1)
  await peak.fill(revisedRate)
  await expect(save).toBeEnabled()
  await peak.fill(originalRate)
  await expect(save).toBeDisabled()
  await expect(page.locator('.content')).toHaveClass(/edit-active/)
  await peak.fill(revisedRate)
  await expect(save).toBeEnabled()

  await clickNav(page, 'Clients')
  await confirmAction(page, 'Leave without saving?', 'Stay')
  await expect(peak).toBeVisible()
  await expect(peak).toHaveValue(revisedRate)

  await page.locator('.sidebar nav button').evaluateAll(buttons => {
    buttons.find(button => button.textContent.trim() === 'Clients').click()
    buttons.find(button => button.textContent.trim() === 'Sessions').click()
  })
  await expect(page.getByRole('dialog', { name: 'Leave without saving?' })).toHaveCount(1)
  await confirmAction(page, 'Leave without saving?', 'Leave')
  await expect(page.getByRole('heading', { name: 'Clients' })).toBeVisible()
  await expect(page.locator('.sidebar nav button.active')).toHaveCount(1)
  await expect(page.locator('.content')).not.toHaveClass(/edit-active/)
})

test('owner can edit session details and add a locked blank exercise at the top', async ({ page }) => {
  await clickNav(page, 'Sessions')
  await openSession(page, { date: '02/09/2026', status: 'planned' })

  const overview = page.locator('.session-overview-panel')
  const overviewEdit = overview.getByRole('button', { name: 'Edit', exact: true })
  const plan = page.locator('.exercise-plan-panel')
  const planEdit = plan.getByRole('button', { name: 'Edit exercise plan', exact: true })
  const outcomePanel = page.locator('.session-outcome-panel')
  const summaryPanel = page.locator('.client-summary-panel')
  const outcomeEdit = outcomePanel.getByRole('button', { name: 'Edit', exact: true })
  const summaryEdit = summaryPanel.getByRole('button', { name: 'Edit', exact: true })
  const editButtons = [overviewEdit, planEdit, outcomeEdit, summaryEdit]
  const editPanels = [overview, plan, outcomePanel, summaryPanel]
  const editBoxes = await Promise.all(editButtons.map(button => button.boundingBox()))
  const panelBoxes = await Promise.all(editPanels.map(panel => panel.boundingBox()))
  const editHeights = editBoxes.map(box => box.height)
  const rightInsets = editBoxes.map((box, index) =>
    panelBoxes[index].x + panelBoxes[index].width - box.x - box.width
  )

  expect(Math.max(...editHeights) - Math.min(...editHeights)).toBeLessThanOrEqual(1)
  expect(Math.max(...rightInsets) - Math.min(...rightInsets)).toBeLessThanOrEqual(1)

  if (page.viewportSize().width <= 780) {
    const headingBox = await overview.getByRole('heading', { name: 'Session Overview' }).boundingBox()
    const statusesBox = await overview.getByLabel('Session status summary').boundingBox()
    expect(statusesBox.y).toBeGreaterThanOrEqual(headingBox.y + headingBox.height)
  }

  await overviewEdit.click()
  await expect(overview).toHaveClass(/editing-section/)
  await expect(page.locator('.content')).toHaveClass(/edit-active/)
  await expect(overview.getByRole('button', { name: /Export Summary|Postpone/ })).toHaveCount(0)
  await expect(overview.getByRole('button', { name: 'Save', exact: true })).toHaveCSS('pointer-events', 'auto')
  await expect(overview.getByRole('button', { name: 'View Client' })).toHaveCount(0)
  await expect(overview.getByRole('button', { name: 'View Trainer' })).toHaveCount(0)
  await expect(overview.getByRole('button', { name: 'Save', exact: true })).toBeVisible()
  await expect(overview.getByRole('button', { name: 'Cancel', exact: true })).toBeVisible()
  await page.getByLabel('Session date').fill('2026-09-03')
  await overview.getByRole('button', { name: 'Save', exact: true }).click()
  await confirmAction(page, 'Save session details?', 'Save Changes')
  await expect(page.getByText(/Thursday,/).first()).toBeVisible()
  await expect(overview.getByRole('button', { name: 'Export Summary' })).toBeVisible()
  await expect(overview.getByRole('button', { name: 'Postpone' })).toBeVisible()

  await plan.getByRole('button', { name: 'Edit exercise plan', exact: true }).click()
  await plan.getByRole('button', { name: 'Add Exercise' }).click()

  const rows = plan.locator('.exercise-editor-row')
  await expect(rows.first()).toHaveClass(/pending/)
  await expect(rows.first().getByLabel('Exercise 1 name')).toContainText('Select exercise')
  for (const field of ['weight', 'reps', 'rounds', 'rest']) {
    await expect(rows.first().getByLabel(`Exercise 1 ${field}`)).toHaveValue('')
  }
  await expect(plan.getByRole('button', { name: 'Add Exercise' })).toBeDisabled()
  await expect(plan.getByRole('button', { name: 'Save', exact: true })).toBeDisabled()

  const trigger = rows.first().getByRole('combobox', { name: 'Exercise 1 name', exact: true })
  await trigger.click()
  const choices = plan.getByLabel('Exercise 1 choices', { exact: true })
  await expect(choices).toBeInViewport()
  await choices.getByRole('button', { name: 'Walking lunges', exact: true }).click()
  await expect(trigger).toHaveText('Walking lunges')
  await expect(trigger).toHaveAttribute('aria-expanded', 'false')
  await expect(plan.getByRole('button', { name: 'Add Exercise' })).toBeEnabled()
  await expect(plan.getByRole('button', { name: 'Save', exact: true })).toBeEnabled()
})

async function expectSingleLineWarning(overview, text) {
  const warning = overview.getByRole('alert')
  await expect(warning).toContainText(text)
  const lines = await warning.evaluate(node => {
    const range = document.createRange()
    range.selectNodeContents(node)
    return range.getClientRects().length
  })
  expect(lines).toBe(1)
}

test('trainer session details use inline booking fields from one Edit entry', async ({ page }) => {
  await selectDemoIdentity(page, 'u-marcus')
  await clickNav(page, 'Sessions')
  await openSession(page, { date: '02/09/2026', status: 'planned' })

  const overview = page.locator('.session-overview-panel')
  await overview.getByRole('button', { name: 'Edit', exact: true }).click()
  await expect(overview.getByRole('button', { name: /Change Date & Time|Change Trainer|Export Summary|Postpone/ })).toHaveCount(0)
  await expect(overview.getByLabel('Requested replacement trainer')).toBeEnabled()
  await expect(overview.getByLabel('Requested session date')).toHaveAttribute('min', '2026-09-02')
  await overview.getByLabel('Requested session date').fill('2026-09-01')
  await expect(overview.getByRole('button', { name: 'Save' })).toBeDisabled()
  await expectSingleLineWarning(overview, 'in the future')
  await overview.getByLabel('Requested session date').fill('2026-09-02')
  await overview.getByLabel('Requested start time').fill('12:00')
  await expect(overview.getByRole('button', { name: 'Save' })).toBeDisabled()
  await overview.getByLabel('Requested start time').fill('18:00')
  await overview.getByLabel('Requested session date').fill('2026-09-04')
  await overview.getByRole('button', { name: 'Save' }).click()
  await confirmAction(page, 'Change session time?', 'Save Changes')
  await expect(page.getByRole('status')).toHaveText('Session updated.')
  await expect(overview).toContainText('04/09/2026')
  await overview.getByRole('button', { name: 'Edit', exact: true }).click()
  await overview.getByLabel('Requested session date').fill('2026-09-05')
  await overview.getByRole('button', { name: 'Save' }).click()
  await page.clock.setFixedTime(new Date('2026-09-04T10:00:00Z'))
  await confirmAction(page, 'Change session time?', 'Save Changes')
  await expect(overview).toBeVisible()
  await expectSingleLineWarning(overview, 'before the session starts')
  await expect(overview.getByRole('button', { name: 'Save' })).toBeDisabled()
  await overview.getByRole('button', { name: 'Cancel', exact: true }).click()
  await overview.getByRole('button', { name: 'Edit', exact: true }).click()
  await expect(overview.getByLabel('Requested session date')).toBeDisabled()
  await overview.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(overview.getByRole('button', { name: 'Export Summary' })).toBeVisible()
  await expect(overview.getByRole('button', { name: 'Postpone' })).toBeVisible()
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('fitfinity-m2-demo-db-v4')).messages.filter(message => message.request?.type === 'session_time' && message.request.sessionId === 's1').length)).toBe(0)
})

test('normal acknowledgement completes session and records one debit state', async ({ page }) => {
  await selectDemoIdentity(page, 'u-marcus')
  await clickNav(page, 'Sessions')

  await openSession(page, { date: '02/09/2026', status: 'planned' })
  await page.clock.setFixedTime(new Date('2026-09-02T10:00:00Z'))
  await page.reload()
  await page.getByRole('button', { name: 'Client Sign' }).click()
  const acknowledgement = page.getByRole('dialog', { name: 'Client signature' })
  await acknowledgement.getByRole('button', { name: 'Close dialog' }).click()
  await expect(acknowledgement).toHaveCount(0)
  await page.getByRole('button', { name: 'Client Sign' }).click()
  await drawClientSignature(page)
  await saveClientAndReviewCompletion(page, 'Session completed as planned.')
  await page.getByRole('dialog', { name: 'Trainer signature' }).getByRole('button', { name: 'Complete Session' }).click()

  await expect(page.getByLabel('Session status summary')).toHaveText('Completed')
  await expect(page.getByRole('button', { name: 'Update Completion' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Complete Session', exact: true })).toHaveCount(0)
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('fitfinity-m2-demo-db-v4')))
  const session = saved.sessions.find(item => item.id === 's1')
  expect(session.whatsappOpenedAt).toBeFalsy()
  expect(session.acknowledgementHistory).toEqual([session.acknowledgement])
  await expect(page.locator('.signoff-row time').first()).toHaveAttribute('datetime', session.signoffHistory[0].recordedAt)
  expect(saved.packageCreditTransactions.filter(item => item.sessionId === 's1')).toHaveLength(1)
})

test('trainer no-show completes without client signature and correction preserves its timestamped history and single debit', async ({ page }) => {
  await selectDemoIdentity(page, 'u-marcus')
  await clickNav(page, 'Sessions')

  await openSession(page, { date: '02/09/2026', status: 'planned' })
  await page.clock.setFixedTime(new Date('2026-09-02T10:00:00Z'))
  await page.reload()
  await openSessionCompletion(page)
  await page.getByRole('dialog', { name: 'Trainer signature' })
    .getByRole('checkbox', { name: 'Record late / no-show instead' }).click()

  const conversion = page.getByRole('dialog', { name: 'Trainer signature' })
  await expect(conversion.getByLabel('Client name')).toHaveCount(0)
  await conversion.getByLabel('Acknowledgement note').fill('No-show selected by mistake')
  await page.getByRole('dialog', { name: 'Trainer signature' }).getByRole('button', { name: 'Complete Session' }).click()

  await expect(page.getByLabel('Session status summary')).toHaveText('CompletedNo-show')
  const noShow = await page.evaluate(() => JSON.parse(localStorage.getItem('fitfinity-m2-demo-db-v4')).sessions.find(item => item.id === 's1').acknowledgement)
  await page.clock.setFixedTime(new Date('2026-09-02T10:10:00Z'))
  await page.reload()
  await page.getByRole('button', { name: 'Correct' }).click()
  const signing = page.getByRole('dialog', { name: 'Client signature' })
  await expect(signing.getByRole('button', { name: 'Save Signature' })).toBeDisabled()
  await expect(signing.getByRole('checkbox', { name: 'Record late / no-show instead' })).toHaveCount(0)
  await expect(signing.getByLabel('Acknowledgement note')).toHaveCount(0)
  await drawClientSignature(page)
  await signing.getByRole('button', { name: 'Save Signature' }).click()
  // No-show is already Completed. Wait for the saved correction before reload.
  await expect(page.getByRole('button', { name: 'View Client Signature', exact: true })).toBeVisible()
  await expect(page.locator('.signoff-row time')).toHaveCount(2)
  await expect(page.locator('.signoff-row time').first()).toHaveAttribute('datetime', '2026-09-02T10:10:00.000Z')
  await expect(page.getByLabel('Session status summary')).toHaveText('Completed')
  await page.reload()
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('fitfinity-m2-demo-db-v4')))
  const session = saved.sessions.find(item => item.id === 's1')
  expect(session.acknowledgementHistory).toEqual([noShow, session.acknowledgement])
  expect(session.acknowledgement.recordedAt).toBe('2026-09-02T10:10:00.000Z')
  expect(session.acknowledgement.recordedBy).toEqual({ id: 'u-marcus', name: 'Marcus Tan', role: 'trainer' })
  await page.getByRole('button', { name: 'View Trainer Signature' }).click()
  const history = page.getByRole('dialog', { name: 'View Signature' })
  await expect(history).toContainText('No-show selected by mistake')
  await expect(history).toContainText('Original reason')
  await expect(history).toContainText('Corrected')
  await expect(history.locator('time').first()).toHaveAttribute('datetime', noShow.recordedAt)
  await expect(history.locator('time').last()).toHaveAttribute('datetime', session.acknowledgement.recordedAt)
  await history.getByRole('button', { name: 'Close dialog' }).click()
  await expect(page.getByRole('button', { name: 'Update Completion' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Complete Session' })).toHaveCount(0)
  expect(saved.packageCreditTransactions.filter(item => item.sessionId === 's1')).toHaveLength(1)
})

test('Sessions defaults to Upcoming and All keeps unfinished first after detail Back for both roles', async ({ page, isMobile }) => {
  for (const user of ['u-owner', 'u-marcus']) {
    if (user === 'u-marcus') await selectDemoIdentity(page, user)
    await clickNav(page, 'Sessions')
    await expandFilters(page)
    const period = page.getByLabel('Filter sessions by period')
    const search = page.getByLabel('Search sessions')
    const rows = page.getByLabel('Session list').locator('.session-list-row')
    await expect(period).toHaveValue('upcoming')
    await expect(search).toHaveValue('')
    await search.fill('Amanda')
    await expect(rows).toHaveCount(9)
    await expect(rows.locator('.session-date-cell .compact-primary')).toHaveText([
      '02/09/2026', '14/09/2026', '21/09/2026',
      '28/09/2026', '05/10/2026', '12/10/2026', '19/10/2026', '26/10/2026', '02/11/2026',
    ])
    await period.selectOption('all')
    await expect(rows).toHaveCount(10)
    await expect(rows.locator('.session-date-cell .compact-primary')).toHaveText([
      '02/09/2026', '14/09/2026', '21/09/2026', '28/09/2026', '05/10/2026',
      '12/10/2026', '19/10/2026', '26/10/2026', '02/11/2026', '31/08/2026',
    ])
    await page.getByRole('button', { name: 'Next', exact: true }).click()
    await expect(rows.locator('.session-date-cell .compact-primary')).toHaveText(['24/08/2026', '17/08/2026'])
    const selectedRow = rows.first().locator('.session-date-cell')
    await (isMobile ? selectedRow.tap() : selectedRow.click())
    await expect(page.getByRole('heading', { name: 'Session Overview', exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Back', exact: true }).click()
    await expect(page).toHaveURL(/#\/sessions$/)
    await expect(period).toHaveValue('all')
    await expect(search).toHaveValue('Amanda')
    await expect(page.getByLabel('List pages')).toContainText('Page 2')
    await expect(rows.locator('.session-date-cell .compact-primary')).toHaveText(['24/08/2026', '17/08/2026'])
  }
})

test('client and trainer profiles use the shared pink initials avatar', async ({ page }) => {
  await clickNav(page, 'Clients')
  await page.getByRole('button', { name: 'View Amanda Lim' }).click()
  await expect(page.locator('.profile-avatar')).toHaveText('AL')
  await expectStandardSectionHeadings(page)
  const clientName = await page.getByRole('heading', { name: 'Amanda Lim' }).boundingBox()
  const clientStatus = await page.getByLabel('Client status').boundingBox()
  expect(clientStatus.x).toBeGreaterThan(clientName.x + clientName.width)

  await page.getByRole('button', { name: 'Back' }).click()
  await clickNav(page, 'Trainers')
  await page.getByRole('button', { name: 'View Marcus Tan' }).click()
  await expect(page.locator('.profile-avatar')).toHaveText('MT')
  await expectStandardSectionHeadings(page)
})

test('tablet and desktop profile name cards and navigation stay in single rows', async ({ page }) => {
  const viewport = page.viewportSize()
  if (viewport.width < 700) return

  await clickNav(page, 'Clients')
  await page.getByRole('button', { name: 'View Amanda Lim' }).click()

  const avatarBox = await page.locator('.profile-avatar').boundingBox()
  const nameBox = await page.getByRole('heading', { name: 'Amanda Lim' }).boundingBox()
  expect(avatarBox).not.toBeNull()
  expect(nameBox).not.toBeNull()
  expect(Math.abs((avatarBox.y + avatarBox.height / 2) - (nameBox.y + nameBox.height / 2))).toBeLessThanOrEqual(16)

  await expect(page.locator('.profile-menu>summary')).toBeHidden()
  const tabs = page.locator('.profile-menu .profile-tabs button')
  const tabBoxes = await tabs.evaluateAll(elements => elements.map(element => element.getBoundingClientRect().top))
  expect(Math.max(...tabBoxes) - Math.min(...tabBoxes)).toBeLessThanOrEqual(2)

  await page.getByRole('button', { name: 'Back' }).click()
  await clickNav(page, 'Trainers')
  await page.getByRole('button', { name: 'View Marcus Tan' }).click()
  await expect(page.locator('.profile-menu>summary')).toBeHidden()
  const trainerTabBoxes = await page.locator('.profile-menu .profile-tabs button')
    .evaluateAll(elements => elements.map(element => element.getBoundingClientRect().top))
  expect(Math.max(...trainerTabBoxes) - Math.min(...trainerTabBoxes)).toBeLessThanOrEqual(2)
})

test('client profile navigation tabs contain package session and progress data', async ({ page }) => {
  await clickNav(page, 'Clients')
  await page.getByRole('button', { name: 'View Amanda Lim' }).click()

  await clickProfileTab(page, 'Package')
  await expect(page.getByRole('heading', { name: 'Packages', exact: true })).toBeVisible()
  await expect(page.locator('.package-purchase-toggle').first()).toHaveAttribute('aria-expanded', 'true')
  await expect(page.locator('.package-purchase')).toHaveCount(3)
  await expect(page.getByText('17 / 90 days')).toBeVisible()
  await expect(page.getByText('Once weekly')).toBeVisible()

  await clickProfileTab(page, 'Session History')
  await expect(page.getByLabel('Session History', { exact: true }).locator('.client-record-row')).toHaveCount(3)

  await clickProfileTab(page, 'Upcoming Sessions')
  await expect(page.getByLabel('Upcoming Sessions', { exact: true }).locator('.client-record-row')).toHaveCount(9)
  await expect(page.getByLabel('Upcoming Sessions', { exact: true })).toContainText('Session 12 / 12')

  await clickProfileTab(page, 'Progress')
  await expect(page.getByRole('heading', { name: 'Past Progress', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: /Download Progress/i })).toHaveCount(0)
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true })
    Object.defineProperty(navigator, 'share', { configurable: true, value: async ({ files }) => { window.__report = files[0] } })
  })
  const share = page.getByRole('button', { name: 'Share Progress Report PDF' })
  await share.click()
  await expect(share).toBeEnabled()
  const report = await page.evaluate(async () => ({ name: window.__report.name, content: new TextDecoder('latin1').decode(await window.__report.arrayBuffer()) }))
  expect(report.name).toBe('amanda-lim-progress-report.pdf')
  expect(report.content).toMatch(/^%PDF-1\.4\n/)
  expect(report.content).toContain('/Count 6 /Kids')
  expect(report.content.match(/\/Subtype \/Image/g)).toHaveLength(6)
  expect(report.content).toMatch(/%%EOF\n$/)
  // Every completed session has the same six exercises; future plans add no report points.
  await expect(page.locator('.strength-progress-name')).toHaveText([
    'Goblet Squat', 'Seated Cable Row', 'DB Chest Press', 'Romanian Deadlift', 'Lat Pulldown', 'Walking Lunge',
  ])
  const exerciseRows = page.locator('.strength-progress-row')
  await expect(exerciseRows).toHaveCount(6)
  const loads = [[14, 15, 16], [22, 23, 24], [8, 9, 10], [28, 29, 30], [26, 27, 28], [6, 7, 8]]
  for (let index = 0; index < loads.length; index += 1) {
    await exerciseRows.nth(index).click()
    await expect(page.locator('.strength-chart g > title')).toHaveText(loads[index].map((load, point) => `${['17', '24', '31'][point]}/08/2026: ${load} kg`))
    await expect(exerciseRows.nth(index).locator(':scope > span').nth(1)).toHaveText('3')
    await exerciseRows.nth(index).click()
  }
  await expect(page.getByLabel('Strength progress exercise')).toHaveCount(0)
  await expect(page.locator('.strength-progress .strength-chart')).toHaveCount(0)
  await page.getByRole('button', { name: 'Show Goblet Squat progress chart', exact: true }).click()
  await expect(page.getByRole('img', { name: 'Goblet Squat load progress chart' })).toBeVisible()
  await page.getByRole('button', { name: 'Show Seated Cable Row progress chart', exact: true }).click()
  await expect(page.getByRole('img', { name: 'Goblet Squat load progress chart' })).toHaveCount(0)
  const chart = page.getByRole('img', { name: 'Seated Cable Row load progress chart' })
  await expect(chart).toBeVisible()
  const chartBox = await chart.boundingBox(), rowBox = await exerciseRows.nth(1).boundingBox()
  expect(chartBox.width).toBeLessThanOrEqual(rowBox.width)
  expect(chartBox.y).toBeGreaterThan(rowBox.y + rowBox.height)
  await page.getByRole('button', { name: 'Hide Seated Cable Row progress chart', exact: true }).click()
  await expect(page.locator('.strength-progress .strength-chart')).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1)
  await expect(page.getByRole('heading', { name: 'Completed Sessions' })).toHaveCount(0)

  if (page.viewportSize().width <= 620) {
    const exportBox = await share.boundingBox()
    const titleBox = await page.getByRole('heading', { name: 'Progress', exact: true }).boundingBox()
    expect(exportBox.width).toBe(32)
    expect(exportBox.height).toBe(32)
    expect(exportBox.y).toBeGreaterThan(titleBox.y)
  }

  // Chart removal precedes the closing chevron's transition; measure its settled edge.
  await exerciseRows.first().locator('.strength-progress-chevron').evaluate(async chevron => {
    await Promise.all(chevron.getAnimations().map(animation => animation.finished))
  })
  const aligned = await exerciseRows.first().evaluate(row => {
    const headings = row.closest('.strength-progress-list').querySelector('.strength-progress-columns').children
    return [...row.children].map((cell, index) => Math.abs(cell.getBoundingClientRect().right - headings[index].getBoundingClientRect().right))
  })
  for (const distance of aligned) expect(distance).toBeLessThanOrEqual(1)

  // Reset uses the current business date for every client, then preserves the
  // saved timeline on reload. This exercises the actual injected reset service.
  await page.clock.setFixedTime(new Date('2026-09-10T04:00:00Z'))
  await openNavIfNeeded(page)
  await page.getByRole('button', { name: 'Reset Demo Data', exact: true }).click()
  await confirmAction(page, 'Reset all demo data?', 'Reset Demo Data')
  await expect(page.getByRole('heading', { name: 'Welcome back, Chau', exact: true })).toBeVisible()
  const fresh = await page.evaluate(() => JSON.parse(localStorage.getItem('fitfinity-m2-demo-db-v4')))
  expect(fresh.demoReferenceDate).toBe('2026-09-10')
  for (const client of fresh.clients) {
    const sessions = fresh.sessions.filter(session => session.clientId === client.id)
    const completed = sessions.filter(session => session.status === 'completed')
    expect(sessions.filter(session => session.date < fresh.demoReferenceDate)).toEqual(completed)
    expect(completed).toHaveLength(client.package.used)
    expect(client.strengthProgress).toHaveLength(6)
    for (const exercise of client.strengthProgress) {
      expect(exercise.points.map(point => point.sessionId).sort()).toEqual(completed.map(session => session.id).sort())
      for (const point of exercise.points) {
        const session = completed.find(item => item.id === point.sessionId)
        expect(point.date).toBe(session.date)
        expect(point.packageId).toBe(session.packageId)
        expect(point.load).toBe(parseFloat(session.exercisePlan.find(row => row.name === exercise.name).weight))
      }
    }
  }
  await page.goto('/#/clients/c1')
  await clickProfileTab(page, 'Session History')
  await expect(page.getByLabel('Session History', { exact: true }).locator('article')).toHaveCount(3)
  await expect(page.getByLabel('Session History summary', { exact: true })).toHaveCount(0)
  await clickProfileTab(page, 'Progress')
  const progressTitle = page.locator('.package-purchase-toggle').first()
  await expect(progressTitle).toHaveAttribute('aria-expanded', 'true')
  await expect(progressTitle.locator('strong')).toHaveText('12 Sessions')
  await expect(progressTitle.locator('.package-purchase-dates')).toHaveText('24/08/2026 – 21/11/2026')
  await expect(page.locator('.strength-progress-row > span:nth-child(4)')).toHaveText(['3', '3', '3', '3', '3', '3'])
  const titleBox = await progressTitle.locator('strong').boundingBox()
  const datesBox = await progressTitle.locator('.package-purchase-dates').boundingBox()
  expect(datesBox.y).toBeGreaterThanOrEqual(titleBox.y + titleBox.height)
  expect(Math.abs(datesBox.x - titleBox.x)).toBeLessThanOrEqual(1)
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false)
  await page.clock.setFixedTime(new Date('2026-09-11T04:00:00Z'))
  await page.reload()
  await expect(page.getByLabel('Package progress summary', { exact: true })).toHaveCount(0)
  await expect(page.locator('.strength-progress-row > span:nth-child(4)')).toHaveText(['3', '3', '3', '3', '3', '3'])
  const retained = await page.evaluate(() => JSON.parse(localStorage.getItem('fitfinity-m2-demo-db-v4')))
  expect(retained.sessions).toEqual(fresh.sessions)
  expect(retained.clients.map(client => client.strengthProgress)).toEqual(fresh.clients.map(client => client.strengthProgress))
})

test('client contact editing uses structured phone and emergency fields', async ({ page }) => {
  await clickNav(page, 'Clients')
  await page.getByRole('button', { name: 'View Amanda Lim' }).click()

  await expect(page.getByText('Package validity', { exact: true })).toHaveCount(0)
  const general = page.locator('.panel').filter({ has: page.getByRole('heading', { name: 'General Information' }) })
  const schedule = page.locator('.schedule-panel')
  const [generalBox, scheduleBox] = await Promise.all([general.boundingBox(), schedule.boundingBox()])
  expect(scheduleBox.y).toBeGreaterThanOrEqual(generalBox.y + generalBox.height - 2)

  if (page.viewportSize().width >= 700) {
    const rowTops = await general.locator('.profile-info-grid .info-row').evaluateAll(elements =>
      elements.map(element => Math.round(element.getBoundingClientRect().top))
    )
    expect(rowTops).toHaveLength(9)
    for (let index = 0; index < rowTops.length; index += 3) {
      const row = rowTops.slice(index, index + 3)
      expect(Math.max(...row) - Math.min(...row)).toBeLessThanOrEqual(2)
      if (index > 0) expect(row[0]).toBeGreaterThan(rowTops[index - 1])
    }

    const gridBox = await general.locator('.profile-info-grid').boundingBox()
    const emergencyBox = await general.locator('.emergency-contact-row').boundingBox()
    expect(emergencyBox.width).toBeLessThan(gridBox.width * 0.75)
  }
  await general.getByRole('button', { name: 'Edit', exact: true }).click()

  const phoneCode = general.getByLabel('Client phone country code')
  const phoneNumber = general.getByLabel('Client phone number', { exact: true })
  await expectSameRow([phoneCode, phoneNumber])
  await expect(general.getByLabel('Client emergency contact relationship')).toBeVisible()
  await expectSameRow([
    general.getByLabel('Client emergency contact country code'),
    general.getByLabel('Client emergency contact phone number'),
  ])
  const genderPreference = general.getByLabel('Gender preference')
  await expect(genderPreference).toHaveCount(0)
  const labelStyles = await general.locator('.onboarding-label').evaluateAll(labels => labels.map(label => {
    const style = getComputedStyle(label)
    return [style.fontSize, style.fontWeight, style.color]
  }))
  expect(new Set(labelStyles.map(style => JSON.stringify(style))).size).toBe(1)
  expect(labelStyles[0][0]).toBe('13px')
  await phoneNumber.fill('91234568')
  await general.getByLabel('Remarks').fill('Contact details updated')
  await general.getByRole('button', { name: 'Save', exact: true }).click()
  await confirmAction(page, 'Save client information?', 'Save Changes')
  await expect(general.getByText('Contact details updated', { exact: true })).toBeVisible()
  const mobile = general.locator('.info-row').filter({ has: page.getByText('Mobile Number', { exact: true }) }).locator('strong')
  await expect(mobile).toHaveText('+65 9123 4568')
  await page.reload()
  await expect(mobile).toHaveText('+65 9123 4568')
})

test('trainer assigned clients provide search and package filters', async ({ page }) => {
  await clickNav(page, 'Trainers')
  await page.getByRole('button', { name: 'View Marcus Tan' }).click()
  await clickProfileTab(page, 'Assigned Clients')

  await expandFilters(page)
  const search = page.getByLabel('Search assigned clients')
  await expect(search).toBeVisible()
  await expect(page.getByLabel('Filter assigned clients by type')).toBeVisible()
  const frequency = page.getByLabel('Filter assigned clients by frequency')
  await expect(frequency).toBeVisible()
  await expect(frequency.locator('option')).toHaveCount(8)
  const assigned = page.getByLabel('Assigned client list')
  await expect(assigned.getByText('Type', { exact: true })).toBeVisible()
  await expect(assigned.getByText('Package', { exact: true })).toHaveCount(0)
  await expect(assigned.getByText(/sessions|weekly/i)).toHaveCount(0)
  await expectSameHeight([
    search,
    page.getByLabel('Filter assigned clients by type'),
    page.getByLabel('Filter assigned clients by frequency'),
  ])
  expect(await page.getByLabel('Assigned client list').locator('.compact-list-row').count()).toBeLessThanOrEqual(10)
  await search.fill('Amanda')
  await expect(page.getByText('Amanda Lim', { exact: true })).toBeVisible()
})

test('substantial demo lists enforce ten items per page', async ({ page }) => {
  await clickNav(page, 'Clients')
  await expect(page.getByLabel('Client list').locator('.compact-list-row')).toHaveCount(10)
  await expect(page.getByRole('button', { name: 'Next' })).toBeEnabled()

  await clickNav(page, 'Trainers')
  await expect(page.getByLabel('Trainer list').locator('.compact-list-row')).toHaveCount(10)
  await expect(page.getByRole('button', { name: 'Next' })).toBeEnabled()

  await clickNav(page, 'Sessions')
  await expect(page.getByLabel('Session list').locator('.session-list-row')).toHaveCount(10)
  await expect(page.getByRole('button', { name: 'Next' })).toBeEnabled()

  await clickMessages(page)
  await expect(page.getByLabel('Message list').locator('.message-title-row')).toHaveCount(10)
  await expect(page.getByRole('button', { name: 'Next' })).toBeEnabled()
})

test('Sessions reuses the compact Client-list structure', async ({ page }) => {
  await clickNav(page, 'Sessions')
  await expandFilters(page)
  const sessionFilters = page.locator('.session-controls')
  await expect(page.locator('.session-compact-list.compact-list')).toBeVisible()
  await expect(page.getByLabel('Session list').locator('.compact-list-row').first()).toBeVisible()
  await expect(page.getByLabel('Search sessions')).toBeVisible()
  await expect(sessionFilters.getByText('Start date', { exact: true })).toBeVisible()
  await expect(sessionFilters.getByText('End date', { exact: true })).toBeVisible()
  await expectSameHeight([
    page.getByLabel('Search sessions'),
    page.getByLabel('Filter sessions by period'),
    page.getByLabel('Filter sessions by status'),
    sessionFilters.locator('.date-filter-control').nth(0),
    sessionFilters.locator('.date-filter-control').nth(1),
  ])

  const searchBox = await page.getByLabel('Search sessions').boundingBox()
  const periodBox = await page.getByLabel('Filter sessions by period').boundingBox()
  const statusBox = await page.getByLabel('Filter sessions by status').boundingBox()
  const fromBox = await sessionFilters.locator('.date-filter-control').nth(0).boundingBox()
  const toBox = await sessionFilters.locator('.date-filter-control').nth(1).boundingBox()
  expect(searchBox.y + searchBox.height).toBeLessThanOrEqual(periodBox.y)

  if (page.viewportSize().width > 900) {
    expect(Math.max(periodBox.y, statusBox.y, fromBox.y, toBox.y) - Math.min(periodBox.y, statusBox.y, fromBox.y, toBox.y)).toBeLessThanOrEqual(1)
    expect(Math.max(periodBox.width, statusBox.width, fromBox.width, toBox.width) - Math.min(periodBox.width, statusBox.width, fromBox.width, toBox.width)).toBeLessThanOrEqual(1)
    const filterBoxes = [periodBox, statusBox, fromBox, toBox]
    for (let index = 0; index < filterBoxes.length - 1; index += 1) {
      expect(filterBoxes[index].x + filterBoxes[index].width).toBeLessThanOrEqual(filterBoxes[index + 1].x)
    }
  } else {
    expect(Math.abs(periodBox.y - statusBox.y)).toBeLessThanOrEqual(1)
    expect(Math.abs(fromBox.y - toBox.y)).toBeLessThanOrEqual(1)
    expect(fromBox.y).toBeGreaterThanOrEqual(periodBox.y + periodBox.height)
    expect(periodBox.x + periodBox.width).toBeLessThanOrEqual(statusBox.x)
    expect(fromBox.x + fromBox.width).toBeLessThanOrEqual(toBox.x)
  }

  await page.getByLabel('Sessions from date').fill('2026-09-02')
  await page.getByLabel('Sessions to date').fill('2026-09-02')
  await expect(sessionFilters.getByText('Start date', { exact: true })).toHaveCount(0)
  await expect(sessionFilters.getByText('End date', { exact: true })).toHaveCount(0)
  const rows = page.getByLabel('Session list').locator('.session-list-row')
  await expect(rows).toHaveCount(7)
  for (const row of await rows.all()) await expect(row).toContainText('02/09/2026')
  const status = page.getByLabel('Filter sessions by status')
  await status.selectOption({ label: 'Not completed' })
  await expect(status).toHaveValue('not_completed')
  await expect(rows.first()).toBeVisible()
  for (const row of await rows.all()) await expect(row).toContainText('02/09/2026')
})

test('Sessions removes row status and keeps one compact View column', async ({ page }) => {
  await clickNav(page, 'Sessions')
  const action = page.getByLabel('Session list').locator('.session-action-cell').first()
  const view = action.getByRole('button', { name: /View session/ })
  await expect(action.locator('.status-badge')).toHaveCount(0)
  await expect(view).toBeVisible()
  await expect(page.getByLabel('Session list').getByText('Status / View', { exact: true })).toHaveCount(0)
  const row = action.locator('..')
  const columns = await row.evaluate(element => getComputedStyle(element).gridTemplateColumns.split(' ').length)
  const [client, date, arrow] = await Promise.all([row.locator('.session-client-cell'), row.locator('.session-date-cell'), action].map(cell => cell.boundingBox()))
  if (page.viewportSize().width <= 550) {
    expect(columns).toBe(2)
    expect(client.y + client.height).toBeLessThanOrEqual(date.y)
    expect(client.x).toBeCloseTo(date.x)
    expect(client.width).toBeCloseTo(date.width)
  } else {
    expect(columns).toBe(3)
    expect(date.x + date.width).toBeLessThanOrEqual(client.x)
  }
  expect(client.x + client.width).toBeLessThanOrEqual(arrow.x)
})

test('Session Details follows the approved internal section order', async ({ page }) => {
  await clickNav(page, 'Sessions')
  await openSession(page, { date: '02/09/2026', status: 'planned' })

  await expect(page.getByRole('heading', { name: 'Session Details' })).toHaveCount(0)
  await expect(page.locator('.page-head .eyebrow')).toHaveCount(0)
  await expect(page.getByLabel('Session status summary')).toBeVisible()
  await expect(page.locator('.session-status-card')).toHaveCount(0)
  await expect(page.locator('.session-identity-card')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'View Client' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'View Trainer' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Exercise Plan' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Personal Notes' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Client-Facing Summary' })).toBeVisible()
  await expect(page.locator('.panel h2')).toHaveText(['Session Overview', 'Exercise Plan', 'Personal Notes', 'Client-Facing Summary', 'Acknowledgement'])
  const exportSummary = page.getByRole('button', { name: 'Export Summary' })
  await expect(exportSummary).toBeVisible()
  await exportSummary.click()
  const exportDialog = page.getByRole('dialog', { name: 'Export Summary' })
  await expect(exportDialog.getByRole('button', { name: 'Share PDF' })).toBeVisible()
  await expect(exportDialog.getByRole('group', { name: 'Selected Videos' })).toHaveCount(0)
  await expect(exportDialog.getByRole('group', { name: 'Selected Videos' }).getByRole('checkbox')).toHaveCount(0)
  await expect(exportDialog.getByRole('checkbox')).toHaveCount(0)
  const preview = exportDialog.getByRole('button', { name: 'Preview client summary' })
  await expect(preview).toHaveAttribute('aria-expanded', 'false')
  await preview.click()
  await expect(preview).toHaveAttribute('aria-expanded', 'true')
  await expect(exportDialog.locator('.review-preview')).not.toBeEmpty()
  await expect(exportDialog.getByRole('button', { name: 'Download PDF' })).toBeEnabled()
  await expect(exportDialog.locator('.helper, .notice')).toHaveCount(0)
  await exportDialog.getByRole('button', { name: 'Close dialog' }).click()
  await expect(page.getByRole('heading', { name: 'Session Overview' })).toBeVisible()
  await expect(page.locator('.session-overview-item')).toHaveCount(4)
  await expectStandardSectionHeadings(page)

  const factLabels = await page.locator('.session-fact-label').allTextContents()
  expect(factLabels).toEqual(['Client', 'Trainer', 'Date & time', 'Package details'])

  const clientName = await page.getByText('Amanda Lim', { exact: true }).first().boundingBox()
  for (const label of ['Client', 'Trainer']) {
    const row = page.getByRole('button', { name: 'View ' + label, exact: true })
    await expect(row.locator('.session-fact-label')).toHaveText(label)
    await expect(row.locator('strong')).toBeVisible()
    await expect(row.locator('.record-link')).toBeVisible()
    await row.scrollIntoViewIfNeeded()
    expect(await row.evaluate(button => {
      const rect = button.getBoundingClientRect()
      return [rect.left + 4, rect.right - 4].every(x => [rect.top + 4, rect.bottom - 4].every(y =>
        document.elementFromPoint(x, y)?.closest('button') === button))
    })).toBe(true)
  }
  const viewClient = await page.getByRole('button', { name: 'View Client' }).locator('.record-link').boundingBox()
  expect(Math.abs((clientName.y + clientName.height / 2) - (viewClient.y + viewClient.height / 2))).toBeLessThanOrEqual(4)

  const title = await page.getByRole('heading', { name: 'Session Overview' }).boundingBox()
  const statuses = await page.getByLabel('Session status summary').boundingBox()
  if (page.viewportSize().width <= 780) {
    expect(statuses.y).toBeGreaterThanOrEqual(title.y + title.height)
  } else {
    expect(statuses.x).toBeGreaterThan(title.x)
  }
})
