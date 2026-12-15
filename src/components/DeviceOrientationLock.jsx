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
    const standalone = window.matchMedia('(display-mode: standalone)')
    const requestLock = () => {
      const installed = standalone.matches || navigator.standalone === true
      if (!installed || typeof orientation?.lock !== 'function' || document.hidden) return
      try { Promise.resolve(orientation.lock(required)).catch(() => {}) }
      catch { /* Native locking is not available on every browser, including iPad Safari. */ }
    }
    requestLock()
    const changed = () => {
      if (!orientation?.type?.startsWith(required)) requestLock()
    }
    orientation?.addEventListener?.('change', changed)
    standalone.addEventListener?.('change', requestLock)
    window.addEventListener('pageshow', requestLock)
    window.addEventListener('focus', requestLock)
    document.addEventListener('visibilitychange', requestLock)
    return () => {
      orientation?.removeEventListener?.('change', changed)
      standalone.removeEventListener?.('change', requestLock)
      window.removeEventListener('pageshow', requestLock)
      window.removeEventListener('focus', requestLock)
      document.removeEventListener('visibilitychange', requestLock)
    }
  }, [])
  return null
}
