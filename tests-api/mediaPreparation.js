import { expect } from './fixtures.js'

// Processed clips save automatically; an unprocessed original still needs consent.
export async function finishPreparation(page) {
  const dialog = page.getByRole('dialog')
  const original = dialog.getByText(/with any audio and no added captions/)
  await expect.poll(async () => {
    if (!await dialog.count()) return true
    if (await original.isVisible()) return true
    return await dialog.getByRole('button', { name: 'Saving', exact: true }).isVisible() || await page.getByRole('alert').isVisible()
  }).toBe(true)
  if (await original.isVisible()) await dialog.getByRole('button', { name: 'Save Video', exact: true }).click()
}
