import { expectProfileTabs } from '../../profile-tabs.js'
import { expect } from '@playwright/test'
import { assertProgressReady } from '../assert-layout.js'

export async function account({ id, page, fixture, button, click, field, open }) {
  if (id <= 5 || id === 12 || id === 13) {
    await fixture('auth', ({ 3: 'verify', 4: 'unlock', 5: 'enroll' })[id] ?? 'login')
    await expect(page.locator('.auth-card')).toBeVisible()
    if (id === 2) await expect(button('Install OneFitfinity')).toBeVisible()
    if (id === 5) {
      await field('Email').fill('review@example.test')
      await field('Password').fill('review-password')
      await click('Sign In')
      await expect(page.getByText('Account name', { exact: true })).toBeVisible()
      await expect(page.getByText('Secret key', { exact: true })).toBeVisible()
      await expect(field('Authenticator code')).toBeVisible()
    }
    if (id >= 12) {
      await click('Forgot password?')
      await field('Email').fill('review@example.test')
      if (id === 13) {
        await click('Send recovery code')
        await expect(field('Recovery code')).toBeVisible()
        await expect(page.getByRole('status')).toHaveText('If the account is eligible, a recovery code will be emailed.')
      }
    }
    return
  }
  if (id === 8) return open('change-password')
  await fixture('controls', id >= 223 ? 'admin-profile' : 'owner-profile')
  await expect(button('Change Login Email')).toBeVisible()
  if (id === 6) {
    await click('Open profile menu')
    await expect(page.getByRole('menuitem', { name: 'App diagnostics' })).toBeVisible()
  }
  if ([9, 10, 11, 224].includes(id)) {
    await click('Change Login Email')
    await page.getByPlaceholder('Enter new email address').fill('alex.lee@example.test')
    if (id === 10 || id === 11) {
      await click('Send code')
      await expect(page.getByRole('dialog', { name: 'Change login email?' })).toBeVisible()
      if (id === 11) {
        await click('Confirm')
        await expect(field('Email verification code')).toBeVisible()
      }
    }
  }
}

async function calendar({ id, page, open, click }) {
  const trainer = [18, 19, 107].includes(id)
  await open('dashboard', trainer ? 'u-daniel' : 'u-owner')
  if (id === 14) return
  await click('Calendar filters')
  await page.locator('.calendar-range').click()
  await page.getByRole('option', { name: '08/09/2026 – 14/09/2026', exact: true }).filter({ visible: true }).first().click()
  if (id === 15) return
  if (id !== 18) await click('Monthly')
  if (id !== 19) await click('Calendar filters')
  if (id === 17 || id === 107) {
    await click('Show sessions for 2026-09-02')
    await expect(page.locator('.calendar-day-dialog')).toBeVisible()
  }
}

async function client({ id, page, open, tab, click, field }) {
  if (id === 34) return open('packages')
  const intake = id >= 25 && id <= 29 || id === 50 || id === 51
  await open(intake ? 'clients/ava' : 'clients/c1')
  await expectProfileTabs(page, 'ownerViewingClient')
  if (id === 24 || id === 50) return
  if (id === 51) return click('Add a package')
  if (intake) {
    await click(id === 28 || id === 29 ? 'Complete 10 health forms' : 'Complete 11 health forms')
    const card = page.locator('.assessment-card').first()
    await expect(card).toBeVisible()
    if (id === 25) return
    await card.click()
    const dialog = page.locator('.assessment-dialog')
    await expect(dialog).toBeVisible()
    if (id === 26) await expect(dialog.getByRole('button', { name: 'Save as Draft' })).toBeVisible()
    if (id === 27) {
      await dialog.getByRole('button', { name: 'Resume Draft' }).click()
      await expect(field('Health details')).toHaveValue('No current injuries. Regular strength training.')
      await expect(dialog.getByRole('button', { name: 'Save as Draft' })).toBeVisible()
    }
    if (id === 28) await expect(dialog.getByText('Completed', { exact: true })).toBeVisible()
    if (id === 29) {
      await dialog.getByRole('button', { name: 'Edit', exact: true }).click()
      await expect(field('Health details')).toHaveValue('No current injuries. Regular strength training.')
      await expect(dialog.getByRole('button', { name: 'Save as Draft' })).toHaveCount(0)
    }
    return
  }
  await tab(({ 30: 'Session History', 31: 'Upcoming Sessions', 33: 'Progress' })[id] ?? 'Package')
  if (id === 33) await assertProgressReady(page)
  if (id === 35) {
    await click('Add Package')
    await field('Available from').fill('2026-11-23')
    await click('Close dialog')
    await expect(page.getByRole('dialog', { name: 'Leave without saving?' })).toBeVisible()
  }
}

