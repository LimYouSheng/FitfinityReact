const hiddenAtKey = 'fitfinity.pwa-hidden-at'
const viewLifetimeMs = 30 * 60 * 1000

/** Measure time away once across overlapping Android visibility and page lifecycle events. */
export function trackPwaReturn(expireView) {
  if (!window.matchMedia?.('(display-mode: standalone)').matches && navigator.standalone !== true) return () => {}
  // A hidden route transition can replace history entries. Keep the timestamp with the tab.
  let hiddenAt
  try {
    const stored = sessionStorage.getItem(hiddenAtKey)
    if (stored !== null && Number.isFinite(Number(stored))) hiddenAt = Number(stored)
  } catch { /* Keep tracking this live document when tab storage is unavailable. */ }
  const hide = () => {
    if (Number.isFinite(hiddenAt)) return
    hiddenAt = Date.now()
    try { sessionStorage.setItem(hiddenAtKey, String(hiddenAt)) } catch { /* The live timestamp still applies. */ }
  }
  const show = () => {
    if (document.hidden || !Number.isFinite(hiddenAt)) return
    const age = Date.now() - hiddenAt
    hiddenAt = undefined
    try { sessionStorage.removeItem(hiddenAtKey) } catch { /* Storage can be disabled after suspension. */ }
    if (age > viewLifetimeMs) expireView()
  }
  const visibility = () => { if (document.hidden) hide(); else show() }
  visibility()
  document.addEventListener('visibilitychange', visibility)
  window.addEventListener('pagehide', hide)
  window.addEventListener('pageshow', show)
  return () => {
    document.removeEventListener('visibilitychange', visibility)
    window.removeEventListener('pagehide', hide)
    window.removeEventListener('pageshow', show)
  }
}
