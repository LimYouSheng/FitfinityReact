import { useLayoutEffect } from 'react'
import { isIPad } from '../app/installPrompt.js'
import { observeRotation } from '../app/returnDiagnostics.js'

// A keyboard or a narrow Split View changes the viewport without rotating the iPad.
function isPortrait(orientation) {
  if (orientation?.type) return orientation.type.startsWith('portrait')
  if (typeof window.orientation === 'number') return Math.abs(window.orientation) !== 90
  return window.screen.height > window.screen.width
}

export default function DeviceOrientationLock() {
  useLayoutEffect(() => {
    const touchDevice = window.matchMedia('(pointer: coarse)').matches ||
      (navigator.maxTouchPoints > 0 && (/Android|iPhone|iPad|iPod/.test(navigator.userAgent) || navigator.platform === 'MacIntel'))
    if (!touchDevice) return
    const tablet = isIPad()
    const required = tablet ? 'landscape' : 'portrait'
    const orientation = window.screen.orientation
    const standalone = window.matchMedia('(display-mode: standalone)')
    const isInstalled = () => standalone.matches || navigator.standalone === true
    const report = observeRotation(() => ({
      target: required, installed: isInstalled(),
      actual: isPortrait(orientation) ? 'portrait' : 'landscape',
      lock: typeof orientation?.lock === 'function' ? 'available' : 'unsupported',
    }))
    const update = (requestLock = true) => {
      const installed = isInstalled()
      report.changed()
      if (!installed || !requestLock || typeof orientation?.lock !== 'function' || document.hidden) return
      const finish = report.request()
      try {
        Promise.resolve(orientation.lock(required)).then(
          () => finish?.('resolved'),
          error => finish?.('rejected', error),
        )
      } catch (error) { finish?.('rejected', error) }
    }
    const refresh = () => update()
    const changed = () => update(!orientation?.type?.startsWith(required))
    const resized = () => update(false)
    refresh()
    orientation?.addEventListener?.('change', changed)
    if (tablet) {
      window.addEventListener('orientationchange', changed)
      window.addEventListener('resize', resized)
    }
    standalone.addEventListener?.('change', refresh)
    window.addEventListener('pageshow', refresh)
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      report.disconnect()
      orientation?.removeEventListener?.('change', changed)
      window.removeEventListener('orientationchange', changed)
      window.removeEventListener('resize', resized)
      standalone.removeEventListener?.('change', refresh)
      window.removeEventListener('pageshow', refresh)
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [])

  // Landscape is a preference. Keep the active iPad screen usable if the OS rotates.
  return null
}
