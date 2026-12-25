import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { chooseVideo } from './video-picker.js'
import { assertLayout } from './assert-layout.js'

// Production dialog; only browser conversion and request outcomes are controlled.
const states=['empty','cancelled','metadata','preparing','saving','complete','saved','readonly','loading','unavailable','metadata-error','too-long','original','oversized','save-error','uncertain','checking','resumable','resuming','remove','removing','remove-error','playback-error']
for (const state of states) test(`video ${state}`, async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-03T10:00:00Z'))
  await page.goto('/tests/visual/video.fixture.html?state='+state)
  const dialog=page.getByRole('dialog')
  await dialog.waitFor()
  if(['metadata','preparing','saving','complete','metadata-error','too-long','original','oversized','save-error','uncertain','checking','resumable','resuming'].includes(state)) {
   const file = { name: 'recording.webm', mimeType: 'video/webm', buffer: state === 'oversized' ? Buffer.alloc(11 * 1024 * 1024) : readFileSync('tests/fixtures/silent-one-second.webm') }
   const input = page.getByLabel('Attach video for Dumbbell Row', { exact: true })
   if (state === 'saving') await chooseVideo(page, file)
   else await input.setInputFiles(file)
   const expected={'metadata':/Reading video details/,'preparing':/Preparing silent video/,'saving':/Saving video/,'complete':/Video saved/,'metadata-error':/retry reading this unsaved recording/,'too-long':/Video must be 1 minute or shorter/,'original':/with any audio and no added captions/,'oversized':/10 MB/,'save-error':/prepared recording couldn’t be saved/,'uncertain':/Save not confirmed/,'checking':/Saving video/,'resumable':/Save not confirmed/,'resuming':/Save not confirmed/}[state]
   await page.getByText(expected).first().waitFor()
  }
  if (state === 'cancelled') {
    await page.evaluate(() => {
      navigator.mediaDevices.getUserMedia = async () => {
        const canvas = document.createElement('canvas')
        canvas.width = 360
        canvas.height = 720
        const stream = canvas.captureStream(24)
        const context = canvas.getContext('2d')
        const paint = setInterval(() => {
          if (!stream.active) return clearInterval(paint)
          context.fillStyle = '#28738c'
          context.fillRect(0, 0, 360, 720)
        }, 40)
        return stream
      }
    })
    const record = dialog.getByRole('button', { name: /Record new video/ })
    await record.click()
    await expect(dialog.getByRole('button', { name: 'Start' })).toBeEnabled()
    await assertLayout(page)
    await expect(page).toHaveScreenshot('video-camera-ready.png', { fullPage: true })
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await expect(record).toBeVisible()
  }
  if (['resumable','resuming'].includes(state)) {
    await dialog.getByRole('button', { name: 'Save Video', exact: true }).click()
    if (state === 'resumable') await expect(page.getByRole('alert')).toContainText('recording change is still pending')
  }
  if (['metadata-error', 'original', 'oversized', 'uncertain', 'resumable'].includes(state)) {
    await expect(dialog.getByRole('button', { name: 'Save Video', exact: true })).toBeEnabled()
    await expect(dialog.getByRole('button', { name: 'Prepare Video', exact: true })).toHaveCount(0)
  }
  await expect(dialog.getByRole('button', { name: /check original|resume|retry/i })).toHaveCount(0)
  if(['remove','removing','remove-error'].includes(state)) {
   await page.getByRole('button',{name:'Remove saved video',exact:true}).click()
   if(state!=='remove') await page.getByRole('button',{name:'Remove Video',exact:true}).click()
  }
  if (['saving', 'checking', 'resuming'].includes(state)) {
    const action = dialog.getByRole('button', { name: 'Saving', exact: true })
    await expect(action).toBeDisabled()
    await expect(action.locator('.saving-spinner')).toBeVisible()
    const preview = dialog.locator('video')
    await expect(preview).toHaveJSProperty('controls', false)
    await expect(dialog.getByRole('button', { name: 'Play video' })).toHaveCount(0)
    await expect.poll(() => preview.evaluate(node => node.readyState)).toBeGreaterThanOrEqual(2)
  }
  if(['saved','readonly','remove-error','playback-error'].includes(state)) {
   await page.getByRole('button',{name:'Play video',exact:true}).waitFor()
   await page.locator('video').evaluate(video=>new Promise(resolve=>{if(video.readyState>=2)resolve();else video.addEventListener('loadeddata',resolve,{once:true})}))
  }
  if(state==='playback-error') { await page.locator('video').evaluate(video => video.dispatchEvent(new Event('error')));await page.getByRole('alert').waitFor() }
  if(state==='complete') await dialog.waitFor({state:'hidden'})
  if (['loading','unavailable'].includes(state)) {
    const preview = dialog.locator('.exercise-video-placeholder')
    const spinner = preview.locator('.resource-spinner .saving-spinner')
    await expect(spinner).toBeVisible()
    await expect(preview.locator('.resource-loading-bar')).toHaveCount(0)
    await expect(preview.getByRole('status')).toHaveText(state === 'loading' ? 'Loading saved video…' : 'Waiting for content…')
    expect(await spinner.boundingBox()).toMatchObject({ width: 30, height: 30 })
  }
  await expect(page.getByRole('button', { name: /export trace/i })).toHaveCount(0)
  if (['uncertain', 'save-error', 'remove-error', 'resumable'].includes(state)) {
    await expect(page.getByRole('alert')).toHaveCount(1)
    await expect(dialog.locator('.exercise-video-state')).toHaveCount(0)
  }
  await expect(dialog.getByRole('button', { name: 'Close', exact: true })).toHaveCount(0)
  if (['empty', 'cancelled', 'saved', 'readonly', 'loading', 'unavailable'].includes(state)) {
    await expect(dialog.getByRole('button', { name: 'Close dialog' })).toBeEnabled()
    await expect(dialog.locator('.modal-actions')).toHaveCount(0)
  }
  await assertLayout(page)
  await expect(page).toHaveScreenshot(`video-${state}.png`, { fullPage: true })
  if (await dialog.count()) {
    const body = dialog.locator('.modal-body')
    const geometry = await body.evaluate(node => ({ height: node.clientHeight, scroll: node.scrollHeight }))
    for (const control of await body.locator('button:visible,input:not([type="file"]):visible').all()) {
      await control.scrollIntoViewIfNeeded()
      expect(await control.evaluate(node => { const r = node.getBoundingClientRect(); return node.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) })).toBe(true)
    }
    if (geometry.scroll > geometry.height) {
      await body.evaluate(node => { node.scrollTop = node.scrollHeight })
      await expect(page).toHaveScreenshot(`video-${state}-lower.png`)
    }
  }
})
