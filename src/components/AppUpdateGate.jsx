import { createContext, useEffect, useEffectEvent, useState } from 'react'
import { reloadApp, watchUpdates } from '../app/appUpdates.js'
import { hasPendingPost } from '../services/apiClient.js'
import { useEditGuard } from './EditGuardProvider.jsx'
import { useNotifications } from './NotificationProvider.jsx'
import LoadingIndicator from './LoadingIndicator.jsx'
import ModalPortal from './ModalPortal.jsx'

export const UpdateStatus = createContext('idle')
const notices = {
  current: 'You’re using the latest version of Fitfinity.',
  failed: 'Couldn’t finish the update. Please try again later.',
  windows: 'Close the other Fitfinity windows, then tap Reload.',
  deferred: 'Finish your current task before reloading Fitfinity.',
}

export default function AppUpdateGate({ children, enabled = import.meta.env.PROD, reload = reloadApp }) {
  const { activeEdit } = useEditGuard()
  const { notify } = useNotifications()
  const [starting, setStarting] = useState(enabled)
  const [status, setStatus] = useState('idle')
  const safe = useEffectEvent(() => !activeEdit && !hasPendingPost()
    && Boolean(document.querySelector('.portal-shell[aria-busy="false"]'))
    && !document.querySelector('[data-modal-layer],.saving-spinner,[aria-busy="true"]')
    && !document.activeElement?.matches('input,textarea,select,[contenteditable="true"]'))
  const show = useEffectEvent((next, notice) => {
    if (next !== 'updating') setStarting(false)
    setStatus(next)
    if (notices[notice]) notify({ tone: notice === 'current' ? 'success' : 'warning', message: notices[notice] })
  })
  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    watchUpdates({ workers: navigator.serviceWorker, safe: () => safe(), show: (...args) => show(...args), reload, signal: controller.signal })
    return () => controller.abort()
  }, [enabled, reload])
  const updating = status === 'updating'
  const loader = <main className="account-loading"><LoadingIndicator variant="page" label={updating ? 'Updating Fitfinity' : 'Loading staff portal…'} caption={navigator.onLine === false ? 'Checking your connection…' : undefined} /></main>
  if (starting) return loader
  return <UpdateStatus.Provider value={status}>
    {children}
    {updating && <ModalPortal blocking><div className="app-update-cover">{loader}</div></ModalPortal>}
  </UpdateStatus.Provider>
}
