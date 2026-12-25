import { confirmCreation } from './creation-feedback.js'
import { checkProtectedDialog } from './dialog-dismissal.js'
import { expandFilters } from './expand-filters.js'
import { mockPhysicalOrientation, test, expect, drawClientSignature, saveClientAndReviewCompletion, selectDemoIdentity, mockPdfSharing } from './fixtures.js'
import { seed } from '../src/data/seed.js'
import { withBusyCalendar } from '../src/test/fixtures/calendar.js'
const database='fitfinity-m2-demo-db-v4'
const stored=page=>page.evaluate(key=>JSON.parse(localStorage.getItem(key)),database)
async function changeRoute(page,path) { await page.evaluate(value=>{location.hash=`#/${value}`},path) }
const calendarDay = (page, date) => page.locator(`.calendar-day[data-date="${date}"]`)
async function expectCalendarDates(page, dates) {
  await expect(page.locator('.calendar-day')).toHaveCount(dates.length)
  expect(await page.locator('.calendar-day').evaluateAll(days => days.map(day => day.dataset.date))).toEqual(dates)
}
async function showCalendarFilters(page) {
  const toggle = page.getByRole('button', { name: 'Calendar filters' })
  await expect(toggle).toBeVisible()
  if (await toggle.getAttribute('aria-expanded') === 'false') await toggle.click()
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
}
async function expectCalendarHeaderLayout(page) {
  await Promise.all([
    expect(page.getByLabel('Calendar date')).toHaveCount(0),
    expect(page.locator('.calendar-header input[type="date"]')).toHaveCount(0),
  ])
  // One settled DOM read avoids a protocol call for every header/control rectangle.
  const { modes, title, header, previous, next, heading, buttons, range, chevron } = await page.locator('.calendar-header').evaluate(element => {
    const rect = target => {
      const bounds = target.getBoundingClientRect()
      if (!bounds.width || !bounds.height || getComputedStyle(target).visibility !== 'visible') throw new Error('Calendar header measurement requires a visible control.')
      return bounds.toJSON()
    }
    const toolbar = element.nextElementSibling
    return {
      range: rect(toolbar.querySelector('.select-field-chevron')),
      chevron: rect(toolbar.querySelector('.select-field-chevron svg')),
      modes: rect(toolbar.querySelector('[aria-label="Calendar view"]')),
      title: rect(element.querySelector('h2')), header: rect(element),
      previous: rect(toolbar.querySelector('[aria-label="Previous calendar period"]')),
      next: rect(toolbar.querySelector('[aria-label="Next calendar period"]')),
      heading: rect(toolbar.querySelector('.calendar-range')),
      buttons: [...toolbar.querySelectorAll('[aria-label="Calendar view"] button')].map(rect),
    }
  })
  const center = rect => rect.y + rect.height / 2
  expect(title.bottom).toBeLessThanOrEqual(header.bottom)
  expect(previous.y).toBeGreaterThanOrEqual(header.bottom)
  expect(previous.x).toBeGreaterThanOrEqual(header.x)
  expect(modes.right).toBeLessThanOrEqual(header.right)
  expect(Math.abs(header.right - modes.right - (previous.x - header.x))).toBeLessThanOrEqual(1)
  for (const button of buttons) expect(button.height).toBe(32)
  expect(heading.left).toBeGreaterThanOrEqual(previous.right)
  expect(heading.right).toBeLessThanOrEqual(next.left)
  expect(next.right).toBeLessThanOrEqual(modes.left)
  expect(range.left).toBeGreaterThanOrEqual(heading.left)
  expect(range.right).toBeLessThanOrEqual(heading.right)
  expect(Math.abs(range.left - previous.right - (next.left - range.right))).toBeLessThanOrEqual(1)
  for (const control of [previous, next, heading, range, chevron]) expect(Math.abs(center(control) - center(modes))).toBeLessThanOrEqual(1)
}

test('M4 calendar displays a single period when collapsed and clears it on reset', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-09-02T04:00:00Z'))
  await page.goto('/#/dashboard')
  const filters = page.getByRole('button', { name: 'Calendar filters' })
  await expect(filters).toHaveText('')
  await expect(filters.locator('svg')).toBeVisible()
  await filters.click()
  const choose = async label => {
    await page.locator('.calendar-range').click()
    await page.getByRole('option', { name: label, exact: true }).filter({ visible: true }).click()
  }
  await expect(page.getByLabel('Calendar week')).toHaveValue('2026-09-02')
  await choose('08/09/2026 – 14/09/2026')
  await filters.click()
  await expect(filters).toHaveText('8–14 Sept 2026')
  await filters.click()
  await page.getByRole('button', { name: 'Monthly', exact: true }).click()
  await expect(filters).toHaveText('Sept 2026')
  await choose('Oct 2026')
  await filters.click()
  await expect(filters).toHaveText('Oct 2026')
  await filters.click()
  await choose('Reset to today')
  await expect(page.getByLabel('Calendar week')).toHaveValue('2026-09-02')
  await filters.click()
  await expect(filters).toHaveText('')
  await expect(page.locator('.calendar-day')).toHaveCount(7)
})

