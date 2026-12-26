import { chooseVideo } from '../video-picker.js'
import { expect } from '@playwright/test'
import { assertAttendanceReceipt, dismissOwnConfirmation } from '../assert-layout.js'
import { drawSignature } from '../../drawSignature.js'

export async function session({ id, page, time, open, click, button, session }) {
  if (id < 70) {
    await time('17:00')
    session.exercisePlan = session.exercisePlan.slice(0, 1)
  }
  if (id === 77) {
    attachVideo(session)
    await page.goto('/tests/visual/oracle/portal.html?state=108')
    const recording = session.exercisePlan[0]
    recording.video.id = await page.evaluate(async ({ exerciseId, expiresAt }) => {
      const { saveExerciseVideoBlob } = await import('/src/services/exerciseVideoStore.js')
      const clip = await (await fetch('/tests/fixtures/silent-one-second.webm')).blob()
      return saveExerciseVideoBlob('s1', exerciseId, clip, { expiresAt })
    }, { exerciseId: recording.id, expiresAt: recording.video.expiresAt })
  }
  await open('sessions/s1')
  if (id === 62) return expect(page.locator('.client-summary-copy')).toContainText('Planned exercises (1).')
  if (id === 63) {
    await click('Postpone')
    const dialog = page.getByRole('dialog', { name: 'Postpone this session?' })
    await expect(dialog).toBeVisible()
    for (const name of ['Cancel', 'Confirm']) {
      const action = dialog.getByRole('button', { name, exact: true })
      await expect(action).toHaveCSS('height', '32px')
    }
    return
  }
  if (id === 77 || id === 78) {
    await click('Export Summary')
    await expect(button(id === 77 ? 'Download ZIP' : 'Download PDF')).toBeEnabled()
    return
  }
  const target = ({ 64: '.session-overview-panel', 65: '.session-outcome-panel', 66: '.client-summary-panel' })[id] ?? '.exercise-plan-panel'
  await page.locator(target).locator('button[data-action-size=edit]').first().click()
  if (id === 68) {
    await click('Add Exercise')
    await page.locator('.exercise-picker-trigger').last().click()
    await expect(page.locator('.exercise-picker-menu')).toBeVisible()
  }
  if (id === 69) {
    await click('Previous Plan')
    await expect(page.locator('.modal-card ol')).toBeVisible()
  }
}

function attachVideo(session) {
  Object.assign(session.exercisePlan[0], { videoAttached: true, video: { expiresAt: '2026-09-09T11:30:00Z' } })
}

export async function video(ui) {
  const { id, page, fixture, open, field, button, click } = ui
  if (id === 77) return session(ui)
  if (id === 70) {
    attachVideo(ui.session)
    await open('sessions/s1')
    await expect(page.locator('.exercise-video-saved-badge').first()).toBeVisible()
    return
  }
  const state = ({ 74: 'saving', 75: 'saved', 76: 'remove', 186: 'save-error' })[id] ?? 'empty'
  await fixture('video', state)
  await expect(page.getByRole('dialog')).toBeVisible()
  if (id === 72 || id === 73) {
    await page.evaluate(() => {
      navigator.mediaDevices.getUserMedia = async () => {
        const canvas = document.createElement('canvas')
        canvas.width = 360
        canvas.height = 720
        const stream = canvas.captureStream(24)
        const context = canvas.getContext('2d')
        const paint = () => {
          if (!stream.active) return
          context.fillStyle = '#28738c'
          context.fillRect(0, 0, canvas.width, canvas.height)
          requestAnimationFrame(paint)
        }
        paint()
        return stream
      }
    })
    await page.getByRole('button', { name: /Record new video/ }).click()
    await expect(button('Start')).toBeEnabled()
    if (id === 73) {
      await page.clock.pauseAt(new Date('2026-09-02T18:00:00+08:00'))
      await click('Start')
      await expect(page.getByRole('timer')).toHaveText('Recording · 0:00 / 1:00')
      await expect(button('Stop')).toBeEnabled()
    }
  }
  if (id === 74 || id === 186) {
    const file = 'tests/fixtures/silent-one-second.webm'
    if (id === 74) await chooseVideo(page, file)
    else await field('Attach video for Dumbbell Row').setInputFiles(file)
    await expect(page.getByText(id === 74 ? /Saving video/ : /prepared recording couldn’t be saved/).first()).toBeVisible()
  }
  if (id === 75 || id === 76) await expect(button('Play video')).toBeVisible()
  if (id >= 72) await expect.poll(() => page.locator('video').first().evaluate(media => media.readyState)).toBeGreaterThanOrEqual(2)
  if (id === 76) await click('Remove saved video')
}

