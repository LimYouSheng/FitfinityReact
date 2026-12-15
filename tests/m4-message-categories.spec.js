import { expandFilters } from './expand-filters.js'
import { test, expect, drawClientSignature, saveClientAndReviewCompletion, selectDemoIdentity, mockPhysicalOrientation } from './fixtures.js'
import { seed } from '../src/data/seed.js'

const database = 'fitfinity-m2-demo-db-v4'
async function start(page, route = 'messages', firstRenewalTitle = 'Renewal 0') {
  const data = structuredClone(seed)
  const common = { createdAt: '2026-09-02T10:00:00Z', read: false, recipientRole: 'owner' }
  data.messages = [
    ...Array.from({ length: 12 }, (_, index) => ({ ...common, id: `renewal-${index}`, kind: 'renewal', clientId: 'c3', title: index === 0 ? firstRenewalTitle : `Renewal ${index}`, body: 'Package follow-up.' })),
    { ...common, id: 'session-example', kind: 'session', title: 'Morning session', body: 'Routine session update.' },
    { ...common, id: 'private-renewal', recipientRole: undefined, recipientTrainerId: 't2', kind: 'renewal', title: 'Another trainer renewal' },
    { ...common, id: 'trainer-renewal', recipientRole: undefined, recipientTrainerId: 't1', kind: 'renewal', title: 'Assigned trainer renewal' },
  ]
  await page.addInitScript(({ key, data }) => { if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(data)) }, { key: database, data })
  await page.goto(`/#/${route}`)
}

async function selectCategory(page, label) {
  await expandFilters(page, 'Message filters')
  const filter = page.getByLabel('Message category', { exact: true })
  await filter.click()
  await page.getByRole('listbox', { name: 'Message category' }).getByRole('option', { name: label, exact: true }).click()
  await expect(filter.locator('option:checked')).toHaveText(label)
  await expect(page.getByRole('listbox', { name: 'Message category' })).toHaveCount(0)
}

