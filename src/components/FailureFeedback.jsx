import { PORTAL_NAVIGATION } from '../hooks/usePortalData.js'
import { useEffect, useEffectEvent } from 'react'
import LoadingIndicator from './LoadingIndicator.jsx'
import { PORTAL_FAILURE_REPORTED, useNotifications } from './NotificationProvider.jsx'

/** Read failures retain local placeholders; action failures use the shared banner. */
export default function FailureFeedback({ error, reading = false, retained = false, onRecover }) {
  const recover = useEffectEvent(() => { if (reading && onRecover) void Promise.resolve(onRecover()).catch(() => {}) })
  useEffect(() => {
    const path = location.hash.replace(/^#?\/?/, '') || 'dashboard'
    const navigate = event => {
      const target = event.detail?.path?.replace(/^#?\/?/, '') || 'dashboard'
      if (target === path) recover()
    }
    window.addEventListener(PORTAL_NAVIGATION, navigate)
    // Retry retained read failures on reconnection without repeating an action.
    const online = () => recover()
    window.addEventListener('online', online)
    return () => {
      window.removeEventListener(PORTAL_NAVIGATION, navigate)
      window.removeEventListener('online', online)
    }
  }, [])
  const { notify, dismissOwned } = useNotifications()
  const message = typeof error === 'string' ? error : error?.message
  const code = error?.code
  useEffect(() => {
    if (!message) return
    if (reading) window.dispatchEvent(new CustomEvent(PORTAL_FAILURE_REPORTED, { detail: { message, code, reading } }))
    else {
      const id = notify({ tone: 'error', message, fallback: true })
      return () => dismissOwned(id)
    }
  }, [message, code, reading, notify, dismissOwned])
  return reading && !retained ? <LoadingIndicator label="Waiting for content…" /> : null
}
