import { useEffect } from 'react'

/** Best-effort native lock. Unsupported browsers remain usable without a blocking substitute. */
export default function DeviceOrientationLock() {
  useEffect(() => {
    const touchDevice = window.matchMedia('(pointer: coarse)').matches ||
      (navigator.maxTouchPoints > 0 && (/Android|iPhone|iPad|iPod/.test(navigator.userAgent) || navigator.platform === 'MacIntel'))
    if (!touchDevice) return
    const tablet = /iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 0)
    const required = tablet ? 'landscape' : 'portrait'
    const orientation = window.screen.orientation
    const installed = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true
    const requestLock = () => {
      if (!installed || typeof orientation?.lock !== 'function' || document.hidden) return
      try { Promise.resolve(orientation.lock(required)).catch(() => {}) }
      catch { /* Native locking is not available on every browser, including iPad Safari. */ }
    }
    requestLock()
    orientation?.addEventListener?.('change', requestLock)
    document.addEventListener('visibilitychange', requestLock)
    return () => {
      orientation?.removeEventListener?.('change', requestLock)
      document.removeEventListener('visibilitychange', requestLock)
    }
  }, [])
  return null
}
