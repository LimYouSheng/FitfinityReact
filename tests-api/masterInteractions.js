import { checkQuietReturn, expect, read } from './fixtures.js'

const button = (root, name) => root.getByRole('button', { name, exact: true })

// The second press lands at the same screen position, even if the first
// disables or moves the control. Never dispatch an event to a detached node.
export async function twice(page, target) {
  await expect(target).toBeEnabled()
  await target.scrollIntoViewIfNeeded()
  if (await page.evaluate(() => navigator.maxTouchPoints > 0)) {
    await target.tap({ trial: true })
    const { x, y, width, height } = await target.boundingBox()
    const tap = () => page.touchscreen.tap(x + width / 2, y + height / 2)
    await tap()
    await tap()
  } else await target.dblclick()
}

export async function stayAndCancel(page, before) {
  await page.goBack()
  const prompt = page.getByRole('dialog', { name: 'Leave without saving?' })
  await button(prompt, 'Stay').click()
  await expect(prompt).toHaveCount(0)
  await expect(page.getByLabel('Owner name', { exact: true })).toHaveValue('Journey Owner')
  await button(page, 'Save').click()
  await button(page.getByRole('dialog'), 'Cancel').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByLabel('Owner phone number', { exact: true })).toHaveValue('91234567')
  expect(await read(page, '/api/owner-profile')).toEqual(before)
}

export async function editBooking(page, path, change) {
  await page.goto('/#/sessions/' + path.split('/').at(-1))
  const panel = page.locator('.session-overview-panel')
  await button(panel, 'Edit').click()
  for (const [label, value] of [['date', change.date], ['start time', change.startsAt], ['end time', change.endsAt]]) {
    await panel.getByLabel('Session ' + label, { exact: true }).fill(value)
  }
  await button(panel, 'Save').click()
  const response = page.waitForResponse(r => r.request().method() === 'POST' && r.url().endsWith(path + '/booking'))
  await twice(page, button(page.getByRole('dialog'), 'Confirm'))
  await expect(panel).toContainText(change.startsAt + '–' + change.endsAt)
  const saved = await response
  expect(saved.status()).toBe(200)
  const { messageId } = await saved.json()
  const receipt = async () => (await read(page, '/api/messages')).find(item => item.id === messageId)
  const message = await receipt()
  // The booking actor gets one read copy. Opening it cannot replace the original receipt.
  expect(message).toMatchObject({ id: messageId, read: true, readAt: expect.any(String) })
  const checkReceipt = async () => {
    expect(await receipt()).toMatchObject({ id: messageId, read: true, readAt: message.readAt })
  }
  await button(page, 'View message').click()
  await expect(page.getByRole('dialog', { name: message.title, exact: true })).toBeVisible()
  await checkReceipt()
  await page.goBack()
  await expect(panel).toContainText(change.startsAt + '–' + change.endsAt)
  await checkReceipt()
  await page.goForward()
  await expect(page.getByRole('dialog', { name: message.title, exact: true })).toBeVisible()
  await button(page, 'Close message').click()
  await expect(panel).toContainText(change.startsAt + '–' + change.endsAt)
  await checkReceipt()
  return saved
}

export async function preserveDraft(page) {
  const name = page.getByLabel('Exercise 1 custom name', { exact: true })
  const offline = page.getByRole('status', { name: 'No connection', exact: true })
  // Check the warning while verification is outstanding, even on a fast connection.
  await checkQuietReturn(page, '/me', async () => {
    await expect(offline).toBeVisible()
    await expect(name).toHaveValue('Warm-up walk')
  }, { whileOffline: () => name.fill('Warm-up walk') })
  await expect(offline).toHaveCount(0)
  await expect(name).toHaveValue('Warm-up walk')
  await button(page, 'Save').click()
  await button(page.getByRole('dialog'), 'Close dialog').click()
  await expect(name).toHaveValue('Warm-up walk')
  await expect(page.getByLabel('Exercise 2 reps', { exact: true })).toHaveValue('8')
}

// Count browser traffic independently of the server's idempotency receipts.
export function captureWrites(page) {
  const writes = []
  page.on('request', request => {
    if (request.method() === 'POST') writes.push(new URL(request.url()).pathname)
  })
  return id => {
    for (const path of ['/api/owner-profile', '/api/staff/trainers', '/assessment-pdfs/import',
      ...['booking', 'plan', 'sign-offs', 'acknowledgement'].map(action => '/api/sessions/' + id + '/' + action)]) {
      expect(writes.filter(item => item.endsWith(path)), path).toHaveLength(1)
    }
  }
}
