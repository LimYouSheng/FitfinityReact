import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { useEffect, useState } from 'react'
import AppUpdateGate, { BeforeVerification } from './AppUpdateGate.jsx'
import { CHECK_APP_UPDATE } from '../app/appUpdates.js'
import { createApiClient } from '../services/apiClient.js'
import ConnectionIndicator from './ConnectionIndicator.jsx'
import { NotificationProvider } from './NotificationProvider.jsx'
import { ActionConfirmationProvider } from './ActionConfirmationProvider.jsx'
import { EditGuardProvider, useEditGuard } from './EditGuardProvider.jsx'

function Session({ prepare, edit }) {
  const [locked, setLocked] = useState(false)
  const { setActiveEdit } = useEditGuard()
  useEffect(() => { prepare(); setActiveEdit(edit) }, [edit, prepare, setActiveEdit])
  useEffect(() => {
    const lock = () => setLocked(true)
    window.addEventListener('lock-test', lock)
    return () => window.removeEventListener('lock-test', lock)
  }, [])
  return <>
    <div className="portal-shell" hidden={locked} aria-busy="false"><ConnectionIndicator offline={false} /><h1>Dashboard</h1></div>
    {locked && <BeforeVerification hasWorkspace><p>Verify account</p></BeforeVerification>}
  </>
}
function setup({ edit, waiting = false, firstInstall = false, slow, update } = {}) {
  const worker = Object.assign(new EventTarget(), { postMessage: vi.fn() })
  const active = firstInstall ? null : {}
  const reg = Object.assign(new EventTarget(), { scope: location.origin + '/', active, waiting: waiting ? worker : null, update: vi.fn(update ?? (() => Promise.resolve())) })
  const workers = Object.assign(new EventTarget(), { controller: active, register: vi.fn().mockResolvedValue(reg), getRegistration: vi.fn().mockReturnValue(slow ?? Promise.resolve(reg)) })
  vi.stubGlobal('navigator', { serviceWorker: workers, onLine: true })
  const reload = vi.fn(), prepare = vi.fn()
  const root = render(<NotificationProvider><ActionConfirmationProvider><EditGuardProvider>
    <AppUpdateGate enabled reload={reload}><Session prepare={prepare} edit={edit} /></AppUpdateGate>
  </EditGuardProvider></ActionConfirmationProvider></NotificationProvider>)
  const message = (type, data, source = worker) => act(() => {
    workers.dispatchEvent(Object.assign(new Event('message'), { source, data: { type, ...data } }))
  })
  const install = () => {
    reg.installing = worker
    fireEvent(reg, new Event('updatefound'))
  }
  const installed = () => {
    reg.waiting = worker
    reg.installing = null
    worker.state = 'installed'
    fireEvent(worker, new Event('statechange'))
  }
  const control = () => {
    workers.controller = worker
    fireEvent(workers, new Event('controllerchange'))
  }
  return { workers, worker, reg, reload, prepare, root, message, install, installed, control }
}
const reloadButton = () => screen.getByRole('button', { name: 'Update ready. Reload OneFitfinity' })
const lockAccount = () => fireEvent(window, new Event('lock-test'))
const resume = () => fireEvent(document, new Event('visibilitychange'))
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  history.replaceState(null, '', location.href)
})

it('switches the sole window before any old account read, then prepares once after reload', async () => {
  const { worker, root, prepare, reload, message, control } = setup({ waiting: true })
  await waitFor(() => expect(worker.postMessage).toHaveBeenCalledExactlyOnceWith({ type: 'FITFINITY_UPDATE_PROBE' }))
  expect(screen.getByText('Lifting the weights...')).toBeVisible()
  expect(prepare).not.toHaveBeenCalled()
  message('FITFINITY_UPDATE_READY')
  expect(worker.postMessage).toHaveBeenLastCalledWith({ type: 'FITFINITY_ACTIVATE_UPDATE' })
  control()
  control()
  await waitFor(() => expect(reload).toHaveBeenCalledOnce())
  expect(prepare).not.toHaveBeenCalled()
  root.unmount()
  history.replaceState({ fitfinityUpdate: true }, '', location.href)
  const next = setup({ waiting: true })
  await screen.findByText('Dashboard')
  expect(next.prepare).toHaveBeenCalledOnce()
  expect(next.worker.postMessage).not.toHaveBeenCalled()
  next.root.unmount()
  history.replaceState(null, '', location.href)

  // Newly discovered version, including progress, must also precede account preparation.
  let checked
  const cold = setup({ update: () => new Promise(resolve => { checked = resolve }) })
  await waitFor(() => expect(cold.reg.update).toHaveBeenCalledOnce())
  expect(cold.prepare).not.toHaveBeenCalled()
  cold.install()
  await act(async () => checked())
  cold.message('FITFINITY_UPDATE_PROGRESS', { completed: 1, total: 2 })
  expect(cold.prepare).not.toHaveBeenCalled()
  cold.installed()
  expect(cold.worker.postMessage).toHaveBeenCalledExactlyOnceWith({ type: 'FITFINITY_UPDATE_PROBE' })
  cold.message('FITFINITY_UPDATE_READY')
  cold.control()
  await waitFor(() => expect(cold.reload).toHaveBeenCalledOnce())
  expect(cold.prepare).not.toHaveBeenCalled()
})

