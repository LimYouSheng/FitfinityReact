import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { installInstructions, watchInstallPrompt } from '../../app/installPrompt.js'
import InstallApp from './InstallApp.jsx'

let stop
beforeEach(() => { stop = watchInstallPrompt() })
afterEach(() => { cleanup(); stop(); vi.unstubAllGlobals() })
const install = () => screen.getByRole('button', { name: 'Install OneFitfinity' })

it('uses even an early native offer once and never submits credentials or reopens on dismissal', async () => {
  const prompt = vi.fn()
  const offer = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
    prompt, userChoice: Promise.resolve({ outcome: 'dismissed' }),
  })
  window.dispatchEvent(offer)
  expect(offer.defaultPrevented).toBe(true)
  const submit = vi.fn()
  render(<form onSubmit={submit}><InstallApp /></form>)
  expect(prompt).not.toHaveBeenCalled()
  fireEvent.click(install())
  fireEvent.click(install())
  expect(prompt).toHaveBeenCalledTimes(1)
  await waitFor(() => expect(install()).toBeEnabled())
  expect(screen.queryByRole('dialog')).toBeNull()
  fireEvent.click(install())
  expect(screen.getByRole('dialog')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Close dialog' }))
  expect(submit).not.toHaveBeenCalled()
  act(() => { window.dispatchEvent(new Event('appinstalled')) })
  expect(screen.queryByRole('button')).toBeNull()
})

it('hides the action when launched as a desktop app or installed iPad app', () => {
  vi.stubGlobal('matchMedia', query => ({ matches: query === '(display-mode: standalone)' }))
  render(<InstallApp />)
  expect(screen.queryByRole('button')).toBeNull()
  cleanup()
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  vi.stubGlobal('navigator', { standalone: true })
  render(<InstallApp />)
  expect(screen.queryByRole('button')).toBeNull()
})

it('shows help when the browser cannot open its native prompt', async () => {
  window.dispatchEvent(Object.assign(new Event('beforeinstallprompt'), { prompt: vi.fn().mockRejectedValue(new Error('expired')) }))
  render(<InstallApp />)
  fireEvent.click(install())
  expect(await screen.findByRole('dialog')).toBeVisible()
})

it.each([
  ['MacIntel', 0, 'Safari', 'File → Add to Dock'],
  ['MacIntel', 5, 'Safari', 'Add to Home Screen'],
  ['iPhone', 1, 'iPhone Mail', 'Open this page in Safari'],
  ['Win32', 0, 'Chrome/120 Edg/120', 'In Edge'],
  ['MacIntel', 0, 'Chrome/120', 'Install page as app'],
  ['Linux', 1, 'Android Chrome/120', 'Add to Home screen'],
])('explains manual installation on %s with %i touches and %s', (platform, maxTouchPoints, userAgent, expected) => {
  expect(installInstructions({ platform, maxTouchPoints, userAgent })).toContain(expected)
})