test('M4 shared profile navigation filters Messages by category with dates, search and pagination reset', async ({ page }) => {
  await start(page)
  const title = page.getByRole('heading', { name: 'Messages', exact: true })
  const badge = title.locator('..').locator('.list-count')
  await expect(badge).toHaveText('13 new')
  const [a, b] = await Promise.all([title.boundingBox(), badge.boundingBox()])
  expect(a.x + a.width).toBeLessThanOrEqual(b.x)
  expect(Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y)).toBeGreaterThan(0)
  const categories = page.getByRole('group', { name: 'Message categories' })
  await selectCategory(page, 'Renewals')
  await expect(categories.getByLabel('Message category').locator('option')).toHaveCount(7)
  await expect(page.getByLabel('Message list').locator('article')).toHaveCount(10)
  await page.getByRole('button', { name: 'Next', exact: true }).click()
  await expect(page.getByLabel('Message list').locator('article')).toHaveCount(2)
  await selectCategory(page, 'Sessions')
  await expect(page.getByRole('button', { name: 'Open Morning session' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Previous', exact: true })).toHaveCount(0)
  await page.getByLabel('Search messages').fill('Package')
  await expect(page.getByText('No messages match these filters.')).toBeVisible()
  await selectCategory(page, 'Renewals')
  await page.getByLabel('Messages from date').fill('2026-09-03')
  await expect(page.getByText('No messages match these filters.')).toBeVisible()
  await page.getByLabel('Messages from date').fill('2026-09-02')
  await page.getByLabel('Messages to date').fill('2026-09-02')
  await expect(page.getByLabel('Message list').locator('article')).toHaveCount(10)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
  const records = await page.evaluate(key => JSON.parse(localStorage.getItem(key)).messages, database)
  expect(records.every(message => Object.keys(message.readBy).length === 0)).toBe(true)
})

test('M4 dashboard renewal preview opens shared details and keeps read state in the linked category after reload', async ({ page }) => {
  const title = 'Renewal 0 · Nadia Koh · Annual personal training package renewal with remaining sessions, scheduling preferences, continued strength coaching goals and an updated progress review before the next training cycle'
  await start(page, 'dashboard', title)
  const preview = page.getByLabel('Renewal messages')
  await expect(preview.locator('article')).toHaveCount(3)
  for (const row of await preview.locator('article').all()) {
    await expect(row.getByRole('button')).toHaveCount(1)
    await expect(row.getByRole('button', { name: /^Remove / })).toHaveCount(0)
  }
  await expect(preview.locator('.message-approval-status, .message-title-head')).toHaveCount(0)
  await expect(preview.locator('.reminder-date time')).toHaveCount(3)
  await expect(preview.locator('time').first()).toHaveAttribute('datetime', '2026-09-02T10:00:00Z')
  const originalViewport = page.viewportSize()
  for (const width of [320, originalViewport.width]) {
    await page.setViewportSize({ width, height: originalViewport.height })
    const rows = await preview.locator('article').evaluateAll(elements => elements.map(element => {
      const row = element.getBoundingClientRect()
      const title = element.querySelector('.message-title-button').getBoundingClientRect()
      const strong = element.querySelector('strong'), style = getComputedStyle(strong)
      return {
        height: row.height,
        centerDifference: Math.abs(title.y + title.height / 2 - row.y - row.height / 2),
        withinRow: title.left >= row.left && title.right <= row.right,
        titleHeight: strong.getBoundingClientRect().height,
        lineHeight: parseFloat(style.lineHeight),
        whiteSpace: style.whiteSpace,
        ellipsis: style.textOverflow,
      }
    }))
    for (const row of rows) {
      expect(row.height).toBeGreaterThanOrEqual(44)
      expect(row.centerDifference).toBeLessThanOrEqual(1)
      expect(row.withinRow).toBe(true)
      expect(row.titleHeight).toBeLessThanOrEqual(row.lineHeight + 1)
      expect(row.whiteSpace).toBe('nowrap')
      expect(row.ellipsis).toBe('ellipsis')
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
  }
  const total = page.getByRole('status', { name: 'Total renewal follow-ups' }).locator('.renewal-count')
  await expect(total).toHaveText('12')
  const badges = await page.locator('.dashboard-sections .list-count').evaluateAll(nodes => nodes.map(node => {
    const { x, width, height } = node.getBoundingClientRect()
    return { x, width, height, size: getComputedStyle(node.querySelector('strong')).fontSize }
  }))
  expect(badges).toHaveLength(2)
  expect(badges[0]).toEqual(badges[1])
  expect(badges[0].size).toBe(originalViewport.width <= 600 ? '15px' : '16px')
  await expect(preview.getByText('Morning session')).toHaveCount(0)
  const openRenewal = preview.getByRole('button', { name: `Open ${title}`, exact: true })
  await expect(openRenewal).toHaveAttribute('title', title)
  await expect(openRenewal).toHaveText(title)
  await openRenewal.click()
  const dialog = page.getByRole('dialog', { name: title, exact: true })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('heading', { name: title, exact: true })).toBeVisible()
  await expect(dialog.getByText('Package follow-up.', { exact: true })).toBeVisible()
  await expect(dialog.getByRole('button', { name: `Delete ${title} from renewals`, exact: true })).toBeVisible()
  await expect(dialog.locator('.message-detail-meta')).toContainText('2026')
  await dialog.getByRole('button', { name: 'Client · Nadia Koh', exact: true }).click()
  await expect(page).toHaveURL(/#\/clients\/c3$/)
  await page.goBack()
  await expect(page.getByRole('heading', { name: 'Calendar', exact: true })).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(total).toHaveText('12')
  await page.getByRole('button', { name: 'View All Renewals' }).click()
  await expect(page).toHaveURL(/#\/messages\/renewals$/)
  await page.reload()
  await expect(page.getByLabel('Message category').locator('option:checked')).toHaveText('Renewals')
  await page.getByLabel('Search messages').fill('Renewal 0')
  await expect(page.getByRole('button', { name: `Open ${title}`, exact: true }).locator('xpath=ancestor::article[contains(concat(" ", normalize-space(@class), " "), " read ")]')).toBeVisible()
  expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)).messages.find(message => message.id === 'renewal-0').title, database)).toBe(title)
})

test('M4 trainer dashboard renewals respect recipients and show a real empty state', async ({ page }) => {
  await start(page, 'dashboard')
  await selectDemoIdentity(page, 'u-marcus')
  const preview = page.getByLabel('Renewal messages')
  await expect(preview.locator('article')).toHaveCount(1)
  await expect(page.locator('.renewal-count')).toHaveText('1')
  await expect(preview.getByRole('button', { name: 'Open Assigned trainer renewal' })).toBeVisible()
  await expect(page.getByText('Another trainer renewal')).toHaveCount(0)
  await page.evaluate(key => { const data = JSON.parse(localStorage.getItem(key)); data.messages = []; localStorage.setItem(key, JSON.stringify(data)) }, database)
  await page.reload()
  await expect(preview.getByText('No renewal messages.')).toBeVisible()
  await expect(page.locator('.renewal-count')).toHaveText('0')
  await expect(page.getByRole('heading', { name: 'Calendar', exact: true })).toBeVisible()
})

