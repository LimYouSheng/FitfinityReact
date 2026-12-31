import { expect } from '@playwright/test'

const longName = 'Alexandra Elizabeth Tan Wei Ling'

export async function checkPhoneSessionStatus(page) {
  const panel = page.locator('.session-overview-panel')
  const pills = panel.locator('.status-badge')
  const planned = await pills.evaluateAll(items => items.map(item => item.getBoundingClientRect().top))
  expect(planned[0]).toBe(planned[1])
  expect(planned[2]).toBeGreaterThan(planned[1])
  const pending = await pills.last().innerText()
  await page.evaluate(() => { location.hash = '/sessions/s2' })
  await expect(pills).toHaveText(['Not planned', 'Not acknowledged', pending])
  for (const width of [320, 384, 390, 430]) {
    await page.setViewportSize({ width, height: 844 })
    const [first, second, third] = await pills.evaluateAll(items => items.map(item => item.getBoundingClientRect().toJSON()))
    expect(second.x).toBe(first.x)
    expect(third.x).toBe(first.x)
    expect(first.height).toBe(second.height)
    expect(second.height).toBe(third.height)
    expect(second.top - first.bottom).toBe(6)
    expect(third.top - second.bottom).toBe(second.top - first.bottom)
    const actions = panel.locator('.session-share-postpone button')
    await expect(actions).toHaveCount(2)
    for (const button of await actions.all()) {
      const box = await button.boundingBox()
      expect(box.y).toBe(first.top)
      expect(box.x).toBeGreaterThan(Math.max(first.right, second.right))
      expect(box.x + box.width).toBeLessThanOrEqual(width)
    }
  }
}

async function reviewBooking({ id, page, data, session, open, tab, click, time }) {
  await time('13:00')
  const client = data.clients.find(row => row.id === session.clientId)
  const trainer = data.trainers.find(row => row.id === session.trainerId)
  Object.assign(client, { name: longName, intakePending: id !== 299 })
  Object.assign(trainer, { awaitingFirstSignIn: id !== 297, awaitingAvailability: false })
  if (id === 307) {
    await open('trainers/' + trainer.id)
    await tab('Assigned Clients')
    const list = page.getByLabel('Assigned client list')
    await expect(list.getByText('Type', { exact: true })).toBeVisible()
    await expect(list.getByText('Package', { exact: true })).toHaveCount(0)
    await expect(page.getByLabel('Pending trainer requirements')).toHaveText('First Sign-in')
    const row = list.locator('.compact-list-row').filter({ hasText: longName })
    await expect(row).toHaveCount(1)
    await expect(row.getByRole('button', { name: 'View ' + longName, exact: true })).toBeVisible()
    await expect(row).not.toHaveClass(/inactive-row/)
    await expect(row.locator('.inline-inactive')).toHaveCount(0)
    await expect(list.getByText('Pending', { exact: true })).toHaveCount(0)
    return
  }
  if (id === 303 || id === 305) {
    const clients = [client, ...data.clients.filter(row => row.id !== client.id).slice(0, 2)]
    data.sessions = clients.map((person, i) => ({
      ...session, id: 's' + (i + 1), clientId: person.id, packageId: person.package?.id,
      from: (14 + i) + ':00', to: (15 + i) + ':00', status: ['planned', 'not_planned', 'completed'][i],
      exercisePlan: i === 1 ? [] : session.exercisePlan,
    }))
    await open(id === 303 ? 'sessions' : 'dashboard')
    if (id === 305) await click('Show sessions for 2026-09-02')
    const rows = page.locator(id === 303 ? '.session-list-row' : '.calendar-event')
    // Upcoming sessions exclude the completed booking. The calendar shows all three.
    await expect(rows).toHaveCount(id === 303 ? 2 : 3)
    await expect(rows.first()).toContainText(longName)
    await expect(rows.getByText(/pending/i)).toHaveCount(0)
    if (id === 305) {
      await expect(rows.locator('.calendar-event-status')).toHaveText(['Planned', 'Not planned', 'Completed'])
      for (const row of await rows.all()) {
        const badge = await row.locator('.calendar-event-status').boundingBox()
        const arrow = await row.locator('.control-icon').boundingBox()
        expect(Math.abs(badge.y + badge.height / 2 - arrow.y - arrow.height / 2)).toBeLessThanOrEqual(1)
      }
    } else if (page.viewportSize().width === 390) {
      const name = await rows.first().locator('.session-client-cell').boundingBox()
      const date = await rows.first().locator('.session-date-cell').boundingBox()
      expect(name.y + name.height).toBeLessThanOrEqual(date.y)
      expect(name.width).toBe(date.width)
    }
    return
  }
  Object.assign(data.sessions.find(item => item.id === 's2'), { status: 'not_planned', exercisePlan: [] })
  await open('sessions/s1')
  const panel = page.locator('.session-overview-panel')
  const badge = panel.locator('.status-badge').filter({ hasText: /pending/i })
  const expected = { 297: 'Client pending', 299: 'Trainer pending', 301: 'Client & trainer pending' }[id]
  await expect(badge).toHaveText([expected])
  await expect(panel.locator('.session-overview-grid')).toContainText(longName)
  for (const item of await panel.locator('.status-badge').all()) await expect(item).toHaveCSS('font-size', '12px')
  const checkPosition = async wide => {
    const container = wide ? '.section-head' : '.session-onboarding-status'
    await expect(panel.locator(container).getByText(expected, { exact: true })).toBeVisible()
  }
  const size = page.viewportSize()
  await checkPosition(size.width >= 1024)
  if (size.width === 1024) {
    await page.setViewportSize({ width: 820, height: 1180 })
    await checkPosition(false)
    await page.setViewportSize(size)
    await checkPosition(true)
  }
}

