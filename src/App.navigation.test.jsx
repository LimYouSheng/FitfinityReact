import { webcrypto } from 'node:crypto'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import App from './App.jsx'
import { ActionConfirmationProvider } from './components/ActionConfirmationProvider.jsx'
import { EditGuardProvider } from './components/EditGuardProvider.jsx'
import { NotificationProvider, useNotifications } from './components/NotificationProvider.jsx'
import { mockDb } from './services/mockDb.js'
import { MOCK_SESSION_KEY } from './services/authService.js'
import { OWNER_NAV, TRAINER_NAV } from './app/constants.js'
import { withNavigationHistory } from './test/fixtures/navigation.js'

let notifications
function NotificationControls() { notifications = useNotifications(); return null }

const topbar = () => within(document.querySelector('.topbar'))
const click = name => fireEvent.click((['Back', 'Home', 'Open profile menu'].includes(name) ? topbar() : screen)
  .getByRole('button', { name, exact: true }))
const route = async path => waitFor(() => expect(location.hash).toBe(`#/${path}`))
const traverse = async direction => act(async () => { history.go(direction) })
function touch(type, x) {
  const point = { identifier: 1, clientX: x, clientY: 180 }
  fireEvent(document.querySelector('.portal-main'), Object.assign(new Event(type, { bubbles: true, cancelable: true }), {
    touches: type === 'touchend' ? [] : [point], changedTouches: [point],
  }))
}
const swipe = () => { touch('touchstart', 10); touch('touchmove', 160); touch('touchend', 180) }
async function show(path = 'dashboard', id = 'u-owner') {
  localStorage.setItem(MOCK_SESSION_KEY, JSON.stringify({ userId: id, expiresAt: Date.now() + 3600000 }))
  history.replaceState(null, '', `/#/${path}`)
  await act(async () => {
    render(<NotificationProvider><NotificationControls /><ActionConfirmationProvider><EditGuardProvider><App /></EditGuardProvider></ActionConfirmationProvider></NotificationProvider>)
  })
  await waitFor(() => expect(document.querySelector('.portal-shell')).toHaveAttribute('data-user-id', id))
}
function nav(item) {
  // Scope accessible-name work to the control's owner, not every calendar button.
  const navigation = within(screen.getByRole('navigation', { name: 'Portal navigation' }))
  if (item.group) {
    const group = navigation.getByRole('button', { name: `${item.group} section`, exact: true })
    if (group.getAttribute('aria-expanded') === 'false') fireEvent.click(group)
  }
  fireEvent.click(navigation.getByRole('button', { name: item.label, exact: true }))
}
beforeEach(() => {
  localStorage.clear(); mockDb.reset(); vi.stubGlobal('crypto', webcrypto)
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

it.each([
  ['dashboard', true, 1],
  ['dashboard', false, 0],
  ['clients', true, 0],
  ['dashboard/day/2026-09-02', true, 0],
])('only slides in a launch dashboard (%s, motion %s)', async (path, motion, count) => {
  vi.spyOn(await import('./services/mockDb.js'), 'delay').mockResolvedValue()
  vi.stubGlobal('matchMedia', query => ({
    matches: motion && query === '(prefers-reduced-motion: no-preference)',
    addEventListener() {}, removeEventListener() {},
  }))
  const animate = vi.fn()
  const original = Object.getOwnPropertyDescriptor(Element.prototype, 'animate')
  Object.defineProperty(Element.prototype, 'animate', { configurable: true, value: animate })
  try {
    await show(path)
    expect(animate).toHaveBeenCalledTimes(count)
    if (count) {
      const panel = animate.mock.contexts[0]
      expect(panel).toContainElement(screen.getByRole('heading', { name: 'Welcome back, Chau' }))
      expect(panel).not.toContainElement(document.querySelector('.topbar'))
      expect(animate.mock.calls[0][0]).toEqual([{ transform: 'translateX(100vw)' }, { transform: 'translateX(0)' }])
    }
    if (path.startsWith('dashboard/day/')) return
    await act(async () => { window.dispatchEvent(new Event('focus')) })
    if (path === 'dashboard') {
      nav(OWNER_NAV.find(item => item.key === 'clients'))
      await route('clients')
    }
    click('Home')
    await screen.findByRole('heading', { name: 'Welcome back, Chau' })
    expect(animate).toHaveBeenCalledTimes(count)
  } finally {
    if (original) Object.defineProperty(Element.prototype, 'animate', original)
    else delete Element.prototype.animate
  }
})

const mainRoutes = [['owner', 'u-owner', OWNER_NAV], ['trainer', 'u-marcus', TRAINER_NAV]]
  .flatMap(([role, id, items]) => items.filter(item => item.key !== 'dashboard').map(item => [role, item.key, id, item]))
it.each(mainRoutes)('supports %s %s Back and Forward including a revisited Dashboard', async (_, key, id, item) => {
  // Keep the real adapter/history; this matrix does not measure demo network delay.
  vi.spyOn(await import('./services/mockDb.js'), 'delay').mockResolvedValue()
  await show('dashboard', id)
  const at = async path => {
    await route(path)
    // A changed URL alone is not evidence that React consumed the traversal.
    const destination = path === 'dashboard' ? 'Dashboard' : item.label
    await waitFor(() => expect(document.querySelector('.sidebar .nav-link.active')).toHaveAttribute('aria-label', destination))
  }
  expect(topbar().queryByRole('button', { name: 'Back', exact: true })).not.toBeInTheDocument()
  nav(item); await at(key)
  expect(topbar().getByRole('button', { name: 'Back', exact: true })).toBeVisible()
  const depth = history.state.fitfinityDepth
  nav(item); expect(history.state.fitfinityDepth).toBe(depth)
  click('Back'); await at('dashboard')
  await traverse(1); await at(key)
  click('Home'); await at('dashboard')
  expect(topbar().getByRole('button', { name: 'Back', exact: true })).toBeVisible()
  click('Back'); await at(key)
  click('Back'); await at('dashboard')
})

it('restores a previous remuneration cycle, expanded groups and shown amounts through a session and native history', async () => {
  mockDb.mutate(withNavigationHistory)
  await show('remuneration')
  click('View pay cycle 2020-09')
  await route('remuneration/2020-09')
  click('Show remuneration amounts'); click('Ready 1 / 1')
  expect(screen.queryByLabelText('List pages')).toBeNull()
  click('View remuneration for Marcus Tan')
  await route('remuneration/2020-09/t1')
  expect(screen.queryByRole('button', { name: 'Back to Pay Cycle' })).not.toBeInTheDocument()
  expect(screen.queryByLabelText('List pages')).toBeNull()
  click('Completed 22 / 22')
  expect(document.querySelectorAll('.remuneration-session')).toHaveLength(22)
  const first = document.querySelector('.remuneration-session').dataset.sessionId
  const writes = vi.spyOn(history, 'replaceState')
  fireEvent.click(within(document.querySelector('.remuneration-session')).getByRole('button'))
  await screen.findByRole('heading', { name: 'Session Overview' })
  await traverse(-1); await route('remuneration/2020-09/t1')
  expect(screen.queryByLabelText('List pages')).toBeNull()
  expect(document.querySelector('.remuneration-session')).toHaveAttribute('data-session-id', first)
  expect(screen.getByRole('button', { name: 'Hide remuneration amounts' })).toBeVisible()
  await act(async () => { window.dispatchEvent(new Event('focus')) })
  await waitFor(() => expect(document.querySelector('.remuneration-session')).toHaveAttribute('data-session-id', first))
  click('Back'); await route('remuneration/2020-09')
  expect(document.querySelector('.remuneration-cycle-caption')).toHaveTextContent('16/08/2020 – 15/09/2020')
  expect(screen.queryByLabelText('List pages')).toBeNull()
  await traverse(1); await route('remuneration/2020-09/t1')
  expect(screen.queryByLabelText('List pages')).toBeNull()
  // A history transition should not trigger the former alternating pager loop.
  expect(writes.mock.calls.length).toBeLessThan(20)
})

it('returns from View All Renewals to the same calendar mode and period', async () => {
  await show()
  click('Calendar filters'); click('Monthly'); click('Next calendar period')
  const month = document.querySelector('.calendar-range option:checked').textContent
  click('View All Renewals'); await route('messages/renewals')
  click('Back'); await route('dashboard')
  if (screen.getByRole('button', { name: 'Calendar filters' }).getAttribute('aria-expanded') === 'false') click('Calendar filters')
  expect(screen.getByRole('button', { name: 'Monthly', exact: true })).toHaveAttribute('aria-pressed', 'true')
  expect(document.querySelector('.calendar-range option:checked')).toHaveTextContent(month)
})

it('provides a parent fallback for a directly opened trainer cycle and the password screen', async () => {
  mockDb.mutate(withNavigationHistory)
  await show('remuneration/2020-09/t1')
  click('Back'); await route('remuneration/2020-09')
  expect(document.querySelector('.remuneration-cycle-caption')).toHaveTextContent('16/08/2020 – 15/09/2020')
  click('Back'); await route('remuneration')
  click('Back'); await route('dashboard')
  click('Open profile menu')
  fireEvent.click(screen.getByRole('menuitem', { name: 'Change Password', exact: true }))
  await route('change-password')
  click('Back'); await route('dashboard')
  cleanup()
  await show('remuneration/2020-09/t1', 'u-marcus')
  click('Completed 22 / 22')
  expect(screen.getByLabelText('Cycle session breakdown')).toBeVisible()
  click('Back'); await route('remuneration')
  expect(screen.getByLabelText('Pay cycles')).toBeVisible()
})

it('retains a client swipe across a service refresh and restores the filtered client list', async () => {
  await show('clients')
  fireEvent.change(screen.getByLabelText('Search client'), { target: { value: 'Amanda' } })
  click('View Amanda Lim'); await route('clients/c1')
  touch('touchstart', 10)
  mockDb.mutate(db => { db.clients.find(item => item.id === 'c1').name = 'Amanda Refreshed' })
  await act(async () => { window.dispatchEvent(new Event('focus')) })
  await screen.findByRole('heading', { name: 'Amanda Refreshed' })
  touch('touchmove', 160); touch('touchend', 180)
  await route('clients')
  expect(screen.getByLabelText('Search client')).toHaveValue('Amanda')
})

it('guards an unsaved content swipe, retains the draft on Cancel and leaves exactly one entry on confirmation', async () => {
  await show('content')
  click('Add Content')
  await route('content/new')
  await waitFor(() => expect(screen.getByLabelText('Content title')).toBeEnabled())
  fireEvent.change(screen.getByLabelText('Content title'), { target: { value: 'Retain draft' } })
  swipe()
  await screen.findByRole('dialog', { name: 'Leave without saving?' })
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Stay', exact: true }))
  expect(screen.getByLabelText('Content title')).toHaveValue('Retain draft')
  expect(location.hash).toBe('#/content/new')
  swipe()
  await screen.findByRole('dialog', { name: 'Leave without saving?' })
  click('Leave'); await route('content')
  expect(history.state.fitfinityDepth).toBe(0)
})

it.each([
  ['content', 'Add Content'], ['packages', 'Add Package'], ['exercises', 'Add Exercise'],
])('returns the %s creation Cancel control through history without adding a new list entry', async (path, add) => {
  await show(path)
  click(add); await route(`${path}/new`)
  click('Cancel')
  if (screen.queryByRole('dialog', { name: 'Leave without saving?' })) click('Leave')
  await route(path)
  expect(history.state.fitfinityDepth).toBe(0)
})

it('retires page banners and late action results on navigation and session exit', async () => {
  await show('clients')
  let reject
  const operation = new Promise((_, no) => { reject = no })
  const pending = notifications.runAction(() => operation, null).catch(() => {})
  act(() => notifications.notify({ tone: 'error', message: 'Old trainer failure' }))
  expect(screen.getByRole('alert')).toHaveTextContent('Old trainer failure')
  click('Home')
  await route('dashboard')
  expect(screen.queryByText('Old trainer failure')).not.toBeInTheDocument()
  await act(async () => { reject(new Error('Late trainer failure')); await pending })
  expect(screen.queryByText('Late trainer failure')).not.toBeInTheDocument()
  act(() => notifications.notify({ tone: 'error', message: 'Session failure' }))
  act(() => window.dispatchEvent(new Event('fitfinity:session-ended')))
  expect(screen.queryByText('Session failure')).not.toBeInTheDocument()
})
