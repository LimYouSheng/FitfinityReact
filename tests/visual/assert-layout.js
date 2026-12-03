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
      if (!node.textContent.trim() || node.parentElement.closest('.visually-hidden,.loading-status-text')) continue
      const range = document.createRange(); range.selectNodeContents(node)
      if ([...range.getClientRects()].some(rect => rect.left < bounds.left - 1 || rect.right > bounds.right + 1)) failures.push(node.textContent)
    }
    return failures
  }))
  expect(overflow, 'Button text must fit before a reference can be captured').toEqual([])
}