it('keeps the same screen during slow and failed silent checks and throttles foreground checks', async () => {
  let reject
  const { reg, prepare, worker, install, installed, message, control, reload } = setup()
  const page = await screen.findByText('Dashboard')
  reg.update.mockClear().mockImplementation(() => new Promise((_, fail) => { reject = fail }))
  const clock = vi.spyOn(performance, 'now').mockReturnValue(performance.now() + 3600001)
  const changes = []
  const observer = new MutationObserver(events => changes.push(...events))
  observer.observe(document.body, { childList: true, attributes: true, subtree: true })
  resume()
  resume()
  await act(async () => reject(new Error('Offline')))
  resume()
  expect(screen.getByText('Dashboard')).toBe(page)
  expect(prepare).toHaveBeenCalledOnce()
  expect(reg.update).toHaveBeenCalledOnce()
  expect(changes).toEqual([])
  observer.disconnect()
  clock.mockRestore()

  // A lock while hidden must wait for foreground, bypass the hourly throttle and activate safely.
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
  lockAccount()
  expect(page).not.toBeVisible()
  expect(screen.queryByText('Verify account')).toBeNull()
  expect(reg.update).toHaveBeenCalledOnce()
  let checked
  reg.update.mockImplementationOnce(() => new Promise(resolve => { checked = resolve }))
  hidden.mockReturnValue(false)
  resume()
  hidden.mockRestore()
  expect(reg.update).toHaveBeenCalledTimes(2)
  install()
  await act(async () => checked())
  message('FITFINITY_UPDATE_PROGRESS', { completed: 1, total: 2 })
  installed()
  expect(worker.postMessage).toHaveBeenCalledExactlyOnceWith({ type: 'FITFINITY_UPDATE_PROBE' })
  message('FITFINITY_UPDATE_READY')
  expect(worker.postMessage).toHaveBeenLastCalledWith({ type: 'FITFINITY_ACTIVATE_UPDATE' })
  control()
  await waitFor(() => expect(reload).toHaveBeenCalledOnce())
  expect(prepare).toHaveBeenCalledOnce()
  expect(screen.queryByText('Verify account')).toBeNull()
})

it('reports actual files, then waits for Reload, ignores foreign messages and reloads once', async () => {
  const { install, installed, prepare, message, worker, control, reload } = setup()
  const page = await screen.findByText('Dashboard')
  install()
  message('FITFINITY_UPDATE_PROGRESS', { completed: 1, total: 5 }, {})
  message('FITFINITY_UPDATE_PROGRESS', { completed: 6, total: 5 })
  expect(screen.queryByRole('progressbar')).toBeNull()
  message('FITFINITY_UPDATE_PROGRESS', { completed: 2, total: 5 })
  expect(screen.getByRole('progressbar')).toHaveAttribute('value', '2')
  message('FITFINITY_UPDATE_PROGRESS', { completed: 5, total: 5 })
  expect(screen.queryByRole('button')).toBeNull()
  installed()
  resume()
  expect(screen.queryByRole('progressbar')).toBeNull()
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByText('Dashboard')).toBe(page)
  expect(worker.postMessage).not.toHaveBeenCalled()
  fireEvent.click(reloadButton())
  fireEvent.click(reloadButton())
  message('FITFINITY_UPDATE_READY', {}, {})
  expect(worker.postMessage).toHaveBeenCalledOnce()
  message('FITFINITY_UPDATE_READY')
  expect(screen.getByText('Lifting the weights...')).toBeVisible()
  control()
  await waitFor(() => expect(reload).toHaveBeenCalledOnce())
  expect(prepare).toHaveBeenCalledOnce()
})

it.each(['Owner details', 'Session recording'])('preserves %s on an attempted reload', async edit => {
  const { installed, install, worker } = setup({ edit })
  await screen.findByText('Dashboard')
  install()
  installed()
  fireEvent.click(reloadButton())
  expect(screen.getByText('Finish your current task before reloading OneFitfinity.')).toBeVisible()
  expect(worker.postMessage).not.toHaveBeenCalled()
  lockAccount()
  expect(await screen.findByText('Verify account')).toBeVisible()
  expect(worker.postMessage).not.toHaveBeenCalled()
})

