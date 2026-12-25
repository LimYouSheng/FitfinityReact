import { checkProtectedDialog } from './dialog-dismissal.js'
import { waitForDialogLayout } from './dialog-layout.js'
import { expect, test, fillClientRequiredFields, waitForPortal } from './fixtures.js'

async function begin(page, couple = false) {
  await page.goto('/#/clients/new')
  await waitForPortal(page)
  if (couple) await page.getByLabel('Client type', { exact: true }).selectOption('Couple')
  for (let i = 0; i < (couple ? 2 : 1); i++) {
    const prefix = couple ? `Client ${i + 1}` : 'Client'
    if (couple) await page.getByRole('button', { name: prefix, exact: true }).click()
    await page.getByLabel(`${prefix} name`, { exact: true }).fill(`Assessment Person ${i + 1}`)
    await fillClientRequiredFields(page, prefix)
  }
  await expect(page.getByRole('checkbox', { name: 'Add package now' })).not.toBeChecked()
  await page.getByRole('button', { name: 'Create Client', exact: true }).click()
  await page.getByRole('dialog', { name: /^Create .*\?$/ }).getByRole('button', { name: 'Confirm', exact: true }).click()
  await page.locator('[data-created-row]').click()
  await openForms(page)
}

async function openForms(page) {
  const menu = page.locator('details.profile-menu')
  await menu.waitFor()
  if (await menu.locator('summary').isVisible() && await menu.getAttribute('open') === null) await menu.locator('summary').click()
  await menu.getByRole('button', { name: 'Health & Assessments', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Health & Assessments', exact: true })).toBeVisible()
}

test('assessment grid confirms and saves every form, reopens answers and persists the pending client’s forms without adding a package', async ({ page, hasTouch }) => {
  await begin(page)
  await expect(page.getByRole('combobox', { name: 'Select client' })).toHaveCount(0)
  const before = await page.evaluate(() => localStorage.getItem('fitfinity-m2-demo-db-v4'))
  const cards = page.locator('.assessment-card')
  await expect(cards).toHaveCount(11)
  const names = await cards.locator('strong').allTextContents()
  const paperAnswers = {
    'Lifestyle & Health History': ['Health details', 'Recorded health details'],
    'Upper Body Flexibility': ['Shoulder flexion — observations', 'Recorded shoulder observation'],
    'Lower Body Flexibility': ['Hip flexion — observations', 'Recorded hip observation'],
    'Hurdle Step Screen': ['Front view: feet — reference finding observed', 'checkbox'],
    'Bend & Lift': ['Front view: feet — compensation observed', 'Recorded bend observation'],
    'Single-Leg Assessment': ['Front view: feet — compensation observed', 'Recorded single-leg observation'],
    'Push Assessment': ['Side view: scapulothoracic — compensation observed', 'Recorded push observation'],
    'Pull Assessment': ['Side view: lumbar spine — compensation observed', 'Recorded pull observation'],
    'Rotation Assessment': ['Front / rear view: trunk (1) — compensation observed', 'Recorded rotation observation'],
    'Static Balance': ['Eyes open — trial 1 (seconds)', '12'],
    'Anthropometric Measurements': ['Weight (kg)', '60'],
  }
  // Cover pointer operation end to end on the first form, then exercise
  // keyboard activation and focus return throughout the same client journey.
  for (const [index, name] of names.entries()) {
    const activate = async control => {
      if (!index) return control.click()
      await Promise.all([expect(control).toBeVisible(), expect(control).toBeEnabled()])
      await control.press('Enter')
    }
    const card = page.getByRole('button', { name: `${name} — Not filled`, exact: true })
    await expect(card).not.toHaveClass(/is-filled/)
    await activate(card)
    const dialog = page.getByRole('dialog', { name, exact: true })
    const metadata = dialog.getByRole('group', { name: 'Form details', exact: true })
    // These independent reads share one stable dialog; finish all before editing it.
    await Promise.all([
      expect(dialog.getByRole('link', { name: /Open original PDF/ })).toHaveCount(0),
      expect(metadata).toContainText('Assessment Person 1'),
      expect(metadata.locator('input, textarea, select, [contenteditable]')).toHaveCount(0),
      expect(dialog.getByLabel('Additional observations / items not assessed', { exact: true })).toHaveCount(0),
    ])
    const [label, value] = paperAnswers[name]
    const answer = dialog.getByLabel(label, { exact: true })
    const veryWell = dialog.getByRole('checkbox', { name: 'Current state of health — Very well', exact: true })
    if (name === 'Lifestyle & Health History') {
      await waitForDialogLayout(dialog)
      await expect(veryWell).not.toBeChecked()
      // Hit the printed words on the fixed paper at the current scale, outside the tiny box.
      const box = await veryWell.boundingBox()
      const x = box.x + 3.5 * box.width
      const y = box.y + box.height / 2
      if (hasTouch) await page.touchscreen.tap(x, y)
      else await page.mouse.click(x, y)
      await expect(veryWell).toBeChecked()
    }
    if (value === 'checkbox') await answer.check()
    else await answer.fill(value)
    await activate(dialog.getByRole('button', { name: 'Complete', exact: true }))
    await activate(page.getByRole('dialog', { name: 'Complete form?' }).getByRole('button', { name: 'Confirm', exact: true }))
    const saved = page.getByRole('button', { name: `${name} — Filled`, exact: true })
    await Promise.all([
      expect(dialog).toHaveCount(0),
      expect(saved).toHaveClass(/is-filled/),
      expect(saved).toBeFocused(),
    ])
    if (index === 0) await saved.click()
    else await page.keyboard.press('Enter')
    await expect(dialog.getByText('Completed', { exact: true })).toBeVisible()
    await expect(answer).toHaveText(value === 'checkbox' ? '✓' : value)
    if (name === 'Lifestyle & Health History') await expect(veryWell).toBeChecked()
    await activate(dialog.getByRole('button', { name: 'Close dialog', exact: true }))
    await expect(dialog).toHaveCount(0)
  }
  await expect(page.getByText('11 of 11 filled', { exact: true })).toBeVisible()
  const after = JSON.parse(await page.evaluate(() => localStorage.getItem('fitfinity-m2-demo-db-v4')))
  const original = JSON.parse(before)
  expect(after.sessions).toEqual(original.sessions)
  expect(after.clients).toHaveLength(original.clients.length)
  await page.reload()
  await waitForPortal(page)
  await expect(page.locator('.assessment-card.is-filled')).toHaveCount(11)
})

test('blank saves and cancelled popup edits never make a form green', async ({ page }) => {
  await begin(page)
  await page.getByRole('button', { name: 'Static Balance — Not filled', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Static Balance', exact: true })
  await dialog.getByRole('button', { name: 'Complete', exact: true }).click()
  await expect(dialog.getByRole('alert')).toContainText('at least one answer')
  await dialog.getByLabel('Eyes open — trial 1 (seconds)', { exact: true }).fill('0')
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  const discard = page.getByRole('dialog', { name: 'Discard form changes?', exact: true })
  await discard.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(dialog.getByLabel('Eyes open — trial 1 (seconds)', { exact: true })).toHaveValue('0')
  await dialog.getByRole('button', { name: 'Close dialog', exact: true }).click()
  await discard.getByRole('button', { name: 'Discard Changes', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Static Balance — Not filled', exact: true })).toBeVisible()
})

test('couple assessment statuses and answers belong to the selected person', async ({ page }) => {
  await begin(page, true)
  const second = page.getByRole('button', { name: 'Complete 11 health forms for Assessment Person 2' })
  await second.click()
  const person = page.getByRole('combobox', { name: 'Select client' })
  await expect(person).toHaveValue('1')
  await expect(person.locator('option:checked')).toHaveText('Assessment Person 2')
  await expect(page.getByLabel('Assessment forms for Assessment Person 2')).toBeVisible()
  await person.selectOption({ label: 'Assessment Person 1' })
  await page.getByRole('button', { name: 'Single-Leg Assessment — Not filled', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Single-Leg Assessment', exact: true })
  await expect(dialog.getByRole('group', { name: 'Form details', exact: true })).toContainText('Assessment Person 1')
  await dialog.getByLabel('Front view: feet — compensation observed', { exact: true }).fill('First person observation')
  await dialog.getByRole('button', { name: 'Complete', exact: true }).click()
  await page.getByRole('dialog', { name: 'Complete form?' }).getByRole('button', { name: 'Confirm', exact: true }).click()
  await person.click()
  await page.getByRole('listbox').getByRole('option', { name: 'Assessment Person 2' }).click()
  await expect(person).toHaveValue('1')
  await expect(page.locator('.assessment-card.is-filled')).toHaveCount(0)
  await page.getByRole('button', { name: 'Single-Leg Assessment — Not filled', exact: true }).click()
  await expect(dialog.getByLabel('Front view: feet — compensation observed', { exact: true })).toHaveValue('')
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  await person.selectOption({ label: 'Assessment Person 1' })
  await page.getByRole('button', { name: 'Single-Leg Assessment — Filled', exact: true }).click()
  await expect(dialog.getByLabel('Front view: feet — compensation observed', { exact: true })).toHaveText('First person observation')
})

test('long health popup scrolls independently, keeps actions reachable and contains keyboard focus', async ({ page, hasTouch }) => {
  await begin(page)
  // Dismiss the creation banner before scrolling the form. During its exit
  // animation the button is still mounted but inert.
  const dismiss = page.getByRole('button', { name: 'Dismiss notification' })
  if (await dismiss.isVisible()) await dismiss.click()
  await expect(page.locator('.notification-region')).toHaveCount(0)
  const card = page.getByRole('button', { name: 'Lifestyle & Health History — Not filled', exact: true })
  await card.click()
  const dialog = page.getByRole('dialog', { name: 'Lifestyle & Health History', exact: true })
  await expect(page.locator('body')).toHaveCSS('position', 'fixed')
  await waitForDialogLayout(dialog)
  expect((await dialog.boundingBox()).width).toBeLessThanOrEqual(page.viewportSize().width)
  await expect(dialog.locator('.assessment-paper-page')).toHaveCount(4)
  await expect(dialog.getByRole('link', { name: /Open original PDF/ })).toHaveCount(0)
  await dialog.getByRole('region', { name: 'Paper page 1', exact: true }).focus()
  const details = dialog.getByLabel('Health details', { exact: true })
  await page.keyboard.press('Tab')
  await expect(details).toBeFocused()
  await expect(details).toBeInViewport()
  await page.keyboard.press('Tab')
  const firstChoice = dialog.getByRole('checkbox', { name: 'Current state of health — Very well', exact: true })
  await expect(firstChoice).toBeFocused()
  await expect(firstChoice).toBeInViewport()
  for (const section of await dialog.locator('.assessment-paper-pages > section').all()) {
    await section.scrollIntoViewIfNeeded()
    expect(await section.evaluate(element => element.scrollWidth - element.clientWidth)).toBe(0)
    expect(await dialog.evaluate(element => element.scrollWidth - element.clientWidth)).toBe(0)
  }
  await expect(dialog.getByRole('checkbox', { name: 'Asthma', exact: true })).not.toBeChecked()
  expect(await dialog.locator('.modal-body').evaluate(element => element.scrollHeight > element.clientHeight)).toBe(true)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
  await dialog.locator('.assessment-paper-pages > section').last().scrollIntoViewIfNeeded()
  expect(await dialog.evaluate(element => ({ left: element.scrollLeft, overflow: element.scrollWidth - element.clientWidth })))
    .toEqual({ left: 0, overflow: 0 })
  await expect(dialog.getByRole('button', { name: 'Close dialog', exact: true })).toBeInViewport()
  await expect(dialog.getByRole('button', { name: 'Complete', exact: true })).toBeInViewport()
  await dialog.getByRole('button', { name: 'Complete', exact: true }).focus()
  for (const name of ['Export this form', 'Import this form', 'Close dialog']) {
    await page.keyboard.press('Tab')
    await expect(dialog.getByRole('button', { name, exact: true })).toBeFocused()
  }
  const picker = page.waitForEvent('filechooser')
  const importing = dialog.getByRole('button', { name: 'Import this form' })
  if (hasTouch) await importing.tap()
  else await importing.click()
  await (await picker).setFiles([])
  await expect(importing).toBeEnabled()
  await checkProtectedDialog(page, hasTouch, dialog)
  await dialog.getByRole('button', { name: 'Close dialog' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(card).toBeFocused()
  await expect(page.locator('body')).not.toHaveCSS('position', 'fixed')
})

test('owner fills an unfilled form from View Client and saved answers survive reload as read-only', async ({ page }) => {
  await page.goto('/#/clients/c1')
  await waitForPortal(page)
  await openForms(page)
  const empty = page.getByRole('button', { name: 'Static Balance — Not filled', exact: true })
  await expect(empty).toBeEnabled()
  await empty.click()
  const dialog = page.getByRole('dialog', { name: 'Static Balance', exact: true })
  await dialog.getByLabel('Eyes open — trial 1 (seconds)', { exact: true }).fill('0')
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  await page.getByRole('dialog', { name: 'Discard form changes?', exact: true }).getByRole('button', { name: 'Discard Changes', exact: true }).click()
  await expect(empty).toBeFocused()
  await empty.click()
  await expect(dialog.getByLabel('Eyes open — trial 1 (seconds)', { exact: true })).toHaveValue('')
  await dialog.getByLabel('Eyes open — trial 1 (seconds)', { exact: true }).fill('0')
  await dialog.getByRole('button', { name: 'Complete', exact: true }).click()
  await page.getByRole('dialog', { name: 'Complete form?' }).getByRole('button', { name: 'Confirm', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  const filled = page.getByRole('button', { name: 'Static Balance — Filled', exact: true })
  await expect(filled).toHaveClass(/is-filled/)
  await expect(filled).toBeFocused()
  await page.reload()
  await waitForPortal(page)
  await filled.click()
  await expect(dialog.getByLabel('Eyes open — trial 1 (seconds)', { exact: true })).toHaveText('0')
  await expect(dialog.locator('input:not([type=file]), textarea, select')).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: 'Import this form' })).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Export this form' })).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Edit', exact: true })).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Complete', exact: true })).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Close dialog', exact: true }).click()
  await expect(filled).toBeFocused()
})