export async function signing({ id, page, session, open, click, button, field, time }) {
  const absent = [219, 222, 236, 237, 238, 243, 244, 245, 255].includes(id)
  const followUp = 'Check in with Amanda about her next booking.'
  if (absent) session.outcome.trainerComments = followUp
  session.exercisePlan = absent ? [] : session.exercisePlan.slice(0, 1)
  if (id === 215) await time('17:59')
  await open('sessions/s1', 'u-marcus')
  const panel = page.locator('.session-acknowledgement-panel')
  await expect(panel).toBeVisible()
  if (id === 215) return expect(button('Client Sign')).toBeDisabled()
  if (id === 216) return expect(button('Trainer Sign')).toBeEnabled()
  if (!absent) {
    await time('19:01')
    await click('Client Sign')
    if (id === 213) return expect(page.getByRole('img', { name: 'Draw client signature' })).toBeVisible()
    await drawSignature(page)
    await click('Save Signature')
    await expect(button('View Client Signature')).toBeVisible()
    if (id === 217) return
    await click('Dismiss notification')
  }
  await time('19:02')
  await click('Trainer Sign')
  await drawSignature(page, 'Draw trainer signature')
  if (absent) await field('Record late / no-show instead').check()
  if (id === 253 || id === 255) return expect(button('Complete Session')).toBeEnabled()
  await click('Complete Session')
  const status = field('Session status summary')
  await expect(status).toHaveText(absent ? 'CompletedNo-show' : 'Completed')
  const overview = page.locator('.session-overview-panel')
  await expect(overview.getByRole('button', { name: /^(Edit|Postpone)$/ })).toHaveCount(0)
  const summary = page.locator('.client-summary-copy')
  if (absent) {
    await expect(page.locator('.exercise-plan-head')).toHaveText('Exercise Plan')
    await expect(page.getByText(/No exercise plan yet/)).toHaveCount(1)
    await expect(summary).toHaveText('Late / no-show. No exercises recorded as completed.')
    await expect(page.getByText(followUp, { exact: true })).toBeVisible()
  }
  if (!absent) await expect(summary).toContainText('Exercises completed (1).')
  await assertAttendanceReceipt(page, absent ? 'session_no_show' : 'session_completed')
  if (id === 218 || id === 219) return
  await dismissOwnConfirmation(page)
  if ([237, 238, 243, 244, 245].includes(id)) {
    await time('19:15')
    await click('Correct')
    if (id === 237) return expect(button('Save Signature')).toBeDisabled()
    await drawSignature(page)
    if (id === 243) return expect(button('Save Signature')).toBeEnabled()
    await click('Save Signature')
    await expect(status).toHaveText('Completed')
    await expect(summary).toContainText('Session duration: 60 minutes')
    await expect(summary).toContainText('No exercises recorded as completed.')
    await expect(page.getByText(followUp, { exact: true })).toBeVisible()
    await assertAttendanceReceipt(page, 'session_corrected')
    await dismissOwnConfirmation(page)
  }
  if ([220, 221, 222, 244, 245].includes(id)) {
    await click([220, 245].includes(id) ? 'View Client Signature' : 'View Trainer Signature')
    const dialog = page.getByRole('dialog', { name: 'View Signature' })
    await expect(dialog).toBeVisible()
    if (id === 244) await expect(dialog).toContainText('Corrected')
  }
}

export async function cover({ id, page, open, session, click }) {
  session.trainerId = 't6'
  const profile = id === 343
  if (id === 337) await open('sessions', 'u-marcus')
  if (id === 339) await open('dashboard/day/2026-09-02', 'u-aisha')
  if (id === 341) {
    await open('sessions/s1', 'u-marcus')
    await expect(page.getByRole('button', { name: /^(Edit|Postpone|Export Summary)$/ })).toHaveCount(0)
  }
  if (profile) {
    await open('sessions/s1', 'u-aisha')
    await click('View Client')
    await expect(page.getByRole('button', { name: 'Edit', exact: true })).toHaveCount(0)
  }
  const surface = id === 339 ? page.locator('.calendar-day-dialog') : page
  const help = surface.getByRole('button', { name: 'About session cover' })
  await expect(help).toHaveCount(1)
  await expect(help).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  const offset = await help.evaluate(node => {
    const marker = node.querySelector('svg').getBoundingClientRect()
    const anchor = node.parentElement
    return marker.bottom - 2 - anchor.getBoundingClientRect().bottom
  })
  expect(Math.abs(offset)).toBeLessThanOrEqual(1)
  if (id === 339 || profile) await checkCoverHelp({ page, id }, help)
}

export async function checkCoverHelp({ page, id }, help = page.getByRole('button', { name: 'About session cover' })) {
  const profile = id === 343
  const original = page.url()
  const touch = await page.evaluate(() => navigator.maxTouchPoints > 0)
  if (touch) await help.tap()
  else await help.hover()
  const popup = page.getByRole('tooltip')
  await expect(popup).toContainText(profile
    ? 'Cover lets you view this profile until your last cover session is completed, cancelled or reassigned.'
    : 'The covering Trainer runs this session. The package Trainer can view it but can’t edit it.')
  await expect(page).toHaveURL(original)
  if (id === 337 || id === 341) {
    if (touch) {
      const row = id === 337 ? '.session-list-row' : '.session-overview-item'
      // A tap on the surrounding link dismisses help without opening its destination.
      const bounds = await page.locator(row).filter({ has: help }).boundingBox()
      await page.touchscreen.tap(bounds.x + 10, bounds.y + 10)
    } else await page.mouse.move(1, 1)
    await expect(popup).toHaveCount(0)
    await expect(page).toHaveURL(original)
  }
}
