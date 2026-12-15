import LoadingIndicator from './LoadingIndicator.jsx'
import { act, cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import AppShell from './AppShell.jsx'
import { ActionConfirmationProvider } from './ActionConfirmationProvider.jsx'
import { EditGuardProvider } from './EditGuardProvider.jsx'
import { seed } from '../data/seed.js'
import ConfirmDialog from './ConfirmDialog.jsx'

let media
beforeEach(() => {
  localStorage.removeItem('fitfinity.sidebar-collapsed')
  const listeners = new Set()
  media = {
    matches: false,
    addEventListener: (_type, listener) => listeners.add(listener),
    removeEventListener: (_type, listener) => listeners.delete(listener),
    resize(matches) { this.matches = matches; listeners.forEach(listener => listener()) },
  }
  vi.stubGlobal('matchMedia', () => media)
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

function shell(overrides = {}) {
  const owner = seed.users.find(user => user.role === 'owner')
  return <ActionConfirmationProvider><EditGuardProvider><AppShell
    user={owner} userId={owner.id} users={seed.users} messages={seed.messages}
    route="dashboard" onRoute={() => {}} {...overrides}
  ><h1>Current page</h1></AppShell></EditGuardProvider></ActionConfirmationProvider>
}

it.each([['owner', 'Owner'], ['admin', 'Admin'], ['trainer', 'Personal Trainer']])('keeps the %s role in the account menu and out of persistent navigation', async (role, label) => {
  const user = userEvent.setup()
  media.matches = true
  const account = { id: 'staff', name: 'Jamie', role }
  render(shell({ user: account, userId: account.id, demoControls: false }))
  const sidebar = within(document.getElementById('sidebar-content'))
  expect(sidebar.getByRole('navigation', { name: 'Portal navigation' })).toBeVisible()
  expect(sidebar.queryByText(label.toUpperCase())).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Open profile menu' }))
  expect(within(screen.getByRole('menu', { name: 'Profile menu' })).getByText(label)).toBeVisible()
})

it('starts collapsed and opens only one section by keyboard without exposing hidden links', async () => {
  const user = userEvent.setup()
  const onRoute = vi.fn()
  const { rerender } = render(shell({ onRoute }))
  const operations = screen.getByRole('button', { name: 'Operations section' })
  const system = screen.getByRole('button', { name: 'System section' })
  expect(operations).toHaveAttribute('aria-expanded', 'false')
  operations.focus()
  await user.keyboard('{Enter}')
  expect(operations).toHaveAttribute('aria-expanded', 'true')
  const items = toggle => within(document.getElementById(toggle.getAttribute('aria-controls'))).getAllByRole('button').map(button => button.getAttribute('aria-label'))
  expect(items(operations)).toEqual(['Sessions', 'Clients', 'Trainers'])
  await user.keyboard('{Enter}')
  expect(operations).toHaveAttribute('aria-expanded', 'false')
  expect(document.getElementById(operations.getAttribute('aria-controls'))).not.toBeVisible()
  expect(screen.queryByRole('button', { name: 'Clients', exact: true })).not.toBeInTheDocument()
  await user.tab()
  expect(screen.getByRole('button', { name: 'Remuneration section' })).toHaveFocus()
  system.focus(); await user.keyboard(' ')
  expect(system).toHaveAttribute('aria-expanded', 'true')
  expect(items(system)).toEqual(['Profile', 'Messages', 'Admin'])
  await user.keyboard(' ')
  expect(system).toHaveAttribute('aria-expanded', 'false')
  operations.focus(); await user.keyboard(' ')
  expect(screen.getByRole('button', { name: 'Clients', exact: true })).toBeVisible()
  expect(system).toHaveAttribute('aria-expanded', 'false')
  system.focus(); await user.keyboard('{Enter}')
  expect(system).toHaveAttribute('aria-expanded', 'true')
  expect(operations).toHaveAttribute('aria-expanded', 'false')
  expect(screen.queryByRole('button', { name: 'Clients', exact: true })).not.toBeInTheDocument()
  expect(document.querySelectorAll('.nav-group-toggle[aria-expanded="true"]')).toHaveLength(1)
  expect(onRoute).not.toHaveBeenCalled()
  expect(screen.getByRole('heading', { name: 'Current page' })).toBeVisible()
  vi.useFakeTimers()
  try {
    expect(screen.queryByRole('status', { name: 'Connection restored' })).not.toBeInTheDocument()
    rerender(shell({ onRoute, noConnection: true }))
    expect(screen.getByRole('status', { name: 'No connection' })).toBeVisible()
    expect(screen.getByText('Looks like you might be offline...')).toBeVisible()
    rerender(shell({ onRoute, noConnection: false }))
    expect(screen.getByRole('status', { name: 'Connection restored' })).toBeVisible()
    expect(screen.queryByText('Looks like you might be offline...')).not.toBeInTheDocument()
    act(() => vi.advanceTimersByTime(1000))
    rerender(shell({ onRoute, noConnection: true }))
    act(() => vi.advanceTimersByTime(2000))
    expect(screen.getByRole('status', { name: 'No connection' })).toBeVisible()
    expect(screen.queryByRole('status', { name: 'Connection restored' })).not.toBeInTheDocument()
    rerender(shell({ onRoute, noConnection: false }))
    act(() => vi.advanceTimersByTime(1999))
    expect(screen.getByRole('status', { name: 'Connection restored' })).toBeInTheDocument()
    act(() => vi.advanceTimersByTime(1))
    expect(screen.queryByRole('status', { name: 'Connection restored' })).not.toBeInTheDocument()
  } finally { vi.useRealTimers() }
})

it('reveals the destination section and resets collapse state for another account', async () => {
  const user = userEvent.setup()
  const { rerender } = render(shell())
  await user.click(screen.getByRole('button', { name: 'Operations section' }))
  const menu = screen.getByRole('button', { name: 'Open navigation' })
  await user.click(menu)
  expect(menu).toHaveAttribute('aria-expanded', 'true')
  rerender(shell({ route: 'messages', routePath: 'messages/example' }))
  expect(menu).toHaveAttribute('aria-expanded', 'false')
  await user.click(menu)
  expect(menu).toHaveAttribute('aria-expanded', 'true')
  await user.click(screen.getByRole('button', { name: 'Close navigation' }))
  expect(menu).toHaveAttribute('aria-expanded', 'false')
  expect(screen.getByRole('button', { name: 'System section' })).toHaveAttribute('aria-expanded', 'true')
  expect(screen.getByRole('button', { name: 'Operations section' })).toHaveAttribute('aria-expanded', 'false')
  expect(within(screen.getByRole('navigation', { name: 'Portal navigation' })).getByRole('button', { name: 'Messages', exact: true })).toHaveClass('active')
  expect(screen.getByRole('button', { name: 'Management section' })).toHaveAttribute('aria-expanded', 'false')
  await user.click(screen.getByRole('button', { name: 'System section' }))
  rerender(shell({ route: 'messages', routePath: 'messages/another' }))
  expect(screen.getByRole('button', { name: 'System section' })).toHaveAttribute('aria-expanded', 'true')
  await user.click(screen.getByRole('button', { name: 'System section' }))
  const trainer = seed.users.find(item => item.role === 'trainer')
  rerender(shell({ user: trainer, userId: trainer.id }))
  expect(screen.getByRole('button', { name: 'System section' })).toHaveAttribute('aria-expanded', 'false')
  expect(screen.getByRole('button', { name: 'Trainer section' })).toHaveAttribute('aria-expanded', 'false')
  expect(screen.queryByRole('button', { name: 'Management section' })).not.toBeInTheDocument()
  const ordered = async name => {
    const toggle = screen.getByRole('button', { name: name + ' section' })
    await user.click(toggle)
    return within(document.getElementById(toggle.getAttribute('aria-controls'))).getAllByRole('button').map(button => button.getAttribute('aria-label'))
  }
  expect(await ordered('Trainer')).toEqual(['Sessions', 'Clients'])
  expect(await ordered('System')).toEqual(['Profile', 'Messages'])
  const admin = { ...trainer, id: 'test-admin', role: 'admin' }
  rerender(shell({ user: admin, userId: admin.id }))
  expect(await ordered('System')).toEqual(['Profile', 'Messages'])
  expect(await ordered('Management')).toEqual(['Packages', 'Exercise Library', 'Content Management'])
  expect(screen.queryByRole('button', { name: 'Remuneration section' })).not.toBeInTheDocument()
})

it('keeps section choices collapsed or expanded consistently across drawer and fixed layouts', async () => {
  const user = userEvent.setup()
  render(shell())
  await user.click(screen.getByRole('button', { name: 'System section' }))
  act(() => media.resize(true))
  expect(screen.getByRole('button', { name: 'System section' })).toHaveAttribute('aria-expanded', 'true')
  expect(screen.getByRole('button', { name: 'Management section' })).toHaveAttribute('aria-expanded', 'false')
  expect(screen.queryByRole('button', { name: 'Exercise Library', exact: true })).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Management section' }))
  expect(screen.getByRole('button', { name: 'Content Management', exact: true })).toBeVisible()
  expect(screen.getByRole('button', { name: 'System section' })).toHaveAttribute('aria-expanded', 'false')
  await user.click(screen.getByRole('button', { name: 'Management section' }))
  act(() => media.resize(false))
  expect(screen.getByRole('button', { name: 'System section' })).toHaveAttribute('aria-expanded', 'false')
  expect(screen.getByRole('button', { name: 'Management section' })).toHaveAttribute('aria-expanded', 'false')
  expect(screen.queryByRole('button', { name: 'Exercise Library', exact: true })).not.toBeInTheDocument()
})

it('locks the page at its current position until the navigation scrim is closed', async () => {
  const user = userEvent.setup()
  vi.stubGlobal('scrollX', 0)
  vi.stubGlobal('scrollY', 320)
  const restore = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  document.body.style.overflow = 'auto'
  document.documentElement.style.overscrollBehavior = 'contain'
  try {
    render(shell())
    await user.click(screen.getByRole('button', { name: 'Open navigation' }))
    expect(document.body.style.position).toBe('fixed')
    expect(document.body.style.top).toBe('-320px')
    expect(document.documentElement.style.overflow).toBe('hidden')
    await user.click(screen.getByRole('button', { name: 'Close navigation' }))
    expect(document.body.style.position).toBe('')
    expect(document.body.style.top).toBe('')
    expect(document.body.style.overflow).toBe('auto')
    expect(document.documentElement.style.overscrollBehavior).toBe('contain')
    expect(restore).toHaveBeenCalledWith(0, 320)
  } finally {
    cleanup()
    document.body.style.overflow = ''
    document.documentElement.style.overscrollBehavior = ''
  }
})

it.each(['route', 'account'])('releases the drawer scroll lock when the %s changes', async change => {
  const user = userEvent.setup()
  const { rerender } = render(shell())
  await user.click(screen.getByRole('button', { name: 'Open navigation' }))
  expect(document.body.style.position).toBe('fixed')
  const trainer = seed.users.find(item => item.role === 'trainer')
  rerender(shell(change === 'route' ? { route: 'clients' } : { user: trainer, userId: trainer.id }))
  expect(document.body.style.position).toBe('')
  expect(screen.getByRole('button', { name: 'Open navigation' })).toHaveAttribute('aria-expanded', 'false')
})

it('releases the drawer lock on desktop resize and on unmount', async () => {
  const user = userEvent.setup()
  const { unmount } = render(shell())
  const opener = screen.getByRole('button', { name: 'Open navigation' })
  await user.click(opener)
  expect(document.body.style.position).toBe('fixed')
  act(() => media.resize(true))
  expect(opener).toHaveAttribute('aria-expanded', 'false')
  expect(document.body.style.position).toBe('')
  act(() => media.resize(false))
  await user.click(opener)
  expect(document.body.style.position).toBe('fixed')
  unmount()
  expect(document.body.style.position).toBe('')
  expect(document.documentElement.style.overflow).toBe('')
})

it.each(['drawer', 'dialog'])('keeps the page locked when an overlapping %s closes first', async first => {
  const user = userEvent.setup()
  const view = open => <>{shell()}<ConfirmDialog open={open} title="Overlay" /></>
  const { rerender } = render(view(false))
  await user.click(screen.getByRole('button', { name: 'Open navigation' }))
  expect(document.body.style.position).toBe('fixed')
  rerender(view(true))
  expect(document.body.style.position).toBe('fixed')
  if (first === 'drawer') {
    act(() => media.resize(true))
    expect(document.body.style.position).toBe('fixed')
    rerender(view(false))
  } else {
    rerender(view(false))
    expect(document.body.style.position).toBe('fixed')
    await user.click(screen.getByRole('button', { name: 'Close navigation' }))
  }
  expect(document.body.style.position).toBe('')
  expect(document.documentElement.style.overflow).toBe('')
})


it('keeps Dashboard outside sections and persists the profile-menu theme preference', async () => {
  const user = userEvent.setup()
  localStorage.removeItem('fitfinity-theme')
  const onRoute = vi.fn()
  const first = render(shell({ onRoute }))
  const dashboard = within(screen.getByRole('navigation', { name: 'Portal navigation' })).getByRole('button', { name: 'Dashboard', exact: true })
  expect(dashboard.closest('.nav-group')).toBeNull()
  expect(dashboard.querySelector('.nav-dot')).toBeNull()
  await user.click(dashboard)
  expect(onRoute).toHaveBeenCalledWith('dashboard')
  await user.click(screen.getByRole('button', { name: 'Open profile menu' }))
  await user.click(screen.getByRole('menuitem', { name: 'Switch to Light Mode' }))
  expect(document.documentElement).toHaveAttribute('data-theme', 'light')
  expect(localStorage.getItem('fitfinity-theme')).toBe('light')
  first.unmount()
  const second = render(shell())
  expect(document.documentElement).toHaveAttribute('data-theme', 'light')
  await user.click(screen.getByRole('button', { name: 'Open profile menu' }))
  await user.click(screen.getByRole('menuitem', { name: 'Switch to Dark Mode' }))
  expect(document.documentElement).toHaveAttribute('data-theme', 'dark')
  expect(localStorage.getItem('fitfinity-theme')).toBe('dark')
  second.unmount()
  localStorage.removeItem('fitfinity-theme')
  document.documentElement.removeAttribute('data-theme')
})


it('keeps independent resource loaders local and drafts interactive while readers finish', async () => {
  const user = userEvent.setup()
  const view = (first, second) => <><button>Home</button><>
    <input aria-label="Retained draft" defaultValue="Original" />
    {first && <LoadingIndicator label="Loading profile…" />}
    {second && <LoadingIndicator label="Loading email…" />}
  </></>
  const { rerender } = render(view(false, false))
  await user.type(screen.getByLabelText('Retained draft'), ' change')
  rerender(view(true, true))
  expect(screen.getAllByRole('status')).toHaveLength(2)
  expect(screen.getByLabelText('Retained draft')).toBeVisible()
  expect(screen.getByLabelText('Retained draft').closest('[inert]')).toBeNull()
  await user.type(screen.getByLabelText('Retained draft'), ' while loading')
  expect(screen.getByRole('button', { name: 'Home' })).toBeEnabled()
  rerender(view(false, true))
  expect(screen.getAllByRole('status')).toHaveLength(1)
  rerender(view(false, false))
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  expect(screen.getByLabelText('Retained draft')).toHaveValue('Original change while loading')
  rerender(<><ConfirmDialog open title="Preparing report"><input aria-label="Report draft" defaultValue="Keep me" /><LoadingIndicator label="Preparing PDF…" /></ConfirmDialog></>)
  expect(screen.getAllByRole('status')).toHaveLength(1)
  expect(screen.getByRole('dialog')).toContainElement(screen.getByRole('status'))
  expect(document.querySelector('.page-loading-overlay')).not.toBeInTheDocument()
  expect(document.querySelector('.section-loading-overlay')).not.toBeInTheDocument()
  expect(document.querySelector('[aria-label="Report draft"]')).toHaveValue('Keep me')
})

 it('remembers desktop collapse without remounting content and preserves the phone drawer', async () => {
  media.matches = true
  const user = userEvent.setup()
  const view = render(shell())
  const page = screen.getByRole('heading', { name: 'Current page' })
  await user.click(screen.getByRole('button', { name: 'Collapse navigation' }))
  expect(screen.queryByRole('navigation', { name: 'Portal navigation' })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Expand navigation' })).toHaveAttribute('aria-expanded', 'false')
  expect(screen.getByRole('heading', { name: 'Current page' })).toBe(page)
  expect(localStorage.getItem('fitfinity.sidebar-collapsed')).toBe('true')
  act(() => media.resize(false))
  expect(document.getElementById('portal-sidebar')).toHaveAttribute('inert')
  expect(screen.queryByRole('button', { name: 'Expand navigation' })).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Open navigation' }))
  expect(screen.getByRole('navigation', { name: 'Portal navigation' })).toBeVisible()
  expect(document.getElementById('portal-sidebar')).not.toHaveAttribute('inert')
  act(() => media.resize(true))
  expect(screen.getByRole('button', { name: 'Expand navigation' })).toBeVisible()
  view.unmount()
  render(shell())
  await user.click(screen.getByRole('button', { name: 'Expand navigation' }))
  expect(screen.getByRole('navigation', { name: 'Portal navigation' })).toBeVisible()
  expect(localStorage.getItem('fitfinity.sidebar-collapsed')).toBe('false')
})


it.each(['owner', 'admin', 'trainer'])('opens diagnostics from the avatar without navigating for %s', async role => {
  const actor = userEvent.setup()
  const account = { id: `diagnostics-${role}`, name: 'Diagnostics Tester', role }
  const onRoute = vi.fn()
  render(shell({ user: account, userId: account.id, onRoute }))
  await actor.click(screen.getByRole('button', { name: 'Open profile menu' }))
  await actor.click(screen.getByRole('menuitem', { name: 'App diagnostics' }))
  expect(screen.queryByRole('menu', { name: 'Profile menu' })).not.toBeInTheDocument()
  const dialog = screen.getByRole('dialog', { name: 'App return diagnostics' })
  await actor.click(within(dialog).getByRole('button', { name: 'Start recording' }))
  expect(within(dialog).getByText('Recording enabled.')).toBeVisible()
  await actor.click(within(dialog).getByRole('button', { name: 'Close', exact: true }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  await actor.click(screen.getByRole('button', { name: 'Open profile menu' }))
  await actor.click(screen.getByRole('menuitem', { name: 'App diagnostics' }))
  expect(screen.getByText('Recording enabled.')).toBeVisible()
  await actor.click(screen.getByRole('button', { name: 'Stop and clear' }))
  expect(screen.getByText('Recording off.')).toBeVisible()
  await actor.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close', exact: true }))
  await actor.click(screen.getByRole('button', { name: 'Open profile menu' }))
  expect(screen.getByRole('menu', { name: 'Profile menu' })).toBeVisible()
  expect(screen.queryByRole('menuitem', { name: 'Check for updates' })).toBeNull()
  expect(onRoute).not.toHaveBeenCalled()
})
