import { TrackSubmission } from '../hooks/useDialogReturn.js'
import { rejectedInlineEdit } from '../app/rejectedReview.js'
import { PORTAL_SESSION_ENDED } from '../hooks/usePortalData.js'
import ControlIcon from './ControlIcon.jsx'
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

export const PORTAL_FAILURE_REPORTED = 'fitfinity:failure-reported'
export const PORTAL_ACTION_FAILED = 'fitfinity:action-failed'
export const PORTAL_CONNECTION_RESTORED = 'fitfinity:connection-restored'

export const HighlightedRecord = createContext(null)
const NotificationContext = createContext(null)
const displayMs = 6000
const tones = {
  success: { icon: '✓' },
  info: { icon: 'i' },
  warning: { icon: '!' },
  error: { icon: '!' },
}

function NotificationBanner({ notification, dismissOwned }) {
  const onDismiss = useCallback(() => dismissOwned(notification.id), [dismissOwned, notification.id])
  const bannerRef = useRef(null)
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const [pressed, setPressed] = useState(null)
  const remaining = useRef(displayMs)
  const { tone, message, viewMessage } = notification
  const leaving = useRef(null)
  const dismiss = useCallback(() => {
    const banner = bannerRef.current
    if (!banner || leaving.current) return
    if (!banner.animate || !window.matchMedia?.('(prefers-reduced-motion: no-preference)').matches) {
      onDismiss()
      return
    }
    // User dismissal and expiry can animate. Scope changes remove the
    // banner immediately, including while an older exit is still running.
    const exit = banner.animate([{ opacity: 1 }, { opacity: 0, translate: '0 -10px' }], { duration: 150, easing: 'ease-in', fill: 'forwards' })
    leaving.current = exit
    banner.inert = true
    exit.finished.then(onDismiss, onDismiss)
  }, [onDismiss])
  const presentation = tones[tone]
  const timed = tone !== 'error' && !hovered && !focused && pressed === null

  useLayoutEffect(() => {
    const element = bannerRef.current
    const measure = () => document.documentElement.style.setProperty('--notification-height', `${element.getBoundingClientRect().height}px`)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => { observer.disconnect(); document.documentElement.style.removeProperty('--notification-height') }
  }, [])

  useLayoutEffect(() => {
    if (!timed) return undefined
    const start = performance.now()
    const timer = setTimeout(dismiss, remaining.current)
    return () => {
      clearTimeout(timer)
      remaining.current = Math.max(0, remaining.current - (performance.now() - start))
    }
  }, [dismiss, timed])

  function press(event) {
    if (!event.isPrimary || event.button !== 0 || event.target.closest('button')) return
    // A click takes over from hover until release, even outside the banner.
    event.currentTarget.setPointerCapture(event.pointerId)
    setHovered(false)
    setPressed(event.pointerId)
  }
  function release(event) {
    if (pressed === event.pointerId) setPressed(null)
  }

  return <div ref={bannerRef} className={`notification-banner notification-${tone}`} data-tone={tone}
    data-timed={timed} style={{ '--notice-duration': displayMs + 'ms' }}
    onPointerDown={press} onPointerUp={release} onPointerCancel={release} onLostPointerCapture={release}
    onPointerEnter={event => { if (event.pointerType === 'mouse') setHovered(true) }}
    onPointerLeave={event => { if (event.pointerType === 'mouse') setHovered(false) }}
    onFocus={() => setFocused(true)} onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false)
    }}>
    <span className="notification-icon" aria-hidden="true">{presentation.icon}</span>
    <p role={tone === 'error' ? 'alert' : 'status'} aria-atomic="true">{message}</p>
    {viewMessage && <button type="button" className="notice-message" onClick={() => { if (notification.messageId) dismissOwned(notification.id); viewMessage() }}>View message</button>}
    <button type="button" aria-label="Dismiss notification" onClick={dismiss} className="icon-button"><ControlIcon name="close" /></button>
  </div>
}

