// Use the real picker so pointer focus settles before the upload disables Attach.
export async function chooseVideo(page, file) {
  const chooser = page.waitForEvent('filechooser')
  const attach = page.getByRole('dialog').locator('.exercise-video-file-action')
  if (await page.evaluate(() => navigator.maxTouchPoints > 0)) await attach.tap()
  else await attach.click()
  await (await chooser).setFiles(file)
}