test('M4 Message category uses the shared dropdown across responsive widths', async ({ page }) => {
  await mockPhysicalOrientation(page)
  await start(page)
  await selectCategory(page, 'Renewals')
  const filter = page.getByLabel('Message category')
  for (const width of [699, 700, 390]) {
    await page.setViewportSize({ width, height: 1024 })
    await expect(filter).toBeVisible()
    await expect(filter.locator('option:checked')).toHaveText('Renewals')
    await filter.focus()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('listbox', { name: 'Message category' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('listbox', { name: 'Message category' })).toHaveCount(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
  }
})


test('M4 completing the tenth session creates one renewal reminder with independent recipient read state and trainer scope', async ({ page }) => {
  const data = structuredClone(seed)
  data.clients.find(client => client.id === 'c1').package.used = 9
  data.sessions.find(session => session.id === 's1').date = '2026-09-01'
  await page.clock.setFixedTime(new Date('2026-09-08T04:00:00Z'))
  await page.addInitScript(({ key, data }) => {
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(data))
  }, { key: database, data })
  const title = 'Renewal follow-up: Amanda Lim'
  const preview = page.getByLabel('Renewal messages')
  const reminders = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)).messages.filter(message => message.kind === 'renewal' && message.clientId === 'c1'), database)
  await page.goto('/#/dashboard')
  await expect(preview.getByRole('button', { name: `Open ${title}`, exact: true })).toHaveCount(0)
  await page.goto('/#/sessions/s1')
  await page.getByRole('button', { name: 'Client Sign', exact: true }).click()
  await drawClientSignature(page)
  await saveClientAndReviewCompletion(page)
  await page.getByRole('dialog', { name: 'Complete this session?' }).getByRole('button', { name: 'Complete Session', exact: true }).click()
  await expect(page.getByLabel('Session status summary')).toContainText('Completed')
  await selectDemoIdentity(page, 'u-owner')
  await page.goto('/#/dashboard')
  await expect(preview.getByRole('button', { name: `Open ${title}`, exact: true })).toHaveCount(1)
  expect(await reminders()).toHaveLength(1)
  await preview.getByRole('button', { name: `Open ${title}`, exact: true }).click()
  const dialog = page.getByRole('dialog', { name: title, exact: true })
  await expect(dialog).toContainText('10/12 sessions used · 2 sessions remaining.')
  await dialog.getByRole('button', { name: 'Close message', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  // Closing the cached preview does not await its independent receipt.
  await expect.poll(async () => (await reminders())[0]?.readBy).toEqual({
    'u-owner': { readAt: expect.any(String) },
  })
  const [readReminder] = await reminders()
  expect(readReminder).toMatchObject({ readBy: { 'u-owner': { readAt: expect.any(String) } }, renewal: { type: 'last_sessions', used: 10, total: 12, remaining: 2 } })
  expect(readReminder.readBy['u-owner'].readAt).toBeTruthy()
  await page.reload()
  await expect(preview.getByRole('button', { name: `Open ${title}`, exact: true }).locator('xpath=ancestor::article[contains(concat(" ", normalize-space(@class), " "), " read ")]')).toBeVisible()
  expect(await reminders()).toEqual([readReminder])
  await selectDemoIdentity(page, 'u-marcus')
  await expect(preview.locator('article')).toHaveCount(1)
  await expect(preview.getByRole('button', { name: `Open ${title}`, exact: true }).locator('xpath=ancestor::article[contains(concat(" ", normalize-space(@class), " "), " unread ")]')).toBeVisible()
  await expect(preview.getByRole('button', { name: 'Open Renewal follow-up: Nadia Koh', exact: true })).toHaveCount(0)
  await page.reload()
  await expect(preview.getByRole('button', { name: `Open ${title}`, exact: true }).locator('xpath=ancestor::article[contains(concat(" ", normalize-space(@class), " "), " unread ")]')).toBeVisible()
  await preview.getByRole('button', { name: `Open ${title}`, exact: true }).click()
  await expect(dialog.getByRole('button', { name: 'Mark as Unread', exact: true })).toBeVisible()
  await expect.poll(async () => (await reminders())[0].readBy).toEqual({
    'u-owner': readReminder.readBy['u-owner'], 'u-marcus': { readAt: expect.any(String) },
  })
  await dialog.getByRole('button', { name: 'Mark as Unread', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(preview.getByRole('button', { name: `Open ${title}`, exact: true }).locator('xpath=ancestor::article[contains(concat(" ", normalize-space(@class), " "), " unread ")]')).toBeVisible()
  expect(await reminders()).toEqual([readReminder])
  await selectDemoIdentity(page, 'u-aisha')
  await expect(preview.getByRole('button', { name: `Open ${title}`, exact: true })).toHaveCount(0)
  await selectDemoIdentity(page, 'u-owner')
  await expect(preview.getByRole('button', { name: `Open ${title}`, exact: true }).locator('xpath=ancestor::article[contains(concat(" ", normalize-space(@class), " "), " read ")]')).toBeVisible()
  expect(await reminders()).toEqual([readReminder])
  const saved = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), database)
  expect(saved.clients.find(client => client.id === 'c1').package.used).toBe(10)
  expect(saved.packageCreditTransactions.filter(transaction => transaction.sessionId === 's1')).toHaveLength(1)
})