async function openTrainerProfile(open, page) {
  await open('my-profile', 'u-marcus')
  await expectProfileTabs(page, 'trainerSelf')
}

async function availability({ id, page, open, data, tab, click, field }) {
  for (const key of ['availability', 'sessionTime', 'trainerReassignment', 'fixedWeeklySchedule']) data.trainers[0].approvalNeeded[key] = id === 44
  await openTrainerProfile(open, page)
  await tab('Availability')
  await expect(page.locator('.week-detail').first()).toBeVisible()
  if (id === 42) return
  if (id === 44) {
    await expect(page.getByRole('button', { name: /^(Edit|Request Change)$/ })).toHaveCount(0)
    return
  }
  await click('Edit')
  await expect(page.locator('.availability-editor-fields')).toBeVisible()
  const actions = page.locator('.detail-surface .exercise-edit-actions')
  const pair = actions.locator('button[data-action-size="form"]')
  await expect(pair).toHaveText(['Cancel', 'Save'])
  const [cancel, save] = await pair.evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().toJSON()))
  expect(cancel.height).toBe(34)
  expect(cancel.width).toBeGreaterThanOrEqual(page.viewportSize().width <= 420 ? 54 : 64)
  expect(save.width).toBe(cancel.width)
  expect(save.height).toBe(cancel.height)
  expect(save.y).toBe(cancel.y)
  expect(save.x).toBeGreaterThan(cancel.right)
  if (id !== 45) return
  await click('Remove Friday 18:00–20:00')
  await click('Friday')
  await field('Availability from').fill('17:00')
  await field('Availability to').fill('21:00')
  await click('Add Time')
  // Removing the Friday row can leave the viewport scrolled by different
  // amounts. Start from the top before the dialog locks the background.
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)
  await click('Save')
  await expect(page.getByRole('dialog', { name: 'Save availability?' })).toBeVisible()
}

async function checkPermissionHelp(page, label, action, keepOpen = false) {
  const info = page.getByRole('button', { name: 'About ' + label, exact: true })
  const values = () => page.getByRole('checkbox').evaluateAll(items => items.map(item => item.checked))
  const before = await values()
  const touch = await page.evaluate(() => navigator.maxTouchPoints > 0)
  if (touch) await info.tap()
  else await info.hover()
  const panel = page.getByRole('tooltip')
  await expect(panel).toBeVisible()
  await expect(panel).toContainText(action)
  await expect(panel).toHaveCSS('border-top-width', '0px')
  await expect(panel).toBeInViewport({ ratio: 0.99 })
  const placement = await panel.evaluate(node => {
    const icon = document.querySelector('.permission-info[aria-expanded="true"] svg').getBoundingClientRect()
    const box = node.getBoundingClientRect()
    const arrow = box.left + parseFloat(getComputedStyle(node, '::before').left)
    return { offset: Math.abs(arrow - icon.left - icon.width / 2), gap: box.top - icon.bottom, direction: node.dataset.direction }
  })
  expect(placement.offset).toBeLessThan(1)
  if (keepOpen) {
    expect(placement.direction).toBe('down')
    expect(placement.gap).toBeCloseTo(12, 0)
    expect(await values()).toEqual(before)
    return
  }
  if (touch) await page.touchscreen.tap(6, 6)
  else await page.mouse.move(1, 1)
  await expect(panel).toHaveCount(0)
  expect(await values()).toEqual(before)
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
}

