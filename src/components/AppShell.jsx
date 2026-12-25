import { ReturnDiagnosticsDialog } from './ReturnDiagnostics.jsx'
import ConnectionIndicator from './ConnectionIndicator.jsx'
import ControlIcon from './ControlIcon.jsx'
import BrandLogo from './BrandLogo.jsx'
import LoadingIndicator from './LoadingIndicator.jsx'
import { applyTheme, readTheme, saveTheme } from '../app/theme.js'
import { messageVisibleTo } from '../app/messageInbox.js'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { canViewRemuneration } from '../app/permissions.js'
import { OWNER_NAV, ADMIN_NAV, TRAINER_NAV } from '../app/constants.js'
import { useActionConfirmation } from './ActionConfirmationProvider.jsx'
import { useEditGuard } from './EditGuardProvider.jsx'
import RoleSwitcher from './RoleSwitcher.jsx'
import usePageScrollLock from '../hooks/usePageScrollLock.js'

const initials = name => (name ?? '')
  .split(/\s+/)
  .filter(Boolean)
  .slice(0, 2)
  .map(part => part[0])
  .join('')
  .toUpperCase()

function closeProfileDropdowns(outsideTarget = null) {
  document
    .querySelectorAll('details.profile-menu[open]')
    .forEach(element => {
      const summary = element.querySelector(':scope > summary')
      const isDropdown = summary && getComputedStyle(summary).display !== 'none'
      if (isDropdown && (!outsideTarget || !element.contains(outsideTarget))) {
        element.removeAttribute('open')
      }
    })
}