async function reviewUndo({ id, data, session, page, open, tab, click }) {
  const client = data.clients.find(row => row.id === session.clientId)
  data.messages = []
  data.sessions = [7, 14, 21].map((day, index) => ({
    ...session, id: 'batch-' + day, date: '2026-09-' + String(day).padStart(2, '0'),
    sessionNumber: index + 1, status: 'planned', acknowledgement: null, exercisePlan: [],
  }))
  await open('clients/' + client.id)
  await tab('Package')
  await click('Deactivate Package')
  const modal = page.getByRole('dialog', { name: 'Deactivate Package?' })
  await modal.getByRole('checkbox', { name: /Delete upcoming sessions too/ }).check()
  if (id === 309) return
  await modal.getByRole('button', { name: 'Deactivate Package' }).click()
  await expect(modal).toHaveCount(0)
  await page.evaluate(() => { location.hash = '/messages' })
  await click('Open Package deactivated · ' + client.name)
  const message = page.locator('.message-detail-modal')
  await expect(message).toContainText(`You deactivated ${client.name}’s package and deleted 3 upcoming sessions.`)
  await expect(message.getByRole('button', { name: 'Mark as Unread', exact: true })).toBeVisible()
  await expect(page.locator('.notification-info')).toHaveCount(0)
  const undo = message.getByRole('button', { name: /^Undo / })
  await expect(undo).toHaveCount(1)
  if (id === 311) return
  await undo.click()
  const confirmation = page.getByRole('dialog', { name: 'Undo session change?' })
  await expect(confirmation).toContainText('all 3 affected sessions')
  await expect(confirmation).toContainText('package will also be reactivated')
}

export async function sessionReview(ui) {
  const { id, page, fixture } = ui
  if (id <= 307) return reviewBooking(ui)
  if (id <= 313) return reviewUndo(ui)
  if (id === 327) {
    await fixture('video', 'checking-details')
    const dialog = page.getByRole('dialog')
    await expect(dialog.locator('.exercise-video-placeholder .resource-spinner')).toBeVisible()
    await expect(dialog.locator('.until .resource-loading-bar')).toBeVisible()
    await expect(dialog.getByRole('button', { name: 'Remove saved video' })).toBeDisabled()
    await expect(dialog.locator('.exercise-video-choices')).toHaveCount(0)
    return
  }
  if (id === 315 || id === 317) {
    await fixture('video', id === 315 ? 'loading' : 'playback-error')
    if (id === 315) {
      await expect(page.locator('.exercise-video-placeholder .resource-spinner')).toBeVisible()
      await expect(page.locator('.resource-loading')).toHaveCount(0)
      return
    }
    await expect(page.locator('video')).toHaveAttribute('src', /^blob:/)
    await page.locator('video').evaluate(video => video.dispatchEvent(new Event('error')))
    const alert = page.getByRole('alert')
    await expect(alert).toContainText('This device could not play the saved WebM video')
    await alert.hover()
    return
  }
  await page.goto('/tests/visual/oracle/portal.html?state=' + id)
  await expect(page.getByRole('heading')).toHaveText(id === 319 ? 'Maintenance in progress' : 'Temporarily unavailable')
  const notice = id === 319 ? 'We’re updating OneFitfinity.' : 'OneFitfinity may be undergoing maintenance.'
  await expect(page.getByRole('status')).toContainText(notice + ' We’ll reconnect automatically.')
  await expect(page.locator('.resource-loading, .loading-mark-layers')).toHaveCount(0)
}
