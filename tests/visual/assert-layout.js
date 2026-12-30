import { expect } from '@playwright/test'

export async function dismissInboxAlert(page) {
  const banner = page.locator('.notification-info')
  await expect(banner.getByRole('status')).toHaveText('New message received.')
  await expect(banner.getByRole('button', { name: 'View message' })).toBeEnabled()
  await banner.getByRole('button', { name: 'Dismiss notification' }).click()
  await expect(page.locator('.notification-banner')).toHaveCount(0)
}

export async function assertAttendanceReceipt(page, kind) {
  const notices = await page.evaluate(kind => {
    const db = JSON.parse(localStorage.getItem('fitfinity-m2-demo-db-v4'))
    return db.messages.filter(message => message.sessionId === 's1' && message.kind === kind)
  }, kind)
  expect(notices).toHaveLength(1)
  expect(notices[0]).toMatchObject({ recipientRole: 'owner', recipientTrainerId: 't1' })
  expect(notices[0].readBy).toEqual({ 'u-marcus': { readAt: notices[0].createdAt } })
}

export async function dismissOwnConfirmation(page) {
  const banner = page.locator('.notification-success')
  await expect(banner).toBeVisible()
  await banner.getByRole('button', { name: 'Dismiss notification' }).click()
  await expect(page.locator('.notification-banner')).toHaveCount(0)
}

export async function assertProgressReady(page) {
  await expect(page.getByRole('heading', { name: 'Past Progress', exact: true })).toBeVisible()
  await expect(page.getByLabel('Exercise progress', { exact: true })).toContainText('Goblet Squat')
  // A failed PDF also enables Share for another attempt. Verify preparation
  // finished without an error before capturing the loaded report.
  await expect(page.getByRole('button', { name: 'Share Progress Report PDF' })).toBeEnabled()
  await expect(page.locator('.strength-progress :is(.resource-loading, .resource-spinner)')).toHaveCount(0)
  await expect(page.locator('.notification-error')).toHaveCount(0)
}

async function assertSessionHeadings(page) {
  for (const grid of await page.locator('.session-overview-grid:visible').all()) {
    const tops = await grid.locator('.session-fact-label').evaluateAll(labels =>
      labels.map(label => label.getBoundingClientRect().top))
    expect(tops).toHaveLength(4)
    if (page.viewportSize().width <= 550) {
      expect(tops[1]).toBeGreaterThan(tops[0])
      expect(tops[2]).toBeGreaterThan(tops[1])
      const widths = await grid.locator('.session-overview-item').evaluateAll(items => items.map(item => item.clientWidth))
      expect(widths[0]).toBe(widths[1])
      expect(widths[0]).toBeGreaterThan(widths[2] * 1.8)
    } else expect(tops[0], 'Client and Trainer headings').toBe(tops[1])
    expect(tops[2], 'Date & time and Package details headings').toBe(tops[3])
  }
}

async function assertRecordLinks(page) {
  const brokenLinks = await page.locator('button.action-icon[aria-label^="View"]:visible').evaluateAll(buttons => buttons.filter(button => {
    const { width, height } = button.getBoundingClientRect()
    const style = getComputedStyle(button)
    return !button.querySelector('svg[aria-hidden="true"] path[d="m9 6 6 6-6 6"]') ||
      width !== 32 || height !== 32 || style.borderWidth !== '0px' || style.backgroundColor !== 'rgba(0, 0, 0, 0)'
  }).map(button => button.getAttribute('aria-label')))
  expect(brokenLinks, 'Row links use a borderless chevron with the full tap area').toEqual([])
}

async function assertSquareSections(page) {
  const rounded = await page.locator('.modal-card,.profile-popover,.field-popover,.search-suggestions,.profile-menu .profile-tabs,.panel,.profile-identity-card,.session-overview-grid,.assessment-card,.assessment-paper-scroll,.exercise-display-list,.message-title-row,.calendar-grid,.schedule-row').evaluateAll(nodes =>
    nodes.filter(node => getComputedStyle(node).borderRadius !== '0px').map(node => node.className))
  expect(rounded, 'Section containers have square corners').toEqual([])
}

