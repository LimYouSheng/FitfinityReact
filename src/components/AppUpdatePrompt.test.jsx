import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { useEffect } from 'react'
import AppUpdatePrompt, { CHECK_APP_UPDATE } from './AppUpdatePrompt.jsx'
import { ActionConfirmationProvider } from './ActionConfirmationProvider.jsx'
import { EditGuardProvider, useEditGuard } from './EditGuardProvider.jsx'

function Editing({ label }) { const { setActiveEdit } = useEditGuard(); useEffect(() => { setActiveEdit(label) }, [label, setActiveEdit]); return null }
function setup(edit = null, firstInstall = false) {
  vi.stubEnv('PROD', true)
  const waiting = { postMessage: vi.fn() }
  const active = firstInstall ? null : {}
  const registration = Object.assign(new EventTarget(), { active, waiting, update: vi.fn().mockResolvedValue(undefined) })
  const workers = Object.assign(new EventTarget(), { controller: active, register: vi.fn().mockResolvedValue(registration) })
  vi.stubGlobal('navigator', { serviceWorker: workers })
  const reload = vi.fn()
  render(<ActionConfirmationProvider><EditGuardProvider><Editing label={edit} /><AppUpdatePrompt reload={reload} /></EditGuardProvider></ActionConfirmationProvider>)
  return { workers, registration, waiting, reload }
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.unstubAllEnvs() })
it('offers an update without activation; Later keeps the existing app until explicit acceptance', async () => {
  const { waiting } = setup()
  await screen.findByRole('dialog', { name: 'Update available' })
  expect(waiting.postMessage).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Later' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  await act(async () => { window.dispatchEvent(new Event(CHECK_APP_UPDATE)) })
  fireEvent.click(await screen.findByRole('button', { name: 'Update now' }))
  expect(waiting.postMessage).toHaveBeenCalledExactlyOnceWith({ type: 'FITFINITY_ACTIVATE_UPDATE' })
  expect(screen.getByRole('dialog', { name: 'Updating Fitfinity' })).toBeVisible()
})
it.each(['Owner details', 'Session recording'])('protects %s from an update', async label => {
  const { waiting } = setup(label)
  await screen.findByRole('dialog', { name: 'Finish your changes first' })
  expect(screen.queryByRole('button', { name: 'Update now' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Back to edit' }))
  expect(waiting.postMessage).not.toHaveBeenCalled()
})
it('does not activate after checking fails', async () => {
  const { registration, waiting } = setup()
  await screen.findByRole('dialog', { name: 'Update available' })
  fireEvent.click(screen.getByRole('button', { name: 'Later' }))
  registration.waiting = null
  registration.update.mockRejectedValue(new Error('Offline'))
  await act(async () => { window.dispatchEvent(new Event(CHECK_APP_UPDATE)) })
  await waitFor(() => expect(screen.getByRole('dialog', { name: 'Update could not finish' })).toBeVisible())
  expect(waiting.postMessage).not.toHaveBeenCalled()
})

it('reloads once only after acceptance, never on unsolicited controller changes', async () => {
  const { workers, registration, waiting, reload } = setup(null, true)
  await waitFor(() => expect(registration.update).toHaveBeenCalledOnce())
  expect(screen.queryByRole('dialog')).toBeNull()
  registration.active = waiting; workers.controller = waiting
  await act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
  expect(screen.queryByRole('dialog')).toBeNull()
  registration.waiting = { postMessage: vi.fn() }
  await act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
  await screen.findByRole('dialog', { name: 'Update available' })
  act(() => { workers.dispatchEvent(new Event('controllerchange')) })
  expect(reload).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Update now' }))
  act(() => { workers.dispatchEvent(new Event('controllerchange')); workers.dispatchEvent(new Event('controllerchange')) })
  expect(reload).toHaveBeenCalledTimes(1)
})

it('answers a manual check that arrives during the automatic check without a second request', async () => {
  const { registration } = setup()
  registration.waiting = null
  let finish
  registration.update.mockImplementation(() => new Promise(resolve => { finish = resolve }))
  await waitFor(() => expect(registration.update).toHaveBeenCalledTimes(1))
  fireEvent(window, new Event(CHECK_APP_UPDATE))
  expect(screen.getByRole('dialog', { name: 'Checking for updates' })).toBeVisible()
  await act(async () => finish())
  expect(screen.getByRole('dialog', { name: 'You are up to date' })).toBeVisible()
  expect(registration.update).toHaveBeenCalledTimes(1)
})