test('message category rows share aligned columns and keep Delete inside the popup', async ({ page }) => {
  const data = structuredClone(seed)
  const categories = [['renewals', 'Renewals'], ['approvals', 'Approvals'], ['sessions', 'Sessions'], ['people', 'Clients & Trainers'], ['remuneration', 'Remuneration'], ['updates', 'Updates']]
  data.messages = categories.map(([category], index) => ({ id: `aligned-${index}`, category,
    kind: category === 'renewals' ? 'renewal' : 'update', clientId: 'c3',
    createdAt: '2026-09-02T10:00:00Z', read: false, recipientRole: 'owner',
    title: `${category} message with a deliberately long title to verify responsive wrapping`, body: 'Details stay available in the popup.' }))
  await page.addInitScript(({ key, data }) => localStorage.setItem(key, JSON.stringify(data)), { key: database, data })
  await page.goto('/#/messages')
  for (const label of ['All', ...categories.map(([, label]) => label)]) {
    await selectCategory(page, label)
    const list = page.getByLabel('Message list', { exact: true })
    await expect(list.locator('article')).toHaveCount(label === 'All' ? 6 : 1)
    const geometry = await list.evaluate(element => {
      const heading = element.querySelector('.message-title-head')
      const headerVisible = getComputedStyle(heading).display !== 'none'
      const headers = [...heading.children].map(node => node.getBoundingClientRect())
      return [...element.querySelectorAll('article')].map(row => {
        const cells = [...row.children].map(node => node.getBoundingClientRect())
        const box = row.getBoundingClientRect(), style = getComputedStyle(row)
        const text = row.querySelector('.message-title-button strong')
        const action = row.querySelector('.renewal-remove-action button')
        return { headerVisible, fits: row.scrollWidth <= row.clientWidth, textFits: text.scrollWidth <= text.clientWidth, centers: cells.map(cell => cell.y + cell.height / 2),
          aligned: cells.map((cell, i) => Math.abs(cell.x - headers[i].x)),
          dateCenterDelta: Math.abs(cells[2].x + cells[2].width / 2 - headers[2].x - headers[2].width / 2),
          statusBottomDelta: Math.abs(cells[3].bottom - box.bottom + parseFloat(style.paddingBottom) + parseFloat(style.borderBottomWidth)),
          textHeight: text.getBoundingClientRect().height, lineHeight: parseFloat(getComputedStyle(text).lineHeight),
          deleteCenter: action ? action.getBoundingClientRect().y + action.getBoundingClientRect().height / 2 : null }
      })
    })
    for (const row of geometry) {
      if (row.headerVisible) {
        for (const delta of row.aligned) expect(delta).toBeLessThanOrEqual(1)
        expect(row.dateCenterDelta).toBeLessThanOrEqual(1)
        for (const center of row.centers.slice(0, 3)) expect(Math.abs(center - row.centers[0])).toBeLessThanOrEqual(1)
        expect(row.statusBottomDelta).toBeLessThanOrEqual(1)
      }
      expect(row.fits).toBe(true)
      expect(row.textFits).toBe(true)
      expect(row.deleteCenter).toBeNull()
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
  }
})