export async function assertPopupHeader(page) {
  const gaps = await page.locator('.modal-card:not(.assessment-dialog) > .modal-actions:visible').evaluateAll(footers => footers.flatMap(footer => {
    const buttons = [...footer.querySelectorAll('.modal-action-group > button')]
    if (buttons.length !== 2 || buttons.some(button => button.dataset.actionSize !== 'confirmation')) return []
    const [left, right] = buttons.map(button => button.getBoundingClientRect()).sort((a, b) => a.left - b.left)
    const style = getComputedStyle(footer), frame = footer.getBoundingClientRect()
    const measurements = [left.left - frame.left - parseFloat(style.paddingLeft),
      frame.right - right.right - parseFloat(style.paddingRight), left.width - right.width,
      right.left - left.right - 8, left.y - right.y, left.height - right.height]
    return measurements.every(delta => Math.abs(delta) < .1) ? [] : [measurements]
  }))
  expect(gaps, 'Paired confirmation buttons share the entire padded footer with one 8px gap').toEqual([])
  const errors = await page.locator('.modal-head:visible').evaluateAll(headers => headers.flatMap(header => {
    const button = header.querySelector(':scope > button.icon-button')
    if (!button) return ['Missing close button']
    const box = header.getBoundingClientRect(), close = button.getBoundingClientRect()
    const errors = []
    const phone = innerWidth <= 600
    const inset = phone ? 0 : 2
    const size = phone ? 48 : 40
    if (close.top - box.top !== inset || box.right - close.right !== inset || close.width !== size || close.height !== size) {
      errors.push('Misplaced or incorrectly sized close button')
    }
    const icon = button.querySelector('svg')?.getBoundingClientRect()
    if (!icon || Math.abs(box.right - icon.x - icon.width / 2 - 22) > .5 || Math.abs(icon.y + icon.height / 2 - box.top - 22) > .5) {
      errors.push('Close icon shifted within the header')
    }
    if (button.matches(':focus-visible')) {
      const style = getComputedStyle(button, phone ? '::after' : null)
      if (phone && (style.content === 'none' || style.inset !== '2px 2px 6px 6px')) errors.push('Misplaced close focus ring')
      if (style.outlineStyle !== 'solid' || style.outlineWidth !== '2px') errors.push('Missing keyboard focus ring')
      const ring = parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset)
      if (ring > Math.min(close.top - box.top, box.right - close.right)) errors.push('Clipped keyboard focus')
    }
    for (const item of header.children) {
      if (item !== button && item.getBoundingClientRect().right > close.left) errors.push('Header overlaps close button')
    }
    return errors
  }))
  expect(errors).toEqual([])
}

