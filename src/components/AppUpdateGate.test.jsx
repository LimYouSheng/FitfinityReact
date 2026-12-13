import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { useEffect } from 'react'
import AppUpdateGate from './AppUpdateGate.jsx'
import { CHECK_APP_UPDATE } from '../app/appUpdates.js'
import { createApiClient } from '../services/apiClient.js'
import ConnectionIndicator from './ConnectionIndicator.jsx'
import { NotificationProvider } from './NotificationProvider.jsx'
import { ActionConfirmationProvider } from './ActionConfirmationProvider.jsx'
import { EditGuardProvider, useEditGuard } from './EditGuardProvider.jsx'

function Session({ prepare, edit }) {
  const { setActiveEdit } = useEditGuard()
  useEffect(() => { prepare(); setActiveEdit(edit) }, [edit, prepare, setActiveEdit])
  return <div className="portal-shell" aria-busy="false"><ConnectionIndicator offline={false} /><h1>Dashboard</h1></div>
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
const reloadButton = () => screen.getByRole('button', { name: 'Update ready. Reload Fitfinity' })
const resume = () => fireEvent(document, new Event('visibilitychange'))
afterEach(() => {
  cleanup()
  vi.useRealTimers()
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
})

it('keeps the same screen during slow and failed silent checks and throttles foreground checks', async () => {
  let reject
  const { reg, prepare } = setup({ update: () => new Promise((_, fail) => { reject = fail }) })
  const page = await screen.findByText('Dashboard')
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
  expect(screen.getByText('Finish your current task before reloading Fitfinity.')).toBeVisible()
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
  const { reg } = setup({ update: () => new Promise(resolve => { finish = resolve }) })
  await screen.findByText('Dashboard')
  fireEvent(window, new Event(CHECK_APP_UPDATE))
  expect(screen.getByText('Checking').querySelector('.saving-spinner')).toBeVisible()
  await act(async () => finish())
  expect(screen.getByText('You’re using the latest version of Fitfinity.')).toBeVisible()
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
  const { prepare } = setup({ slow: new Promise(() => {}) })
  await act(async () => vi.advanceTimersByTimeAsync(501))
  expect(prepare).toHaveBeenCalledOnce()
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