export async function directory(ui) {
  const { id, data, page, click, field, open, tab } = ui
  if (id === 323 || id === 325) {
    await open(id === 323 ? 'trainers/t1' : 'admins/jamie')
    // Use one input modality from opening the category through dismissing the help.
    const touch = await page.evaluate(() => navigator.maxTouchPoints > 0)
    const activate = target => touch ? target.tap() : target.click()
    const menu = page.locator('.profile-menu')
    const toggle = menu.locator('summary')
    if (await toggle.isVisible()) await activate(toggle)
    await activate(menu.getByRole('button', { name: 'Permissions', exact: true }))
    if (id === 325) {
      const group = page.locator('.approval-group h3 button').first()
      await activate(group)
      await expect(group).toHaveAttribute('aria-expanded', 'true')
    }
    return checkPermissionHelp(page, 'Manage Health Forms', 'read-only', true)
  }
  if (id === 257 || id === 259) {
    const delegated = id === 259
    data.users.find(user => user.id === 'jamie').dangerZone = { trainerRates: false, remuneration: false, trainerGrants: delegated, resetTrainerAuthenticators: false }
    data.trainers.find(row => row.id === 't1').approvalNeeded = {
      availability: false, sessionTime: true, trainerReassignment: true, fixedWeeklySchedule: false, addClient: true, managePackages: false, healthFormExchange: true,
    }
    await open('trainers/t1', 'jamie')
    await expectProfileTabs(page, 'managerViewingTrainer')
    await tab('Permissions')
    await checkPermissionHelp(page, 'Manage Schedules', 'weekly schedule')
    const controls = page.getByRole('checkbox')
    await expect(controls).toHaveCount(4)
    await expect(page.locator('.permission-choice > span')).toHaveText([
      'Add and Edit Clients', 'Manage Health Forms', 'Manage Client Packages', 'Manage Schedules',
    ])
    await expect(page.getByRole('checkbox', { disabled: true })).toHaveCount(4)
    if (delegated) {
      await click('Edit')
      await expect(page.getByRole('checkbox', { disabled: false })).toHaveCount(4)
    } else await expect(ui.button('Edit')).toHaveCount(0)
    expect(await controls.evaluateAll(items => items.map(item => item.checked))).toEqual([true, true, false, false])
    return
  }
  if (id === 249) {
    data.clients.find(client => client.id === 'c1').fixedWeeklySchedule.push({ id: 'second', day: 'Thursday', from: '09:00', to: '10:00' })
    await open('clients/c1')
    const schedule = page.locator('.schedule-panel')
    await schedule.getByRole('button', { name: 'Edit' }).click()
    await field('Training day 1').selectOption('Wednesday')
    await expect(field('Wednesday from')).toHaveValue('18:00')
    const cancel = await schedule.getByRole('button', { name: 'Cancel' }).boundingBox()
    const save = await schedule.getByRole('button', { name: 'Save' }).boundingBox()
    const panel = await schedule.boundingBox()
    expect(cancel.y).toBe(save.y)
    expect(cancel.x + cancel.width).toBeLessThan(save.x)
    expect(panel.x + panel.width - save.x - save.width).toBeLessThan(24)
    return
  }
  if (id === 251) {
    await open('sessions', 'u-marcus')
    await expect(page.locator('.session-compact-list .compact-list-head span').nth(1)).toHaveText('Client')
    await expect(page.locator('.session-client-cell').first()).toBeVisible()
    await expect(page.locator('.session-client-cell .compact-secondary')).toHaveCount(0)
    return
  }
  if (id === 108) {
    await page.goto('/tests/visual/oracle/portal.html?state=108')
    await expect(page.locator('.status-badge')).toHaveCount(40)
    return
  }
  if (id <= 19 || id === 107) return calendar(ui)
  if (id >= 24 && id <= 35) return client(ui)
  if (id >= 42 && id <= 45) return availability(ui)
  if ([109, 110, 138].includes(id)) {
    const trainer = data.trainers[0]
    trainer.awaitingAvailability = true
    for (const key of ['availability', 'sessionTime', 'trainerReassignment', 'fixedWeeklySchedule']) trainer.approvalNeeded[key] = id === 110
    trainer.availability = Object.fromEntries(Object.keys(trainer.availability).map(day => [day, []]))
    if (id !== 138) {
      await openTrainerProfile(open, page)
      await expect(page.locator('.pending-guidance')).toBeVisible()
      const guidance = id === 110 ? 'Ask the Owner to enable Manage Schedules' : 'Save your first availability slot'
      await expect(page.getByRole('button', { name: guidance, exact: true })).toBeVisible()
      return
    }
  }
  const routes = { 20: 'clients', 21: 'clients', 22: 'trainers', 23: 'sessions', 36: 'trainers/t1', 37: 'trainers/t1',
    38: 'trainers/t1', 39: 'admins/jamie', 40: 'admins/jamie', 41: 'trainers/t1', 95: 'exercises', 96: 'exercises',
    97: 'exercises', 98: 'exercises', 103: 'admins', 104: 'admins', 105: 'content', 106: 'content',
    137: 'clients', 138: 'trainers' }
  if (!routes[id]) throw new Error('Unhandled directory screen ' + id)
  await open(routes[id])
  if ([21, 96, 104, 106, 137].includes(id)) await click('List filters')
  if (id === 137) {
    await field('Filter clients by status').selectOption('pending')
    await click('List filters')
    const row = page.locator('.client-compact-grid.compact-list-row').filter({ hasText: 'Ava Lim' })
    await expect(row.locator('.compact-primary')).toHaveText('Ava Lim')
    await expect(row.locator('.inline-inactive')).toHaveText('Pending')
    await expect(row).not.toHaveClass(/inactive-row/)
  }
  if (id === 138) await expect(page.locator('main .inline-inactive').filter({ hasText: 'Pending' }).first()).toBeVisible()
  if ([36, 37, 38, 41].includes(id)) {
    await expectProfileTabs(page, 'ownerViewingTrainer')
  }
  if ([39, 40].includes(id)) await expectProfileTabs(page, 'ownerViewingAdmin')
  if (id === 37) await page.locator('.profile-email-pencil').first().click()
  if ([38, 40, 41].includes(id)) await tab('Permissions')
  if (id === 40) {
    const toggles = page.locator('.approval-group h3 button')
    await expect(toggles).toHaveText(['Default', 'Library & Content', 'Danger Zone'])
    for (const toggle of await toggles.all()) await toggle.click()
    const danger = page.getByRole('region', { name: 'Danger Zone' })
    await expect(danger.getByRole('checkbox')).toHaveCount(4)
    await expect(danger.getByRole('checkbox', { checked: false })).toHaveCount(4)
    await expect(danger.getByRole('checkbox', { name: /^Reset Trainer Authenticators/ })).toBeDisabled()
    await expect(danger.getByText('Edit individual permissions on Trainer profiles.', { exact: true })).toBeVisible()
    await expect(page.getByRole('checkbox', { name: 'Manage Client Packages', exact: true })).toBeChecked()
    await expect(page.getByRole('checkbox', { name: 'Change Package Trainer', exact: true })).toBeChecked()
    await expect(page.getByRole('checkbox', { name: 'Manage Sessions and Schedules', exact: true })).toBeChecked()
    const rows = page.locator('.approval-setting')
    await expect(rows).toHaveCount(15)
    expect(await rows.evaluateAll(items => items.every(item => item.scrollWidth <= item.clientWidth))).toBe(true)
    await checkPermissionHelp(page, 'Manage Health Forms', 'read-only')
    await expect(page.getByRole('checkbox', { checked: true })).toHaveCount(9)
    await expect(page.getByRole('checkbox', { checked: false })).toHaveCount(6)
  }
  if (id === 38 || id === 40) await click('Edit')
  if (id === 41 && await page.locator('.profile-menu summary').isVisible()) await page.locator('.profile-menu summary').click()
  if (id === 97) await click('Add Exercise')
  if (id === 98) await page.locator('.library-row').nth(1).click()
}

