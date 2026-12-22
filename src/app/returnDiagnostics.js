// Local, opt-in lifecycle evidence. Never record routes, identities, payloads or credentials.
const key = 'fitfinity.return-diagnostics'
const lifetime = 24 * 60 * 60 * 1000
const page = globalThis.crypto?.randomUUID?.() ?? String(Date.now())
// Each recording has its own identity so late promises cannot enter a new report.
let recording = null
let shimmerObserver

// Record the appearance of a visible placeholder once per group. Never store
// the label, route, data or DOM. Leave no observer running outside opt-in.
function observeShimmers() {
  if (!recording || shimmerObserver || !document.body) return
  let showing = false
  shimmerObserver = new MutationObserver(() => {
    if (!recording) return
    const visible = !document.hidden && [...document.querySelectorAll('.resource-loading-bar')].some(node => node.getClientRects().length)
    if (visible && !showing) recordReturnEvent('shimmer-visible')
    showing = visible
  })
  shimmerObserver.observe(document.body, { childList: true, subtree: true })
}
function stopObserving() {
  shimmerObserver?.disconnect()
  shimmerObserver = undefined
}
let counters = { hit: 0, miss: 0 }
function read() {
  try {
    const value = JSON.parse(localStorage.getItem(key))
    if (value?.until > Date.now() && Array.isArray(value.rows)) return value
    localStorage.removeItem(key)
  } catch { /* Diagnostics must not interrupt the app when storage is unavailable. */ }
  return { until: 0, rows: [] }
}
function save(value) {
  try { localStorage.setItem(key, JSON.stringify(value)); return true } catch { return false }
}
export function readReturnDiagnostics() { return read() }
export function recordReturnEvent(event, duration) {
  append(event, duration)
}
function append(event, duration, rotation) {
  if (!recording) return
  const value = read()
  if (!value.until) { recording = null; stopObserving(); return }
  const row = { at: new Date().toISOString(), page, event, ...counters }
  if (Number.isFinite(duration)) row.durationMs = Math.round(duration)
  if (rotation) row.rotation = rotation
  value.rows.push(row)
  value.rows = value.rows.slice(-100)
  save(value)
}
// Use the current document's manifest variant only. Never include its URL or role.
function manifestVariant() {
  const file = document.querySelector('link[rel="manifest"]')?.getAttribute('href')?.split(/[?#]/)[0].split('/').pop()
  const match = /^manifest(-owner|-admin|-trainer)?(-ipad)?\.webmanifest$/.exec(file)
  if (!match) return 'unknown'
  return (match[2] ? 'ipad' : 'standard') + (match[1] ? '-role' : '-default')
}

const lockErrors = new Set(['AbortError', 'InvalidStateError', 'NotAllowedError', 'NotSupportedError', 'SecurityError', 'TypeError'])
let rotationProbe

// Observe the app's existing calls. Starting a recording never requests a lock.
export function observeRotation(snapshot) {
  let previous
  let sequence = 0
  const state = () => ({ ...snapshot(), manifest: manifestVariant() })
  function changed() {
    if (!recording) return
    const current = state()
    const key = JSON.stringify(current)
    if (key === previous) return
    previous = key
    append('orientation', undefined, current)
  }
  function request() {
    if (!recording) return
    const session = recording
    const request = ++sequence
    append('orientation', undefined, { ...state(), lock: 'requested', request })
    return (lock, error) => {
      if (recording !== session || rotationProbe !== start) return
      const result = { ...state(), lock, request }
      if (lock === 'rejected') result.reason = lockErrors.has(error?.name) ? error.name : 'Other'
      append('orientation', undefined, result)
    }
  }
  function start() {
    previous = undefined
    changed()
  }
  rotationProbe = start
  return { changed, request, disconnect() { if (rotationProbe === start) rotationProbe = undefined } }
}

export function countReturnCache(hit) { if (recording) counters[hit ? 'hit' : 'miss']++ }
function boot(event = 'page-start') {
  recordReturnEvent(event)
  recordReturnEvent(document.wasDiscarded === true ? 'discarded:true' : document.wasDiscarded === false ? 'discarded:false' : 'discarded:unsupported')
  const type = performance.getEntriesByType?.('navigation')?.[0]?.type
  recordReturnEvent(['navigate', 'reload', 'back_forward'].includes(type) ? `navigation:${type}` : 'navigation:unknown')
}
export function enableReturnDiagnostics() {
  if (!save({ until: Date.now() + lifetime, rows: [] })) return false
  recording = {}
  observeShimmers()
  counters = { hit: 0, miss: 0 }
  boot('recording-start')
  rotationProbe?.()
  return true
}
export function clearReturnDiagnostics() {
  recording = null
  stopObserving()
  try { localStorage.removeItem(key) } catch { /* Storage may be disabled. */ }
}
export function startReturnDiagnostics() {
  recording = read().until ? {} : null
  observeShimmers()
  boot()
  const visibility = () => recordReturnEvent(document.hidden ? 'hidden' : 'visible')
  const hide = event => recordReturnEvent(event.persisted ? 'pagehide:cached' : 'pagehide')
  const show = event => recordReturnEvent(event.persisted ? 'pageshow:restored' : 'pageshow')
  const focus = () => recordReturnEvent('focus')
  document.addEventListener('visibilitychange', visibility)
  window.addEventListener('pagehide', hide)
  window.addEventListener('pageshow', show)
  window.addEventListener('focus', focus)
  return () => {
    stopObserving()
    document.removeEventListener('visibilitychange', visibility)
    window.removeEventListener('pagehide', hide)
    window.removeEventListener('pageshow', show)
    window.removeEventListener('focus', focus)
  }
}