export async function assertLayout(page) {
  await assertPopupHeader(page)
  await assertSessionHeadings(page)
  await assertRecordLinks(page)
  await assertSquareSections(page)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
  const overflow = await page.locator('button:visible').evaluateAll(buttons => buttons.flatMap(button => {
    const bounds = button.getBoundingClientRect()
    const walker = document.createTreeWalker(button, NodeFilter.SHOW_TEXT)
    const failures = []
    if (!button.closest('[inert]') && (bounds.left < -1 || bounds.right > innerWidth + 1)) failures.push('Control outside viewport: ' + (button.getAttribute('aria-label') || button.textContent.trim()))
    while (walker.nextNode()) {
      const node = walker.currentNode
      if (!node.textContent.trim() || node.parentElement.closest('.visually-hidden,.loading-status-text,.message-count')) continue
      const range = document.createRange(); range.selectNodeContents(node)
      if ([...range.getClientRects()].some(rect => rect.left < bounds.left - 1 || rect.right > bounds.right + 1 || rect.top < bounds.top - 1 || rect.bottom > bounds.bottom + 1)) failures.push(node.textContent)
    }
    return failures
  }))
  expect(overflow, 'Button text must fit horizontally and vertically before capture').toEqual([])
  const wrongHeight = await page.locator('[data-action-size]:visible').evaluateAll(nodes => nodes.flatMap(node => {
    const mobile = innerWidth <= 699
    const expected = node.matches('.verification-card .primary-button') ? 44
      : node.closest('.exercise-video-choices, .session-export .modal-action-group') ? 38
      : node.closest('.assessment-dialog .modal-action-group') ? (innerWidth <= 520 ? 40 : 38)
      : node.closest('.create-card .onboarding-step-actions,.create-card .package-form>.inline-actions') ? (mobile ? 42 : 40)
      : node.closest('.detail-surface>.section-head .exercise-edit-actions') ? 34
      : node.querySelector('.new-object') || node.closest('.remuneration-actions') ? 36
      : mobile && node.closest('.modal-card:has(.danger-button) .modal-action-group') ? 40 : 32
    const height = node.getBoundingClientRect().height
    return Math.abs(height - expected) > .1 ? [{ label: node.textContent, height, expected }] : []
  }))
  expect(wrongHeight, 'Actions retain their approved height for the current layout').toEqual([])
  const expectedWidths = { form: 80, section: 84, creation: 127, package: 152, schedule: 121, plan: 103, video: 116, assessment: 140, report: 132, message: 115, remuneration: 109, recovery: 116, pagination: 73 }
  const wrongWidths = await page.locator('[data-action-size]:visible').evaluateAll((nodes, widths) => nodes.flatMap(node => {
    if (node.matches('.action-icon,.compact-view') || node.closest('.exercise-video-choices')) return []
    const group = node.parentElement
    const width = node.getBoundingClientRect().width
    if (node.matches('.exercise-plan-head [aria-label="Add Exercise"]')) {
      const save = group.querySelector('button:last-child').getBoundingClientRect()
      const add = node.getBoundingClientRect()
      return Math.abs(add.right - save.right) < .1 && add.top >= save.bottom && width >= 32 ? [] : [{ label: 'Add Exercise', width }]
    }
    if (innerWidth <= 430 && node.matches('.session-overview-panel.editing-section .inline-actions>button')) {
      return width === 64 ? [] : [{ label: node.textContent, width, expected: 64 }]
    }
    if (innerWidth <= 460 && node.matches('.exercise-plan-head .exercise-edit-actions [data-action-size=form]')) {
      const expected = innerWidth <= 383 ? Math.max(46, Math.min(55, innerWidth * .145)) : 56
      return Math.abs(width - expected) < .1 ? [] : [{ label: node.textContent, width, expected }]
    }
    const min = node.querySelector('.new-object') ? 116
      : node.matches('.exercise-plan-head>[aria-label="Previous Plan"]') ? 64
      : node.closest('.detail-surface>.section-head .exercise-edit-actions') ? (innerWidth <= 420 ? 54 : 64)
      : node.closest('.create-card .onboarding-step-actions,.create-card .package-form>.inline-actions') ? 108
      : node.closest('.assessment-dialog .modal-action-group') ? 88 : 0
    if (min) return width >= min && width <= group.clientWidth + .1 ? [] : [{ label: node.textContent, min, width }]
    if (node.matches('.remuneration-money-toggle')) return width === 32 ? [] : [{ label: 'Amounts', width }]
    if (node.closest('.session-export .modal-action-group') || (innerWidth <= 699 && node.closest('.modal-card:has(.danger-button) .modal-action-group'))) {
      const expected = (group.clientWidth - parseFloat(getComputedStyle(group).columnGap)) / 2
      return Math.abs(width - expected) <= .1 ? [] : [{ label: node.textContent, expected, width }]
    }
    if (group.matches('.calendar-modes')) {
      // A single segmented control shares one row with the period selector.
      const width = group.closest('.calendar-controls').getBoundingClientRect().width
      const expected = width <= 320 ? 54 : width <= 495 ? 63 : 80
      const actual = node.getBoundingClientRect().width
      return Math.abs(actual - expected) > .1 ? [{ label: node.textContent, expected, actual }] : []
    }
    const expected = node.dataset.actionSize === 'email'
      ? (group.childElementCount === 1 || group.clientWidth <= 245 ? group.clientWidth : (group.clientWidth - 8) / 2)
      : widths[node.dataset.actionSize]
    return expected && Math.abs(node.getBoundingClientRect().width - expected) > .1 ? [{ label: node.textContent, expected, actual: node.getBoundingClientRect().width }] : []
  }), expectedWidths)
  expect(wrongWidths, 'Semantic action groups retain their approved width').toEqual([])
  for (const choices of await page.locator('.exercise-video-choices:visible').all()) {
    const originalScroll = await choices.evaluate(group => group.closest('.modal-body').scrollTop)
    await choices.scrollIntoViewIfNeeded()
    const layout = await choices.evaluate(group => {
      const rect = group.getBoundingClientRect(), style = getComputedStyle(group)
      const controls = [...group.children].map(node => node.getBoundingClientRect().toJSON())
      const body = group.closest('.modal-body').getBoundingClientRect()
      return { width:rect.width - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight), gap:parseFloat(style.columnGap), controls, bodyBottom:body.bottom }
    })
    expect(layout.controls).toHaveLength(2)
    for (const control of layout.controls) {
      expect(Math.abs(control.width - (layout.width - layout.gap) / 2), 'Record and Attach each fill half the available row').toBeLessThan(.1)
      expect(control.bottom, 'Video choices remain above the modal body divider').toBeLessThanOrEqual(layout.bodyBottom - 8)
    }
    await choices.evaluate((group, scroll) => { group.closest('.modal-body').scrollTop = scroll }, originalScroll)
  }
  const profileActions = page.locator('.detail-surface > .section-head .exercise-edit-actions:visible')
  for (const group of await profileActions.all()) {
    const pair = group.locator('button[data-action-size="form"]:visible')
    const sizes = await pair.evaluateAll(nodes => nodes.map(node => {
      const { width, height } = node.getBoundingClientRect()
      return [width, height]
    }))
    if (sizes.length === 2) expect(sizes[0], 'Profile Cancel and Save keep matching dimensions').toEqual(sizes[1])
  }
  const confirmation = page.locator('.modal-action-group:visible')
  for (const group of await confirmation.all()) {
    const progress = group.locator('.dialog-action-progress:visible > *')
    for (const label of await progress.all()) {
      expect(await label.evaluate(node => {
        const button = node.closest('button').getBoundingClientRect()
        const text = node.getBoundingClientRect()
        return text.left >= button.left && text.right <= button.right
      }), 'The busy label and spinner fit inside their action').toBe(true)
    }
    const widths = await group.locator('button').evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().width))
    if (widths.length > 1) expect(Math.abs(widths[0] - widths[1]), 'Confirmation actions have equal widths').toBeLessThan(.1)
  }
}

/** Loading values must stay distinct and never cover another control. */
export async function assertLoadingLayout(page) {
  await assertSessionHeadings(page)
  await assertRecordLinks(page)
  await assertSquareSections(page)
  const collisions = await page.locator('.resource-loading-bar:visible').evaluateAll(bars => {
    const overlap = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > .5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > .5
    const label = node => node.closest('.resource-loading')?.textContent.trim() || node.getAttribute('aria-label') || node.textContent.trim()
    const controls = [...document.querySelectorAll('button,input,select,textarea')].filter(node => node.checkVisibility({ visibilityProperty: true, opacityProperty: true }))
    return bars.flatMap((bar, index) => {
      const bounds = bar.getBoundingClientRect()
      const neighbours = [...bars.slice(index + 1), ...controls.filter(control => !control.contains(bar) && !bar.closest('.pending-field')?.contains(control))]
      return neighbours.filter(node => overlap(bounds, node.getBoundingClientRect())).map(node => [label(bar), label(node)])
    })
  })
  expect(collisions, 'Shimmers must not overlap each other or neighbouring controls').toEqual([])
}