export default function AppShell({
  user,
  demoControls = false,
  enabledRoutes,
  users,
  userId,
  route,
  routePath = route,
  accountBusy = false,
  noConnection = false,
  canGoBack = false,
  onBack,
  messages,
  unreadCount,
  onRoute,
  onUserChange,
  onReset,
  onSignOut,
  deviceAlerts,
  children,
}) {
  const [theme, setTheme] = useState(readTheme)
  useEffect(() => { applyTheme(theme) }, [theme])
  const confirmAction = useActionConfirmation()
  const { activeEdit } = useEditGuard()
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [wideNavigation, setWideNavigation] = useState(() => window.matchMedia('(min-width: 781px)').matches)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try { return localStorage.getItem('fitfinity.sidebar-collapsed') === 'true' }
    catch { return false }
  })
  const collapsed = wideNavigation && sidebarCollapsed
  const toggleSidebar = () => {
    const next = !sidebarCollapsed
    setSidebarCollapsed(next)
    try { localStorage.setItem('fitfinity.sidebar-collapsed', String(next)) }
    catch { /* Keep the current view usable when preference storage is unavailable. */ }
  }
  const [profileOpen, setProfileOpen] = useState(false)
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false)
  const [expandedGroup, setExpandedGroup] = useState(null)
  const previousLocation = useRef({ userId, routePath })
  const profileRef = useRef(null)
  usePageScrollLock(drawerOpen)
  useLayoutEffect(() => {
    if ((!drawerOpen && !profileOpen) || accountBusy) return
    const panel = drawerOpen ? document.getElementById('portal-sidebar') : profileRef.current?.querySelector('[role=menu]')
    const opener = drawerOpen ? document.querySelector('.menu-toggle') : profileRef.current?.querySelector('button')
    if (!panel) return
    const controls = () => [...panel.querySelectorAll('button:enabled,a[href],select:enabled,input:enabled,[tabindex="0"]')]
      .filter(el => !el.closest('[hidden],[inert]') && el.getClientRects().length)
    const first = controls()[0]
    first?.focus({ preventScroll: true })
    const key = event => {
      if (panel.closest('[inert]') || document.querySelector('[data-modal-layer]')) return
      if (event.key === 'Escape') {
        event.preventDefault()
        setDrawerOpen(false)
        setProfileOpen(false)
        requestAnimationFrame(() => opener?.focus({ preventScroll: true }))
      } else if (event.key === 'Tab') {
        const items = controls()
        const index = items.indexOf(document.activeElement)
        event.preventDefault()
        items[(index + (event.shiftKey ? -1 : 1) + items.length) % items.length]?.focus()
      }
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [drawerOpen, profileOpen, accountBusy])
  useLayoutEffect(() => {
    if (!activeEdit) return
    const main = document.querySelector('main.content.edit-active')
    if (!main) return
    const masked = new Set()
    const apply = () => {
      for (const el of main.querySelectorAll('button,a,input,select,textarea,summary,[tabindex]')) {
        if (!el.closest('.editing-section,.modal-backdrop,[inert]') && !el.querySelector('.editing-section')) {
          el.setAttribute('inert', '')
          masked.add(el)
        }
      }
    }
    apply()
    const observer = new MutationObserver(apply)
    observer.observe(main, { childList: true, subtree: true })
    return () => {
      observer.disconnect()
      masked.forEach(el => el.removeAttribute('inert'))
    }
  }, [activeEdit])

  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 781px)')
    const closeDesktopDrawer = () => { setWideNavigation(desktop.matches); if (desktop.matches) setDrawerOpen(false) }
    closeDesktopDrawer()
    desktop.addEventListener('change', closeDesktopDrawer)
    return () => desktop.removeEventListener('change', closeDesktopDrawer)
  }, [])

  const showPay = canViewRemuneration(user)
  const nav = useMemo(() => (user.role === 'owner' ? OWNER_NAV : user.role === 'admin' ? ADMIN_NAV : TRAINER_NAV).filter(item => (item.key !== 'remuneration' || showPay) && (!enabledRoutes || enabledRoutes.includes(item.key))), [user.role, enabledRoutes, showPay])

  useEffect(() => {
    const previous = previousLocation.current
    if (previous.userId !== userId) setExpandedGroup(null)
    else if (previous.routePath !== routePath) {
      const group = nav.find(item => item.key === route)?.group
      if (group) setExpandedGroup(group)
    }
    previousLocation.current = { userId, routePath }
  }, [nav, route, routePath, userId])

  // Close route-owned overlays before the destination can be interacted with.
  useLayoutEffect(() => {
    setDrawerOpen(false)
    setProfileOpen(false)

    closeProfileDropdowns()
  }, [route, userId])

  useEffect(() => {
    const onPointerDown = event => {
      if (profileRef.current && !profileRef.current.contains(event.target)) {
        setProfileOpen(false)
      }

      closeProfileDropdowns(event.target)
    }

    document.addEventListener('pointerdown', onPointerDown, true)
    return () => document.removeEventListener('pointerdown', onPointerDown, true)
  }, [])

  const groups = useMemo(() => {
    const result = []

    for (const item of nav.filter(entry => entry.group)) {
      let group = result.find(entry => entry.name === item.group)

      if (!group) {
        group = { name: item.group, items: [] }
        result.push(group)
      }

      group.items.push(item)
    }

    return result
  }, [nav])

  const visibleMessages = messages.filter(message => messageVisibleTo(user, message))

  const unread = unreadCount ?? visibleMessages.filter(message => !message.read).length

  const renderNavItem = item => (
    <button
      key={item.key}
      aria-label={item.label}
      className={`nav-link ${route === item.key ? 'active' : ''} ${item.disabled ? 'nav-disabled' : ''}`.trim()}
      type="button"
      disabled={item.disabled}
      title={item.disabled ? 'Not available yet' : undefined}
      onClick={() => {
        setDrawerOpen(false)
        onRoute(item.key)
      }}
    >
      {item.group && <span className="nav-dot" aria-hidden="true" />}
      <span className="nav-text">{item.label}</span>
      {item.key === 'messages' && unread > 0 && (
        <span className="nav-count" aria-label={`${unread} unread messages`}>{unread}</span>
      )}
      {item.disabled && <span className="nav-soon">Soon</span>}
    </button>
  )

  return (
    <div className={`portal-shell${collapsed ? ' sidebar-collapsed' : ''}`} data-user-id={userId} aria-busy={accountBusy}>
      {accountBusy && <div className="portal-account-progress"><LoadingIndicator variant="page" label="Switching account…" /></div>}
      <button
        type="button"
        className={`drawer-scrim ${drawerOpen ? 'show' : ''}`}
        aria-label="Close navigation"
        onClick={() => setDrawerOpen(false)}
      />

      <aside id="portal-sidebar" className={`sidebar ${drawerOpen ? 'mobile-open' : ''}`} inert={accountBusy || (!wideNavigation && !drawerOpen)}>
        {wideNavigation && <button type="button" className="sidebar-toggle" aria-label={collapsed ? 'Expand navigation' : 'Collapse navigation'} aria-expanded={!collapsed} aria-controls="sidebar-content" onClick={toggleSidebar}>
          <ControlIcon name={collapsed ? 'next' : 'back'} />
        </button>}
        <div id="sidebar-content" className="sidebar-content" hidden={collapsed}>
        <button
          className="brand"
          type="button"
          onClick={() => { setDrawerOpen(false); onRoute('dashboard') }}
          aria-label="OneFitfinity Staff dashboard"
        >
          <BrandLogo />
        </button>

        <nav aria-label="Portal navigation">
          {nav.filter(item => !item.group).map(renderNavItem)}
          {groups.map(group => {
            const collapsed = expandedGroup !== group.name
            const id = `portal-nav-${group.name.toLowerCase().replaceAll(' ', '-')}`
            return <div className="nav-group" key={group.name}>
              <button
                type="button"
                className="nav-group-label nav-group-toggle"
                aria-label={`${group.name} section`}
                aria-expanded={!collapsed}
                aria-controls={id}
                onClick={() => setExpandedGroup(current => current === group.name ? null : group.name)}
              >
                <span>{group.name}</span>
                <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4" /></svg>
              </button>

              <div className="nav-group-items" id={id} hidden={collapsed}>
              {group.items.map(renderNavItem)}
              </div>
            </div>
          })}
        </nav>

        {demoControls && <div className="sidebar-footer">
          <RoleSwitcher users={users} userId={userId} onChange={onUserChange} />
          <button type="button" className="secondary-action" onClick={async () => {
            const confirmed = await confirmAction({
              title: 'Reset all demo data?',
              message: 'This will discard every demo change and restore the original trainers, clients, sessions and messages.',
              confirmLabel: 'Reset Demo Data',
              danger: true,
            })
            if (confirmed) onReset()
          }}>
            Reset Demo Data
          </button>
        </div>}
        </div>
      </aside>

      <div className="portal-main" inert={accountBusy || drawerOpen}>
        <header className="topbar">
          <div className="topbar-left">
            {canGoBack && (
              <button
                type="button"
                className="topbar-back-button"
                aria-label="Back"
                onClick={onBack}
              >
                <ControlIcon name="back" />
              </button>
            )}

            <button
              type="button"
              className="menu-toggle"
              aria-label="Open navigation"
              aria-expanded={drawerOpen}
              aria-controls="portal-sidebar"
              onClick={() => { setProfileOpen(false); setDrawerOpen(true) }}
            >
              ☰
            </button>

            <button
              type="button"
              className="home-button"
              aria-label="Home"
              onClick={() => onRoute('dashboard')}
            >
              <svg
                className="home-icon"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path
                  d="M4 10.8 12 4l8 6.8v8.7a.5.5 0 0 1-.5.5H15v-6H9v6H4.5a.5.5 0 0 1-.5-.5v-8.7Z"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              </svg>
            </button>
            <ConnectionIndicator offline={noConnection} />

          </div>

          <div className="topbar-user">
            {(!enabledRoutes || enabledRoutes.includes('messages')) && <button
              type="button"
              className="message-button"
              aria-label="Messages" aria-description={unread + ' unread'}
              onClick={() => onRoute('messages')}
            >
              <svg
                className="message-icon"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path
                  d="M4.5 6.5h15v11h-15z"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeLinejoin="round"
                />
                <path
                  d="m5.2 7.2 6.8 5.4 6.8-5.4"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              {unread > 0 && <span className="message-count" data-wide={unread > 99 || undefined}>{unread}</span>}
            </button>}

            <div className="profile-menu-wrap" ref={profileRef}>
              <button
                type="button"
                className="profile-trigger"
                aria-label="Open profile menu"
                aria-expanded={profileOpen}
                onClick={() => setProfileOpen(current => !current)}
              >
                <span className="user-avatar" aria-hidden="true">
                  {initials(user.name)}
                </span>
              </button>

              {profileOpen && (
                <div className="profile-popover" role="menu" aria-label="Profile menu">
                  <div className="profile-popover-head">
                    <strong>{user.name}</strong>
                    <span>
                      {user.role === 'owner' ? 'Owner' : user.role === 'admin' ? 'Admin' : 'Personal Trainer'}
                    </span>
                  </div>


                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => onRoute(user.role === 'owner' ? 'owner-profile' : user.role === 'admin' ? 'account' : 'my-profile')}
                  >
                    My Profile
                  </button>

                  <button type="button" role="menuitem" onClick={() => onRoute('change-password')}>
                    Change Password
                  </button>

                  <button type="button" role="menuitem" className="theme-menu-action" onClick={() => {
                    const next = theme === 'dark' ? 'light' : 'dark'
                    saveTheme(next)
                    setTheme(next)
                  }}>
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      {theme === 'dark' ? <><circle cx="12" cy="12" r="4" /><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5" /></> : <path d="M20.5 14A8.5 8.5 0 0 1 10 3.5 8.5 8.5 0 1 0 20.5 14Z" />}
                    </svg>
                    Switch to {theme === 'dark' ? 'Light' : 'Dark'} Mode
                  </button>

                  <button type="button" role="menuitem" onClick={() => {
                    setProfileOpen(false)
                    setDiagnosticsOpen(true)
                  }}>App diagnostics</button>

                  {deviceAlerts && <button type="button" role="menuitem" disabled={deviceAlerts.busy}
                    onClick={() => { setProfileOpen(false); deviceAlerts.toggle() }}>
                    {deviceAlerts.enabled ? 'Disable notifications' : 'Enable notifications'}
                  </button>}
                  <button type="button" className="profile-menu-danger" role="menuitem" onClick={() => { setProfileOpen(false); onSignOut() }}>
                    Sign Out
                  </button>
                </div>
              )}
            </div>
          </div>

        </header>

        <main
          className={`content ${activeEdit ? 'edit-active' : ''}`.trim()}
          onClickCapture={event => {
            if (activeEdit && !event.target.closest('.editing-section, .modal-backdrop')) {
              event.preventDefault()
              event.stopPropagation()
            }
          }}
        >
          {children}
        </main>
        {diagnosticsOpen && <ReturnDiagnosticsDialog onClose={() => setDiagnosticsOpen(false)} />}
      </div>
    </div>
  )
}
