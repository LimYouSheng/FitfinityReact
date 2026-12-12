import { useEffect, useRef, useState } from 'react'
import ConfirmDialog from './ConfirmDialog.jsx'
import { useEditGuard } from './EditGuardProvider.jsx'

export const CHECK_APP_UPDATE = 'fitfinity:check-app-update'
const reloadApp = () => {
  // Older WebKit may not expose navigation timing for a home-screen reload.
  try { history.replaceState({ ...history.state, fitfinityUpdate: true }, '', location.href) }
  catch { /* Navigation timing also identifies reloads if history is unavailable. */ }
  window.location.reload()
}

/** Activation is explicit; controller changes from other windows never reload this one. */
export default function AppUpdatePrompt({ enabled = import.meta.env.PROD, reload = reloadApp }) {
  const { activeEdit } = useEditGuard()
  const [state, setState] = useState('idle')
  const registration = useRef(null)
  const accepted = useRef(false)
  const checking = useRef(false)
  const manualCheck = useRef(false)
  const timer = useRef(null)
  const dismissed = useRef(null)
  useEffect(() => {
    if (!enabled || !navigator.serviceWorker) return
    const workers = navigator.serviceWorker
    let disposed = false
    let installing
    let watched
    const offer = () => {
      const { active, waiting } = registration.current ?? {}
      // First installation can briefly expose waiting while it becomes active.
      if (workers.controller && active && waiting && waiting !== active && waiting !== dismissed.current) setState('available')
    }
    const changed = () => {
      if (disposed) return
      if (installing?.state === 'installed') { if (workers.controller) offer(); else setState(value => value === 'checking' ? 'current' : value) }
      if (installing?.state === 'redundant') setState(value => value === 'checking' ? 'failed' : value)
    }
    const found = () => {
      installing?.removeEventListener('statechange', changed)
      installing = registration.current?.installing
      installing?.addEventListener('statechange', changed)
    }
    const check = async event => {
      if (disposed || document.visibilityState === 'hidden') return
      if (event?.type === CHECK_APP_UPDATE) { manualCheck.current = true; dismissed.current = null; setState('checking') }
      if (checking.current) return
      checking.current = true
      try {
        const reg = registration.current ?? await workers.register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL, updateViaCache: 'none' })
        if (disposed) return
        registration.current = reg
        if (watched !== reg) { watched?.removeEventListener('updatefound', found); watched = reg; reg.addEventListener('updatefound', found); found() }
        offer()
        await reg.update()
        if (disposed) return
        if (reg.waiting) offer()
        else if (manualCheck.current) setState(reg.installing ? 'checking' : 'current')
      } catch { if (!disposed && manualCheck.current) setState('failed') }
      finally { checking.current = false; manualCheck.current = false }
    }
    const controlled = () => {
      if (!accepted.current) return
      accepted.current = false
      clearTimeout(timer.current)
      reload()
    }
    const message = event => {
      if (event.source !== registration.current?.waiting || event.data?.type !== 'FITFINITY_UPDATE_BLOCKED') return
      accepted.current = false; clearTimeout(timer.current); setState('windows')
    }
    workers.addEventListener('controllerchange', controlled)
    workers.addEventListener('message', message)
    window.addEventListener(CHECK_APP_UPDATE, check)
    document.addEventListener('visibilitychange', check)
    void check()
    return () => {
      disposed = true; clearTimeout(timer.current)
      installing?.removeEventListener('statechange', changed)
      watched?.removeEventListener('updatefound', found)
      workers.removeEventListener('controllerchange', controlled)
      workers.removeEventListener('message', message)
      window.removeEventListener(CHECK_APP_UPDATE, check)
      document.removeEventListener('visibilitychange', check)
    }
  }, [enabled, reload])
  const close = () => { dismissed.current = registration.current?.waiting; setState('idle') }
  const update = () => {
    if (activeEdit) return
    const waiting = registration.current?.waiting
    if (!waiting) { setState('failed'); return }
    accepted.current = true; setState('updating')
    waiting.postMessage({ type: 'FITFINITY_ACTIVATE_UPDATE' })
    timer.current = setTimeout(() => { accepted.current = false; setState('failed') }, 15000)
  }
  const protectedWork = Boolean(activeEdit) && state === 'available'
  const title = protectedWork ? 'Finish your changes first' : ({ available: 'Update available', checking: 'Checking for updates', current: 'You are up to date', failed: 'Update could not finish', windows: 'Close other Fitfinity windows', updating: 'Updating Fitfinity' })[state]
  const copy = protectedWork ? `${activeEdit} is still open. Save or cancel it before updating. Your work will stay open.` : ({ available: 'A new version is ready. Update now to reload Fitfinity once.', checking: 'Checking and preparing the latest version.', current: 'No newer version is available.', failed: 'Your current version is still available. Try checking again.', windows: 'Another Fitfinity window is open. Save any work and close the other window, then check for updates again.', updating: 'Activating the prepared version.' })[state]
  return <ConfirmDialog open={state !== 'idle'} title={title} cancelLabel={protectedWork ? 'Back to edit' : 'Later'}
    hideConfirm={protectedWork || ['checking', 'current', 'updating'].includes(state)} cancelDisabled={state === 'updating'}
    confirmLabel={state === 'available' ? 'Update now' : 'Check again'} onCancel={close}
    onConfirm={state === 'available' ? update : () => window.dispatchEvent(new Event(CHECK_APP_UPDATE))}>
    <p>{copy}</p>
  </ConfirmDialog>
}
