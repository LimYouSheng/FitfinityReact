/** Observe only while a requested reload is blocked. Recheck after React commits the new screen. */
export function waitForReload(recheck, onChange) {
  let frame
  const schedule = () => {
    if (frame != null) return
    frame = requestAnimationFrame(() => { frame = null; recheck() })
  }
  const observer = new MutationObserver(schedule)
  observer.observe(document.body, { subtree: true, childList: true,
    attributeFilter: ['aria-busy', 'class', 'data-user-id', 'data-modal-layer', 'hidden'] })
  const unsubscribe = onChange(schedule)
  document.addEventListener('focusout', schedule)
  document.addEventListener('visibilitychange', schedule)
  window.addEventListener('online', schedule)
  // The last blocker may have ended while the worker was answering the probe.
  schedule()
  return () => {
    observer.disconnect()
    unsubscribe()
    document.removeEventListener('focusout', schedule)
    document.removeEventListener('visibilitychange', schedule)
    window.removeEventListener('online', schedule)
    if (frame != null) cancelAnimationFrame(frame)
  }
}