it('rechecks a write that started between tapping Reload and receiving permission', async () => {
  const { installed, install, worker, message } = setup()
  await screen.findByText('Dashboard')
  install()
  installed()
  fireEvent.click(reloadButton())
  let release
  const api = createApiClient({ origin: 'https://example.test', fetchImpl: () => new Promise(resolve => { release = resolve }) })
  const pending = api.post('/api/clients', {})
  message('FITFINITY_UPDATE_READY')
  expect(worker.postMessage).toHaveBeenCalledOnce()
  release(Response.json({}))
  await pending
  fireEvent.click(reloadButton())
  message('FITFINITY_UPDATE_READY')
  expect(worker.postMessage).toHaveBeenLastCalledWith({ type: 'FITFINITY_ACTIVATE_UPDATE' })
})

it('ignores first installation and unsolicited controller changes', async () => {
  const { reg, control, worker, reload, workers } = setup({ firstInstall: true, waiting: true })
  await screen.findByText('Dashboard')
  expect(screen.queryByRole('button')).toBeNull()
  reg.active = worker
  control()
  resume()
  expect(workers.register).toHaveBeenCalledOnce()
  expect(worker.postMessage).not.toHaveBeenCalled()
  expect(reload).not.toHaveBeenCalled()
})

it('retains the current app on a blocked update without reloading after a late controller event', async () => {
  const { message, worker, reload, control } = setup({ waiting: true })
  await waitFor(() => expect(worker.postMessage).toHaveBeenCalledOnce())
  message('FITFINITY_UPDATE_BLOCKED')
  await screen.findByText('Dashboard')
  expect(reloadButton()).toBeEnabled()
  control()
  expect(reload).not.toHaveBeenCalled()
})

it('answers a manual check during an automatic check with one request and an inline spinner', async () => {
  let finish
  const { reg } = setup()
  await screen.findByText('Dashboard')
  reg.update.mockClear().mockImplementation(() => new Promise(resolve => { finish = resolve }))
  const clock = vi.spyOn(performance, 'now').mockReturnValue(performance.now() + 3600001)
  resume()
  clock.mockRestore()
  fireEvent(window, new Event(CHECK_APP_UPDATE))
  expect(screen.getByText('Checking').querySelector('.saving-spinner')).toBeVisible()
  await act(async () => finish())
  expect(screen.getByText('You’re using the latest version of OneFitfinity.')).toBeVisible()
  expect(reg.update).toHaveBeenCalledOnce()
})

it('failed installation clears progress without activation', async () => {
  const { install, worker, message } = setup()
  await screen.findByText('Dashboard')
  install()
  message('FITFINITY_UPDATE_PROGRESS', { completed: 2, total: 5 })
  worker.state = 'redundant'
  fireEvent(worker, new Event('statechange'))
  expect(screen.queryByRole('progressbar')).toBeNull()
  expect(screen.queryByRole('button')).toBeNull()
  expect(worker.postMessage).not.toHaveBeenCalled()
})

it('a stalled local registration cannot hold up login', async () => {
  vi.useFakeTimers()
  const { prepare, root } = setup({ slow: new Promise(() => {}) })
  await act(async () => vi.advanceTimersByTimeAsync(501))
  expect(prepare).toHaveBeenCalledOnce()
  root.unmount()
  let resolveCheck
  const slow = setup({ update: () => new Promise(resolve => { resolveCheck = resolve }) })
  await act(async () => vi.advanceTimersByTimeAsync(15001))
  expect(slow.prepare).toHaveBeenCalledOnce()
  slow.install()
  slow.installed()
  await act(async () => resolveCheck())
  expect(slow.worker.postMessage).not.toHaveBeenCalled()
  expect(reloadButton()).toBeEnabled()
  slow.root.unmount()

  const failed = setup({ update: () => Promise.reject(new Error('Offline')) })
  await act(async () => vi.advanceTimersByTimeAsync(0))
  expect(failed.prepare).toHaveBeenCalledOnce()
  lockAccount()
  await act(async () => vi.advanceTimersByTimeAsync(0))
  expect(failed.reg.update).toHaveBeenCalledTimes(2)
  expect(screen.getByText('Verify account')).toBeVisible()
  expect(failed.reload).not.toHaveBeenCalled()
})

it('an activation timeout restores access and late worker events cannot restart the page', async () => {
  vi.useFakeTimers()
  const { prepare, reload, message, control } = setup({ waiting: true })
  await act(async () => vi.advanceTimersByTimeAsync(0))
  message('FITFINITY_UPDATE_READY')
  await act(async () => vi.advanceTimersByTimeAsync(4001))
  expect(prepare).toHaveBeenCalledOnce()
  control()
  expect(reload).not.toHaveBeenCalled()
})