export async function onboarding(ui) {
  const { id, open, field, click, page, button, tab } = ui
  if (id === 50 || id === 51) return client(ui)
  if (id < 50) {
    await open('clients/new')
    await expect(field('Client name')).toBeVisible()
    if (id === 46) return
    const values = { name: 'Grace Tan', 'phone number': '91234567', email: 'grace@example.test', birthday: '1990-01-02',
      'emergency contact name': 'Olivia Lim', 'emergency contact phone number': '98765432' }
    for (const [label, value] of Object.entries(values)) await field('Client ' + label).fill(value)
    await field('Client gender').selectOption('Female')
    if (id >= 48) await field('Add package now').check()
    if (id === 49) await click('Continue to Package Details')
    return
  }
  if (id <= 57) {
    await open('trainers/new')
    await expect(field('Trainer name')).toBeVisible()
    if (id === 52) return
    const values = { name: 'Evelyn Tan', email: 'evelyn@example.test', 'phone number': '81234567', birthday: '1994-03-26', type: 'Strength & Conditioning' }
    for (const [label, value] of Object.entries(values)) await field('Trainer ' + label).fill(value)
    await field('Trainer gender').selectOption('Female')
    for (const [index, value] of ['ACE Certified Personal Trainer', 'CPR and AED', 'First aid'].entries()) {
      await click('Add qualification')
      await field('Qualification ' + (index + 1)).fill(value)
    }
    for (const title of ['Training & Rates', 'Trainer Availability', 'Permissions', 'Review & Confirm'].slice(0, id - 53)) {
      await click('Continue to ' + title)
      await expect(page.getByRole('heading', { name: title, exact: true }).first()).toBeVisible()
      if (title === 'Trainer Availability') {
        await click('Tuesday')
        await click('Thursday')
        await click('Add Time')
      }
    }
    return
  }
  await open('clients/c1')
  await tab('Package')
  await click('Add Package')
  await field('Available from').fill('2026-11-23')
  if (id === 58) return
  await click('Continue to Client Availability')
  await field('Availability from').fill('18:00')
  await field('Availability to').fill('20:00')
  await click('Monday')
  await click('Add Time')
  if (id === 59) return
  if (id === 60) {
    await click('Tuesday')
    await click('Friday')
    await click('Add Time')
  }
  await click('Continue to Trainer Matching')
  await expect(button('Continue to Review & Confirm')).toBeEnabled()
  if (id === 60) {
    await expect(page.getByRole('radio', { name: /Tuesday/ })).toBeVisible()
    await expect(field('Start time')).toHaveValue('18:00')
    await expect(field('End time')).toHaveValue('19:00')
  }
  if (id === 61) await click('Continue to Review & Confirm')
}