export function NotificationProvider({ children }) {
  // A nested form may finish before its confirmation. Wait for both to
  // release the screen before presenting the result or starting its timer.
  const [submissions, setSubmissions] = useState(0)
  const track = useCallback(() => {
    setSubmissions(count => count + 1)
    return () => setSubmissions(count => count - 1)
  }, [])
  const [notification, setNotification] = useState(null)
  const [incoming, setIncoming] = useState([])
  const delivered = useRef(new Set())
  const sequence = useRef(0)
  const scope = useRef(0)
  // Retire pending results even when a completed save hands its notice to the new profile.
  const clear = useCallback(({ preserveNotification = false } = {}) => {
    scope.current += 1
    if (!preserveNotification) setNotification(null)
  }, [])
  const resetMessages = useCallback(() => {
    delivered.current.clear()
    setIncoming([])
  }, [])
  const receive = useCallback((ids, view) => {
    const items = []
    for (const messageId of ids) {
      if (delivered.current.has(messageId)) continue
      delivered.current.add(messageId)
      items.push({ id: ++sequence.current, tone: 'info', message: 'New message received.', messageId, viewMessage: () => view(messageId) })
    }
    if (items.length) setIncoming(queue => [...queue, ...items])
  }, [])
  const notify = useCallback(({ message, messageId, createdId, tone = 'success', connectionError = false, viewMessage, fallback = false }) => {
    const id = ++sequence.current
    if (messageId) {
      delivered.current.add(messageId)
      setIncoming(queue => queue.filter(item => item.messageId !== messageId))
    }
    // The inline reporter must not replace or dismiss the same action error.
    const next = { id, message, createdId, connectionError, viewMessage, tone: tones[tone] ? tone : 'info' }
    setNotification(current => fallback && current?.message === message && current?.tone === tone ? current : next)
    return id
  }, [])

  const dismissOwned = useCallback(id => {
    setNotification(current => current?.id === id ? null : current)
    setIncoming(queue => queue[0]?.id === id ? queue.slice(1) : queue)
  }, [])

  // Call only after confirmation and validation. A rejected operation never emits success.
  const runAction = useCallback(async (operation, outcome, { inlineReview = false } = {}) => {
    const startedIn = scope.current
    let result
    try {
      result = await operation()
    } catch (error) {
      // Inline editors report one outcome after checking the same record.
      const reviewing = inlineReview && rejectedInlineEdit(error)
      if (scope.current === startedIn && !reviewing && !(error?.code === 'NETWORK_ERROR' && error?.requestMethod === 'GET')) notify({ tone: error?.code === 'APPROVAL_PENDING' ? 'info' : 'error', connectionError: error?.code === 'NETWORK_ERROR' && error?.requestMethod === 'GET', message: error?.message || 'Could not complete this action. Try again.' })
      if (scope.current === startedIn) window.dispatchEvent(new CustomEvent(PORTAL_ACTION_FAILED, { detail: error }))
      throw error
    }
    if (scope.current === startedIn && outcome) notify(typeof outcome === 'function' ? outcome(result) : outcome)
    return result
  }, [notify])

  useEffect(() => {
    const recovered = () => setNotification(current => current?.connectionError ? null : current)
    window.addEventListener(PORTAL_CONNECTION_RESTORED, recovered)
    const ended = () => { clear(); resetMessages() }
    window.addEventListener(PORTAL_SESSION_ENDED, ended)
    return () => {
      scope.current += 1
      window.removeEventListener(PORTAL_CONNECTION_RESTORED, recovered)
      window.removeEventListener(PORTAL_SESSION_ENDED, ended)
    }
  }, [clear, resetMessages])
  const visible = submissions ? null : notification ?? incoming[0]
  const value = useMemo(() => ({ notify, runAction, clear, dismissOwned, receive, resetMessages }), [clear, notify, runAction, dismissOwned, receive, resetMessages])
  return <NotificationContext.Provider value={value}>
    <TrackSubmission value={track}>
      <HighlightedRecord value={visible?.createdId}>{children}</HighlightedRecord>
    </TrackSubmission>
    {visible && createPortal(<div className="notification-region">
      <NotificationBanner key={visible.id} notification={visible} dismissOwned={dismissOwned} />
    </div>, document.body)}
  </NotificationContext.Provider>
}

// A denial can immediately retire the dialog that would have shown its error.
export function useAccessNotice() {
  return useContext(NotificationContext)?.notify
}

export function useNotifications() {
  const context = useContext(NotificationContext)
  if (!context) throw new Error('useNotifications must be used inside NotificationProvider.')
  return context
}
