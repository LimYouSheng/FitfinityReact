import { createContext, useContext, useEffect, useEffectEvent, useRef, useState } from 'react'
import { reloadApp, watchUpdates } from '../app/appUpdates.js'
import { hasPendingPost, onSaveActivity } from '../services/apiClient.js'
import { useEditGuard } from './EditGuardProvider.jsx'
import { useNotifications } from './NotificationProvider.jsx'
import LoadingIndicator from './LoadingIndicator.jsx'
import ModalPortal from './ModalPortal.jsx'

export const UpdateStatus = createContext('idle')
const VerificationCheck = createContext(null)

/** A fresh account has already crossed the startup check. Keep an existing locked workspace mounted. */
export function BeforeVerification({ hasWorkspace, children }) {
  const check = useContext(VerificationCheck)
  const [complete, setComplete] = useState(false)
  const waiting = hasWorkspace && check && !complete
  useEffect(() => {
    if (waiting) return check.current(() => setComplete(true))
  }, [check, waiting])
  if (!waiting) return children
  return <ModalPortal blocking><div className="app-update-cover" data-unlock-check>
    <main className="account-loading"><LoadingIndicator variant="page" label="Checking for updates" /></main>
  </div></ModalPortal>
}

const notices = {
  current: 'You’re using the latest version of OneFitfinity.',
  failed: 'Couldn’t finish the update. Please try again later.',
  windows: 'Close the other OneFitfinity windows, then tap Reload.',
  edit: 'OneFitfinity will update automatically when you finish editing.',
  dialog: 'OneFitfinity will update automatically when you close the popup.',
  busy: 'OneFitfinity will update automatically when the current task finishes.',
  recovery: 'Check your unconfirmed save before OneFitfinity updates automatically.',
  field: 'OneFitfinity will update automatically when you leave the field.',
  offline: 'OneFitfinity will update automatically when you’re back online.',
}

export default function AppUpdateGate({ children, services, enabled = import.meta.env.PROD, reload = reloadApp }) {
  const { activeEdit } = useEditGuard()
  const { notify } = useNotifications()
  const check = useRef(null)
  const [starting, setStarting] = useState(enabled)
  const [status, setStatus] = useState('idle')
  const retry = useRef(null)
  useEffect(() => { if (!activeEdit) retry.current?.() }, [activeEdit])
  const blocker = useEffectEvent(() => {
    if (activeEdit) return 'edit'
    if (hasPendingPost() || !document.querySelector('.portal-shell[aria-busy="false"]')
      || document.querySelector('.saving-spinner,[aria-busy="true"]')) return 'busy'
    if (services?.peekRecovery?.({ resource: 'update' })) return 'recovery'
    if (document.querySelector('[data-modal-layer]:not(:has(> [data-unlock-check]))')) return 'dialog'
    if (document.activeElement?.matches('input,textarea,select,[contenteditable="true"]')) return 'field'
    return null
  })
  const show = useEffectEvent((next, notice) => {
    if (next === 'idle' || next === 'ready') setStarting(false)
    setStatus(next)
    if (notices[notice]) notify({ tone: notice === 'current' ? 'success' : ['windows', 'failed'].includes(notice) ? 'warning' : 'info', message: notices[notice] })
  })
  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    check.current = watchUpdates({
      workers: navigator.serviceWorker, blocker: () => blocker(), show: (...args) => show(...args), reload, signal: controller.signal,
      onChange(listener) {
        retry.current = listener
        const unsubscribe = onSaveActivity(listener)
        return () => { retry.current = null; unsubscribe() }
      },
    })
    return () => controller.abort()
  }, [enabled, reload])
  const updating = status === 'updating'
  const loader = <main className="account-loading"><LoadingIndicator variant="page" label={updating ? 'Updating OneFitfinity' : 'Loading staff portal…'} caption={navigator.onLine === false ? 'Checking your connection…' : undefined} /></main>
  if (starting) return loader
  return <UpdateStatus.Provider value={status}>
    <VerificationCheck.Provider value={enabled ? check : null}>{children}</VerificationCheck.Provider>
    {updating && <ModalPortal blocking><div className="app-update-cover">{loader}</div></ModalPortal>}
  </UpdateStatus.Provider>
}