test('M4 weekly and monthly calendars support periods, session navigation and retained Back state',async({page})=>{
  await page.clock.setFixedTime(new Date('2026-12-30T04:00:00Z'))
  await page.addInitScript(data => { const key = 'fitfinity-m2-demo-db-v4'; if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(data)) }, seed)
  await page.goto('/#/dashboard')
  await showCalendarFilters(page)
  await expect(page.getByRole('button', { name: 'Weekly', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByLabel('Calendar date')).toHaveCount(0)
  const initialWeek = ['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03', '2027-01-04', '2027-01-05']
  await expectCalendarDates(page, initialWeek)
  await expect(page.locator('.calendar-day-head .date-short')).toHaveText(['Wed 30 Dec', 'Thu 31 Dec', 'Fri 1 Jan', 'Sat 2 Jan', 'Sun 3 Jan', 'Mon 4 Jan', 'Tue 5 Jan'])
  await expect(calendarDay(page, '2026-12-30').locator('.today-label')).toHaveText('Today')
  await expect(page.locator('.calendar-range option:checked')).toHaveText('30/12/2026 – 05/01/2027')
  await expect(page.getByRole('button', { name: 'Next calendar period' })).toBeDisabled()
  await expect(page.getByLabel('Calendar week').locator('option:not([hidden])')).toHaveCount(5)
  await page.getByLabel('Calendar week').selectOption('2026-12-22')
  await expectCalendarDates(page, ['2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27', '2026-12-28'])
  await page.reload()
  await showCalendarFilters(page)
  await expect(page.getByLabel('Calendar week')).toHaveValue('2026-12-22')
  await showCalendarFilters(page)
  await page.getByRole('button',{name:'Monthly',exact:true}).click()
  await expect(page.getByLabel('Calendar date')).toHaveCount(0)
  await expectCalendarDates(page, Array.from({ length: 31 }, (_, index) => `2026-12-${String(index + 1).padStart(2, '0')}`))
  await expect(page.getByLabel('Calendar month').locator('option:not([value=""])')).toHaveCount(12)
  await page.getByLabel('Calendar month').selectOption('2026-01-01')
  await expect(page.getByRole('button', { name: 'Previous calendar period' })).toBeDisabled()
  await page.getByLabel('Calendar month').selectOption('2026-09-01')
  await expectCalendarDates(page, Array.from({ length: 30 }, (_, index) => `2026-09-${String(index + 1).padStart(2, '0')}`))
  await expect(page.locator('.calendar-range option:checked')).toHaveText(/Sept? 2026/)
  await expect(page.locator('.calendar-day.calendar-adjacent')).toHaveCount(0)
  await expect(page.getByLabel('Selected day sessions')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Today', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Show sessions for 2026-09-07', exact: true }).click()
  const day = page.getByRole('dialog', { name: 'Calendar sessions' })
  await expect(day).toBeVisible()
  await expect(page.locator('body')).toHaveCSS('position', 'fixed')
  await day.getByRole('button').filter({hasText:'Amanda Lim'}).first().click()
  await expect(page.getByRole('button',{name:'Client Sign',exact:true})).toBeVisible()
  await page.goBack()
  await showCalendarFilters(page)
  await expect(page.getByRole('button',{name:'Monthly',exact:true})).toHaveAttribute('aria-pressed','true')
  await expectCalendarDates(page, Array.from({ length: 30 }, (_, index) => `2026-09-${String(index + 1).padStart(2, '0')}`))
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.getByRole('button',{name:'Next calendar period'}).click()
  await expectCalendarDates(page, Array.from({ length: 31 }, (_, index) => `2026-10-${String(index + 1).padStart(2, '0')}`))
  await expect(page.locator('.calendar-range option:checked')).toHaveText('Oct 2026')
  expect(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)).toBe(false)
})
test('M4 client signing requires ink, clears, confirms once and reopens after refresh',async({page, hasTouch})=>{
  await page.clock.setFixedTime(new Date('2026-09-07T10:00:00Z'))
  await page.addInitScript(data => { const key = 'fitfinity-m2-demo-db-v4'; if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(data)) }, seed)
  await page.goto('/#/sessions/s1')
  await page.getByRole('button',{name:'Client Sign',exact:true}).click()
  await expect(page.getByRole('button',{name:'Save Signature'})).toBeDisabled()
  await drawClientSignature(page)
  await page.getByRole('button',{name:'Clear Signature'}).click()
  await expect(page.getByRole('button',{name:'Save Signature'})).toBeDisabled()
  await drawClientSignature(page)
  await checkProtectedDialog(page, hasTouch, page.getByRole('dialog', { name: 'Client signature' }))
  await saveClientAndReviewCompletion(page)
  const review=page.getByRole('dialog',{name:'Trainer signature'})
  await checkProtectedDialog(page, hasTouch, review)
  await expect(review.getByRole('img')).toBeVisible()
  await review.getByRole('button',{name:'Complete Session'}).click()
  await expect(page.getByLabel('Session status summary')).toHaveText('Completed')
  await expect(page.getByRole('button', { name: 'View Trainer Signature' })).toBeVisible()
  await expect(page.getByRole('button',{name:'View Client Signature'})).toBeVisible()
  const saved = (await stored(page)).sessions.find(item => item.id === 's1')
  await page.reload()
  await page.getByRole('button',{name:'View Client Signature'}).click()
  const preview = page.getByRole('dialog',{name:'View Signature'})
  await expect(preview.getByRole('img')).toBeVisible()
  await expect(preview).toContainText(saved.acknowledgement.signerName)
  await expect(preview.locator('time')).toHaveAttribute('datetime', saved.signoffHistory[0].recordedAt)
  await expect(preview.getByRole('textbox')).toHaveCount(0)
  await expect(preview.getByRole('button', { name: 'Clear Signature' })).toHaveCount(0)
  await expect(preview.getByRole('button', { name: 'Save Signature' })).toHaveCount(0)
  await preview.getByRole('button', { name: 'Close dialog', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Update Completion' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Client Sign', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Complete Session', exact: true })).toHaveCount(0)
  await expect(page.locator('.signoff-row time').first()).toHaveAttribute('datetime', saved.signoffHistory[0].recordedAt)
  expect((await stored(page)).sessions.find(item => item.id === 's1')).toEqual(saved)
  expect((await stored(page)).packageCreditTransactions.filter(item=>item.sessionId==='s1')).toHaveLength(1)
})
test('M4 content preview, save, filtering, edit and archive persist',async({page})=>{
  await page.goto('/#/content/new')
  await page.getByLabel('Content title').fill('Studio introduction')
  await page.getByLabel('Content key').fill('studio/intro')
  await page.getByLabel('Content body').fill('Welcome to our studio.')
  await page.getByRole('button',{name:'Preview',exact:true}).click()
  await expect(page.getByRole('dialog',{name:'Content preview'})).toContainText('Welcome to our studio.')
  await page.getByRole('button',{name:'Close Preview'}).click()
  await page.getByRole('button',{name:'Create Content',exact:true}).click()
  await expect(page.getByRole('dialog',{name:'Create Content?'})).toBeVisible()
  await confirmCreation(page)
  await page.locator('[data-created-row]').click()
  await expect(page).toHaveURL(/#\/content\/content-/)
  await page.reload()
  await page.getByLabel('Content status').selectOption('archived')
  await page.getByRole('button',{name:'Save Content',exact:true}).click()
  await page.getByRole('dialog',{name:'Save content?'}).getByRole('button',{name:'Confirm'}).click()
  await expect(page.getByRole('button',{name:'Back to Content'})).toBeVisible()
  await page.getByRole('button',{name:'Back to Content'}).click()
  await expandFilters(page)
  await page.getByLabel('Search content').fill('introduction')
  await page.getByLabel('Filter content status').selectOption('archived')
  await expect(page.getByRole('button',{name:'Edit Studio introduction'})).toBeVisible()
})
test('M4 signed-in trainers cannot resolve another client or session through a direct URL',async({page})=>{
  await page.goto('/#/dashboard')
  await selectDemoIdentity(page, 'u-marcus')
  await expect(page.getByRole('heading',{name:'Welcome back, Marcus Tan'})).toBeVisible()
  await changeRoute(page,'clients/c2')
  await expect(page.getByText('This client is unavailable for your account.')).toBeVisible()
  await changeRoute(page,'content')
  await expect(page.getByRole('heading',{name:'Page unavailable'})).toBeVisible()
  await expect(page.getByRole('button',{name:'Add Content'})).toHaveCount(0)
})
test('M4 Export Summary shares a real selected PDF and retains download fallback when native sharing is blocked', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-09-07T04:00:00Z'))
  await page.addInitScript(data => { const key = 'fitfinity-m2-demo-db-v4'; if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(data)) }, seed)
  await page.goto('/#/sessions/s1')
  await mockPdfSharing(page, { outcomes: ['NotAllowedError'] })
  await page.getByRole('button', { name: 'Export Summary', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Export Summary' })
  await dialog.getByRole('button', { name: 'Share PDF', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('Your browser blocked file sharing')
  await expect(dialog.getByRole('button', { name: 'Download PDF', exact: true })).toBeEnabled()
  await dialog.getByRole('button', { name: 'Share PDF', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  const shares = await page.evaluate(() => window.__pdfShares)
  expect(shares).toHaveLength(2)
  expect(shares[0]).toMatchObject({ type: 'application/pdf', active: true, keys: ['files'], header: '%PDF-1.4\n', eof: true })
  expect(shares[0].images).toBeGreaterThan(0)
  expect(shares[1].sha256).toBe(shares[0].sha256)
  const data = await stored(page)
  expect(data.sessions.find(item => item.id === 's1').whatsappOpenedAt).toBeFalsy()
})

test.describe('M4 signed-out account flows',()=>{
  test.use({demoSignedIn:false})
  test('M4 sign-in, password replacement, sign-out and old-password rejection work end to end',async({page})=>{
    await page.goto('/#/dashboard')
    await page.getByLabel('Account',{exact:true}).selectOption('u-owner')
    await page.getByLabel('Password',{exact:true}).fill('FitfinityDemo1!')
    await page.getByRole('button',{name:'Sign In',exact:true}).click()
    await expect(page.getByRole('heading',{name:'Calendar'})).toBeVisible()
    await changeRoute(page,'change-password')
    await page.getByLabel('Current password',{exact:true}).fill('FitfinityDemo1!')
    await page.getByRole('button', { name: 'Password requirements', exact: true }).click()
    await expect(page.locator('.notification-region [role="status"]')).toContainText('15–128 characters')
    await expect(page.locator('.account-form .helper')).toHaveCount(0)
    await page.getByLabel('New password',{exact:true}).fill('short')
    await page.getByLabel('Confirm new password',{exact:true}).fill('short')
    await page.getByRole('button',{name:'Save Password'}).click()
    await expect(page.locator('.notification-region [role="alert"]')).toContainText('15–128 characters')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page.getByLabel('New password',{exact:true})).toHaveValue('short')
    await page.getByLabel('New password',{exact:true}).fill('NewDemoPassword42!')
    await page.getByLabel('Confirm new password',{exact:true}).fill('NewDemoPassword42!')
    await page.getByRole('button',{name:'Save Password'}).click()
    await page.getByRole('dialog',{name:'Change password?'}).getByRole('button',{name:'Confirm'}).click()
    await expect(page.locator('.notification-success').getByRole('status')).toHaveText('Password changed. Please sign in again.')
    await expect(page.getByLabel('Current password',{exact:true})).toHaveCount(0)
    await expect(page.getByLabel('Password',{exact:true})).toHaveValue('')
    await expect(page).toHaveURL(/#\/dashboard$/)
    await expect(page.locator('.portal-shell')).toHaveCount(0)
    await page.getByLabel('Account',{exact:true}).selectOption('u-owner')
    await page.getByLabel('Password',{exact:true}).fill('FitfinityDemo1!')
    await page.getByRole('button',{name:'Sign In',exact:true}).click()
    await expect(page.getByRole('alert')).toContainText('incorrect')
    await page.getByLabel('Password',{exact:true}).fill('NewDemoPassword42!')
    await page.getByRole('button',{name:'Sign In',exact:true}).click()
    await expect(page.getByRole('heading',{name:'Calendar'})).toBeVisible()
    await expect(page).toHaveURL(/#\/dashboard$/)
  })
  test('M4 expired sessions return to sign-in after reload',async({page})=>{
    await page.addInitScript(()=>localStorage.setItem('fitfinity-demo-session-v1',JSON.stringify({userId:'u-owner',expiresAt:1})))
    await page.goto('/#/clients/c1')
    await expect(page.getByRole('heading',{name:'Sign in'})).toBeVisible()
    await expect(page.getByText('Amanda Lim',{exact:true})).toHaveCount(0)
  })
})

async function expectCalendarAlignment(rows, mobile, grouped = false) {
  const positions = await rows.evaluateAll(elements => elements.map(row => {
    const rect = selector => row.querySelector(selector).getBoundingClientRect()
    const center = bounds => bounds.y + bounds.height / 2
    const title = row.closest('.calendar-trainer-group')?.querySelector('h3')
    const badge = rect('.calendar-event-status')
    const arrow = rect('.control-icon path')
    return {
      name: rect('.calendar-event-client').left, time: rect('strong').left,
      heading: title?.getBoundingClientRect().left, left: badge.left, right: badge.right,
      arrow: arrow.left, rowCenter: center(row.getBoundingClientRect()),
      statusCenter: center(badge), arrowCenter: center(arrow),
    }
  }))
  for (const position of positions) {
    if (mobile) {
      expect(position.name).toBe(position.time)
      if (grouped) expect(position.name).toBe(position.heading)
    }
    expect(position.left).toBe(positions[0].left)
    expect(position.right).toBe(positions[0].right)
    expect(position.arrow).toBe(positions[0].arrow)
    expect(Math.abs(position.statusCenter - position.arrowCenter)).toBeLessThanOrEqual(1)
    expect(Math.abs(position.statusCenter - position.rowCenter)).toBeLessThanOrEqual(1)
    expect(Math.abs(position.arrowCenter - position.rowCenter)).toBeLessThanOrEqual(1)
  }
}

async function openBusyCalendar(page, isMobile) {
  if (isMobile) await mockPhysicalOrientation(page)
  await page.clock.setFixedTime(new Date('2026-09-02T15:59:00Z'))
  const data = withBusyCalendar(seed)
  for (const session of data.sessions) session.status = ['not_planned', 'planned', 'completed'][(Number(session.from.slice(0, 2)) - 8) % 3]
  const statusLabels = ['Not planned', 'Planned', 'Completed', 'Not planned', 'Planned', 'Completed', 'Not planned', 'Planned']
  data.sessions.push({ ...data.sessions[0], id: 'single-session', date: '2026-09-05', trainerId: 't1' })
  await page.addInitScript(({ key, data }) => {
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(data))
  }, { key: database, data })
  await page.goto('/#/dashboard')
  await expect(page.getByRole('heading', { name: 'Calendar', exact: true })).toBeVisible()
  return statusLabels
}

async function expectTrainerWeek(page) {
  await Promise.all([
    expect(page.locator('.calendar-range option:checked')).toHaveText('02/09/2026 – 08/09/2026'),
    expect(page.locator('.trainer-agenda .calendar-event')).toHaveCount(14),
    expect(page.locator('.calendar-agenda-date time')).toHaveText([/^Wed, 2 Sept?$/, /^Today, 3 Sept?$/, /^Sat, 5 Sept?$/]),
    expect(page.locator('.calendar-grid, .calendar-summary, .calendar-agenda-date > span')).toHaveCount(0),
  ])
  expect(await page.locator('[data-agenda-date]').evaluateAll(days => days.map(day => day.dataset.agendaDate))).toEqual(['2026-09-02', '2026-09-03', '2026-09-05'])
}

// Keep each role's midnight, weekly, monthly, popup and Back checks together.
// Switch from the populated owner calendar so a stale count or row leak fails.
for (const [identity, total] of [['u-owner', 14], ['u-marcus', 8]]) {
  test(`M4 Oracle calendars keep all weekly and monthly rows and grouped day popups for ${identity}`, async ({ page, isMobile }) => {
    const statusLabels = await openBusyCalendar(page, isMobile)
    if (identity === 'u-marcus') {
      await showCalendarFilters(page)
      await page.getByRole('button', { name: 'Monthly', exact: true }).click()
      const day = page.getByRole('button', { name: 'Show sessions for 2026-09-02', exact: true })
      await expect(day.locator('strong')).toHaveText('14')
      await day.click()
      await expect(page.getByRole('dialog', { name: 'Calendar sessions' }).locator('.calendar-event')).toHaveCount(14)
      await page.getByRole('button', { name: 'Close calendar sessions' }).click()
      await page.clock.setFixedTime(new Date('2026-09-02T15:59:00Z'))
      await page.reload()
      await selectDemoIdentity(page, identity)
    }
    await showCalendarFilters(page)
    await page.getByRole('button', { name: 'Next calendar period' }).click()
    await page.getByRole('button', { name: 'Previous calendar period' }).click()
    // Cross Singapore midnight after navigation has retained the selected week.
    await page.clock.setFixedTime(new Date('2026-09-02T16:01:00Z'))
    await page.reload()
    const trainerAgenda = identity === 'u-marcus'
    const week = ['2026-09-02', '2026-09-03', '2026-09-04', '2026-09-05', '2026-09-06', '2026-09-07', '2026-09-08']
    if (trainerAgenda) await expectTrainerWeek(page)
    else await expectCalendarDates(page, week)
    await showCalendarFilters(page)
    for (const mode of ['Weekly', 'Monthly']) {
      await page.getByRole('button', { name: mode, exact: true }).click()
      await expect(page.getByLabel('Calendar date')).toHaveCount(0)
      const trainerWeek = trainerAgenda && mode === 'Weekly'
      if (trainerWeek) await expectTrainerWeek(page)
      else if (mode === 'Weekly') {
        await expectCalendarDates(page, week)
        await expect(calendarDay(page, '2026-09-03').locator('.today-label')).toHaveText('Today')
      } else {
        await expectCalendarDates(page, Array.from({ length: 30 }, (_, index) => `2026-09-${String(index + 1).padStart(2, '0')}`))
        await expect(page.locator('.month-weekday')).toHaveText(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'])
      }
      const date = page.getByRole('button', { name: 'Show sessions for 2026-09-02', exact: true })
      const busy = trainerWeek ? page.locator('[data-agenda-date="2026-09-02"]') : calendarDay(page, '2026-09-02')
      const focusDate = date
      await Promise.all([
        expect(date).toHaveAttribute('aria-haspopup', 'dialog'),
        expect(date.locator('time')).toHaveAttribute('datetime', '2026-09-02'),
        expect(page.locator('.calendar-more')).toHaveCount(0),
      ])
      expect((await date.boundingBox()).height).toBeGreaterThanOrEqual(44)
      if (trainerWeek) {
        const agenda = page.locator('[data-agenda-date="2026-09-02"]')
        await expect(page.locator('.trainer-agenda .calendar-event')).toHaveCount(14)
        await Promise.all([
          expect(agenda.locator('.calendar-event strong')).toHaveText(['08:00–09:00', '09:00–10:00', '10:00–11:00', '11:00–12:00', '12:00–13:00', '13:00–14:00', '14:00–15:00', '15:00–16:00']),
          expect(agenda.locator('.calendar-event-status')).toHaveText(statusLabels),
        ])
        const rows = agenda.locator('.calendar-event')
        await expectCalendarAlignment(rows, page.viewportSize().width <= 550)
        const measurements = await rows.evaluateAll(elements => elements.map(element => {
          const status = element.querySelector('.calendar-event-status')
          const rect = selector => {
            const target = element.querySelector(selector), bounds = target.getBoundingClientRect()
            if (!bounds.width || !bounds.height || getComputedStyle(target).visibility !== 'visible') throw new Error('Calendar row measurement requires visible content.')
            return bounds.toJSON()
          }
          return { time: rect('strong'), client: rect('.calendar-event-client'), badge: rect('.calendar-event-status'),
            overflow: status.scrollWidth - status.clientWidth, statusText: status.innerText }
        }))
        // Preserve live visibility/accessibility assertions; batch only settled measurements.
        await Promise.all(measurements.map(async ({ time, client, badge, overflow, statusText }, index) => {
          const row = rows.nth(index)
          await Promise.all([
            expect(row).toBeVisible(),
            expect(row).toHaveAccessibleName(new RegExp(`, ${statusText}$`)),
          ])
          if (page.viewportSize().width <= 550) {
            expect(client.x).toBe(time.x)
            expect(client.bottom).toBeLessThanOrEqual(time.y)
            expect(badge.x).toBeGreaterThanOrEqual(time.right)
            expect(badge.x).toBeGreaterThanOrEqual(client.right)
            expect(Math.abs((client.top + time.bottom) / 2 - badge.y - badge.height / 2)).toBeLessThanOrEqual(1)
          } else {
            expect(Math.abs(time.y + time.height / 2 - client.y - client.height / 2)).toBeLessThanOrEqual(1)
            expect(client.x).toBeGreaterThanOrEqual(time.x + time.width)
            expect(badge.x).toBeGreaterThanOrEqual(client.x + client.width)
            expect(Math.abs(time.y + time.height / 2 - badge.y - badge.height / 2)).toBeLessThanOrEqual(1)
          }
          expect(overflow).toBeLessThanOrEqual(0)
        }))
        await rows.last().click()
        await expect(page).toHaveURL(/#\/sessions\/busy-7$/)
        await expect(page.getByRole('button', { name: 'Client Sign', exact: true })).toBeVisible()
        await page.goBack()
        await showCalendarFilters(page)
        await expect(page.getByRole('button', { name: mode, exact: true })).toHaveAttribute('aria-pressed', 'true')
        if (trainerWeek) await expectTrainerWeek(page)
      } else {
        const single = page.getByRole('button', { name: 'Show sessions for 2026-09-05', exact: true })
        await Promise.all([
          expect(date.locator('strong')).toHaveText(String(total)),
          expect(date).toHaveAttribute('aria-description', `${total} sessions`),
          expect(date.locator('.session-count-icon')).toHaveCount(mode === 'Monthly' ? 1 : 0),
          expect(page.locator('.calendar-header .list-count strong')).toHaveText(trainerAgenda ? '14' : '20'),
          expect(date.locator('.calendar-count-label')).toHaveText('sessions'),
          expect(single.locator('.calendar-count-label')).toHaveText('session'),
          expect(page.locator('.calendar-grid .calendar-event')).toHaveCount(0),
        ])
        const layout = await page.locator('.calendar-grid').evaluate(grid => {
          const cells = [...grid.querySelectorAll(':scope > .calendar-day')].slice(0, 7).map(cell => cell.getBoundingClientRect())
          const bounds = grid.getBoundingClientRect()
          return { top: cells.map(cell => cell.top), left: cells.map(cell => cell.left), right: Math.max(...cells.map(cell => cell.right)), cellWidth: cells[0].width, gridLeft: bounds.left, width: innerWidth }
        })
        if (mode === 'Monthly') {
          expect(Math.max(...layout.top.slice(0, 6)) - Math.min(...layout.top.slice(0, 6))).toBeLessThanOrEqual(1)
          expect(layout.top[6]).toBeGreaterThan(layout.top[0])
          expect(Math.abs(layout.left[0] - layout.gridLeft - layout.cellWidth)).toBeLessThanOrEqual(1)
          expect(Math.abs(layout.left[6] - layout.gridLeft)).toBeLessThanOrEqual(1)
        } else {
          expect(Math.max(...layout.left) - Math.min(...layout.left)).toBeLessThanOrEqual(1)
          for (const [i, top] of layout.top.slice(1).entries()) expect(top - layout.top[i]).toBeGreaterThanOrEqual(44)
        }
        expect(Math.min(...layout.left)).toBeGreaterThanOrEqual(0)
        expect(layout.right).toBeLessThanOrEqual(layout.width)
      }
      const today = trainerWeek ? page.locator('[data-agenda-date="2026-09-03"]') : calendarDay(page, '2026-09-03')
      await expect(page.getByRole('button', { name: 'Show sessions for 2026-09-04', exact: true })).toHaveCount(0)
      await expect(today).toHaveAttribute('aria-current', 'date')
      await expect(date).toBeEnabled()
      await expect(today).toHaveCSS('opacity', '1')
      if (trainerAgenda) await expect(page.locator('[data-agenda-date="2026-09-04"]')).toHaveCount(0)
      if (trainerWeek) {
        await expect(today.locator('time')).toContainText('Today')
        await expect(today.locator('.calendar-event')).toHaveCount(5)
      } else {
        const emptyDay = calendarDay(page, '2026-09-04')
        await Promise.all([
          expect(emptyDay.locator('button, [tabindex], .calendar-quantity')).toHaveCount(0),
          expect(emptyDay.locator('time')).toHaveAttribute('datetime', '2026-09-04'),
          expect(emptyDay).not.toContainText('No sessions'),
          expect(emptyDay).not.toHaveClass(/calendar-past/),
          expect(emptyDay).toHaveCSS('opacity', '1'),
          expect(busy).toHaveClass(/calendar-past/),
          expect(today).not.toHaveClass(/calendar-past/),
          expect(today).toHaveClass(/calendar-today/),
        ])
        if (mode === 'Monthly') {
          await expect(emptyDay.locator('time')).toHaveText('4')
          expect((await emptyDay.boundingBox()).height).toBeGreaterThanOrEqual(76)
          expect(await today.evaluate(day => getComputedStyle(day).boxShadow)).not.toBe('none')
        } else await expect(today.locator('.today-label')).toBeVisible()
        await expect(page.locator('.calendar-summary, .trainer-agenda, .calendar-columns')).toHaveCount(0)
        await page.getByRole('button', { name: mode, exact: true }).focus()
        await page.mouse.move(0, 0)
        const pastOpacity = await busy.evaluate(day => Number(getComputedStyle(day).opacity))
        expect(pastOpacity).toBeGreaterThan(0)
        expect(pastOpacity).toBeLessThan(1)
      }
      for (const surface of [busy, today]) {
        const ratios = await surface.evaluate(day => {
          const rgba = value => value.match(/[\d.]+/g).map(Number)
          const background = element => {
            if (!element) return [255, 255, 255]
            const [r, g, b, a = 1] = rgba(getComputedStyle(element).backgroundColor)
            if (a === 1) return [r, g, b]
            const behind = background(element.parentElement)
            return [r, g, b].map((value, index) => value * a + behind[index] * (1 - a))
          }
          const luminance = rgb => {
            const channels = rgb.slice(0, 3).map(value => {
              const channel = value / 255
              return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
            })
            return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722
          }
          // CSS opacity composites the entire day onto the grid's background.
          const opacity = Number(getComputedStyle(day).opacity)
          const behind = background(day.parentElement)
          const dim = rgb => rgb.slice(0, 3).map((value, index) => value * opacity + behind[index] * (1 - opacity))
          return [...day.querySelectorAll('.calendar-date strong, .calendar-count-label, .calendar-day-head time, .today-label, .calendar-agenda-date, .calendar-event strong, .calendar-event-client, .calendar-event-status')].map(element => {
            const foreground = luminance(dim(rgba(getComputedStyle(element).color)))
            const surface = luminance(dim(background(element)))
            return (Math.max(foreground, surface) + 0.05) / (Math.min(foreground, surface) + 0.05)
          })
        })
        expect(ratios.length).toBeGreaterThan(0)
        expect(Math.min(...ratios)).toBeGreaterThanOrEqual(4.5)
      }
      await focusDate.focus()
      await expect(busy).toHaveCSS('opacity', '1')
      await date.click()
      const dialog = page.getByRole('dialog', { name: 'Calendar sessions' })
      await Promise.all([
        expect(dialog).toHaveCSS('opacity', '1'),
        expect(dialog.locator('.calendar-event')).toHaveCount(total),
      ])
      if (identity === 'u-owner') {
        const groups = dialog.locator('.calendar-trainer-group')
        await Promise.all([
          expect(groups).toHaveCount(2),
          expect(groups.nth(0).getByRole('heading')).toHaveText(seed.trainers.find(trainer => trainer.id === 't1').name),
          expect(groups.nth(0).locator('.calendar-event')).toHaveCount(8),
          expect(groups.nth(1).locator('.calendar-event')).toHaveCount(6),
          expect(groups.nth(0).locator('.calendar-event-status')).toHaveText(statusLabels),
          expect(groups.nth(1).locator('.calendar-event-status')).toHaveText(statusLabels.slice(0, 6)),
        ])
      } else {
        await Promise.all([
          expect(dialog.locator('.calendar-trainer-group')).toHaveCount(0),
          expect(dialog.locator('.calendar-event-status')).toHaveText(statusLabels),
          expect(dialog.locator('.calendar-event').last()).toContainText('15:00–16:00'),
        ])
      }
      // No row changes while the dialog is open, so independent assertions can overlap.
      const dialogRows = dialog.locator('.calendar-event')
      await expectCalendarAlignment(dialogRows, page.viewportSize().width <= 550, identity === 'u-owner')
      await expect(dialog.locator('.status-badge').first()).toHaveCSS('font-size', '12px')
      const dialogStatuses = await dialogRows.evaluateAll(rows => rows.map(row => row.querySelector('.calendar-event-status').innerText))
      await Promise.all(dialogStatuses.map(async (statusText, index) => {
        const row = dialogRows.nth(index)
        const status = row.locator('.calendar-event-status')
        await Promise.all([
          expect(status).toBeVisible(),
          expect(row).toHaveAccessibleName(new RegExp(`, ${statusText}$`)),
        ])
      }))
      await page.getByRole('button', { name: 'Close calendar sessions' }).click()
      await expect(dialog).toHaveCount(0)
    }
    if (identity === 'u-marcus') await restoreTrainerMonth(page)
  })
}

async function restoreTrainerMonth(page) {
  await page.getByRole('button', { name: 'Show sessions for 2026-09-02', exact: true }).click()
  await page.getByRole('dialog', { name: 'Calendar sessions' }).locator('.calendar-event').last().click()
  await expect(page).toHaveURL(/#\/sessions\/busy-7$/)
  await expect(page.getByRole('button', { name: 'Client Sign', exact: true })).toBeVisible()
  await page.goBack()
  await showCalendarFilters(page)
  await expect(page.getByRole('button', { name: 'Monthly', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expectCalendarDates(page, Array.from({ length: 30 }, (_, index) => `2026-09-${String(index + 1).padStart(2, '0')}`))
}

// Keep the full owner-to-trainer journey above. Independently exercise the
// responsive matrix from the same restored trainer month, including Back.
test('M4 restored trainer calendar keeps all weekly and monthly rows across viewport changes', async ({ page, isMobile }) => {
  const statusLabels = await openBusyCalendar(page, isMobile)
  await selectDemoIdentity(page, 'u-marcus')
  await showCalendarFilters(page)
  await page.getByRole('button', { name: 'Next calendar period' }).click()
  await page.getByRole('button', { name: 'Previous calendar period' }).click()
  await page.clock.setFixedTime(new Date('2026-09-02T16:01:00Z'))
  await page.reload()
  await showCalendarFilters(page)
  await page.getByRole('button', { name: 'Monthly', exact: true }).click()
  await restoreTrainerMonth(page)
  const original = page.viewportSize()
  for (const width of [320, 900, original.width]) {
    await page.setViewportSize({ ...original, width })
    const todayHead = page.locator('.calendar-today .calendar-day-head')
    const dayButton = calendarDay(page, '2026-09-02').locator('.calendar-date')
    const emptyMonthDay = calendarDay(page, '2026-09-04')
    await Promise.all([
      expect(todayHead.locator('time')).toHaveText('3'),
      expectCalendarHeaderLayout(page),
      expect(dayButton).toHaveAccessibleName('Show sessions for 2026-09-02'),
      expect(dayButton.locator('strong')).toHaveText('8'),
      expect(dayButton.locator('.session-count-icon')).toBeVisible(),
      expect(page.locator('.trainer-agenda')).toHaveCount(0),
      expect(emptyMonthDay.locator('button, [tabindex]')).toHaveCount(0),
      expect(emptyMonthDay.locator('time')).toHaveText('4'),
    ])
    expect(await todayHead.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0)
    expect((await dayButton.boundingBox()).height).toBeGreaterThanOrEqual(44)
    expect(await dayButton.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0)
    await showCalendarFilters(page)
    await page.getByRole('button', { name: 'Weekly', exact: true }).click()
    await expectTrainerWeek(page)
    const busy = page.locator('[data-agenda-date="2026-09-02"]')
    await Promise.all([
      expectCalendarHeaderLayout(page),
      expect(busy.locator('.calendar-event')).toHaveCount(8),
      expect(busy.locator('.calendar-event-status')).toHaveText(statusLabels),
      expect(busy.locator('.calendar-event').last()).toBeVisible(),
      expect(page.locator('[data-agenda-date="2026-09-04"]')).toHaveCount(0),
    ])
    const statuses = busy.locator('.calendar-event-status')
    const overflows = await statuses.evaluateAll(elements => elements.map(element => element.scrollWidth - element.clientWidth))
    await Promise.all(overflows.map(async (overflow, index) => {
      const status = statuses.nth(index)
      await expect(status).toBeVisible()
      expect(overflow).toBeLessThanOrEqual(0)
    }))
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
    await showCalendarFilters(page)
    await page.getByRole('button', { name: 'Monthly', exact: true }).click()
  }
})

test('M4 calendar date popup closes with browser Back and reopens an empty day without restoring a daily dashboard', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2032-02-29T04:00:00Z'))
  await page.addInitScript(data => { const key = 'fitfinity-m2-demo-db-v4'; if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(data)) }, seed)
  await page.goto('/#/dashboard')
  await showCalendarFilters(page)
  await page.getByRole('button', { name: 'Monthly', exact: true }).click()
  await expect(page.getByLabel('Calendar date')).toHaveCount(0)
  await expectCalendarDates(page, Array.from({ length: 29 }, (_, index) => `2032-02-${String(index + 1).padStart(2, '0')}`))
  const emptyToday = calendarDay(page, '2032-02-29')
  await expect(emptyToday).toHaveAttribute('aria-current', 'date')
  await expect(emptyToday.getByText('Today', { exact: true })).toBeVisible()
  await expect(emptyToday.locator('time')).toHaveText('29')
  await expect(page.getByLabel('Monthly calendar').locator('button, [tabindex], .calendar-date-action, .calendar-count-label')).toHaveCount(0)
  await showCalendarFilters(page)
  await page.getByRole('button', { name: 'Weekly', exact: true }).click()
  await expectCalendarDates(page, ['2032-02-29', '2032-03-01', '2032-03-02', '2032-03-03', '2032-03-04', '2032-03-05', '2032-03-06'])
  await expect(page.getByLabel('Calendar date')).toHaveCount(0)
  await expect(page.getByLabel('Weekly calendar').locator('button, [tabindex], .calendar-date-action, .calendar-count-label')).toHaveCount(0)
  await expect(emptyToday.locator('.calendar-day-head time')).toHaveAttribute('datetime', '2032-02-29')
  await expect(emptyToday).not.toContainText('View day')
  // A saved day URL still opens an informative dialog when that day has no records.
  await changeRoute(page, 'dashboard/day/2032-02-29')
  await expect(page.getByRole('dialog', { name: 'Calendar sessions' })).toContainText('No sessions for this day.')
  await page.goBack()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expectCalendarDates(page, ['2032-02-29', '2032-03-01', '2032-03-02', '2032-03-03', '2032-03-04', '2032-03-05', '2032-03-06'])
  await showCalendarFilters(page)
  await expect(page.getByRole('button', { name: 'Weekly', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await page.goForward()
  await expect(page.getByRole('dialog', { name: 'Calendar sessions' })).toBeVisible()
  await page.getByRole('button', { name: 'Close calendar sessions' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByLabel('Selected day sessions')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Today', exact: true })).toHaveCount(0)
})
