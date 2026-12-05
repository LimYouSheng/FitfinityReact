import { expect } from '@playwright/test'

export async function assertLayout(page) {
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
  const wrongHeight = await page.locator('[data-action-size]:visible').evaluateAll(nodes => nodes.filter(node => Math.abs(node.getBoundingClientRect().height - 32) > .1).map(node => ({ label: node.textContent, height: node.getBoundingClientRect().height })))
  expect(wrongHeight, 'Every ordinary action uses the approved 32px height').toEqual([])
  const expectedWidths = { form: 80, section: 84, creation: 127, package: 152, schedule: 121, plan: 103, video: 116, assessment: 140, report: 132, message: 115, remuneration: 109, email: 121, recovery: 116, pagination: 73 }
  const wrongWidths = await page.locator('[data-action-size]:visible').evaluateAll((nodes, widths) => nodes.flatMap(node => {
    if (node.matches('.action-icon,.compact-view') || node.closest('.exercise-video-choices')) return []
    const expected = widths[node.dataset.actionSize]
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
      return { width:rect.width, gap:parseFloat(style.columnGap), controls, bodyBottom:body.bottom }
    })
    expect(layout.controls).toHaveLength(2)
    for (const control of layout.controls) {
      expect(Math.abs(control.width - (layout.width - layout.gap) / 2), 'Record and Attach each fill half the available row').toBeLessThan(.1)
      expect(control.bottom, 'Video choices remain above the modal body divider').toBeLessThanOrEqual(layout.bodyBottom - 8)
    }
    await choices.evaluate((group, scroll) => { group.closest('.modal-body').scrollTop = scroll }, originalScroll)
  }
  const confirmation = page.locator('.modal-action-group:visible')
  for (const group of await confirmation.all()) {
    const widths = await group.locator('button').evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().width))
    if (widths.length > 1) expect(Math.abs(widths[0] - widths[1]), 'Confirmation actions have equal widths').toBeLessThan(.1)
  }
}
