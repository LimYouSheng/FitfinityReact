import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useNotifications } from '../components/NotificationProvider.jsx'
import { deviceState, disableDevice, enableDevice, notificationHelp, supported } from '../app/deviceNotifications.js'
import { messageSocket } from '../app/messageSocket.js'

/** Live scoped IDs drive banners. Web Push is an optional wake-up, never the inbox source. */
export function useMessageAlerts({ services, identity, enabled, navigate, refresh, editing, demo }) {
  const { notify, receive, resetMessages } = useNotifications()
  const isDemo = Boolean(demo)
  const live = useRef(null)
  const deferredWake = useRef(null)
  const seen = useRef(null)
  const [device, setDevice] = useState(null)
  const changing = useRef(false)
  useLayoutEffect(() => {
    live.current = { identity, navigate, refresh, editing, services }
    return () => { live.current = null }
  })
  useLayoutEffect(() => {
    seen.current = null
    deferredWake.current = null
    changing.current = false
    return resetMessages
  }, [identity, resetMessages])

  useEffect(() => {
    if (!editing && deferredWake.current) {
      const retryOnReconnect = deferredWake.current
      deferredWake.current = null
      void refresh({ passive: true, recheckGrants: true }).catch(retryOnReconnect)
    }
  }, [editing, refresh])

  useEffect(() => {
    if (!enabled || !demo) return
    const ids = demo.map(item => item.id)
    if (seen.current) receive(demo.filter(item => !item.read && !seen.current.has(item.id)).map(item => item.id), messageId => live.current?.navigate('messages', { messageId }))
    seen.current = new Set(ids)
  }, [demo, enabled, receive])

  useEffect(() => {
    if (!enabled || isDemo || !live.current?.services.readMessageAlerts) return
    let cursor, running = false, retired = false, again = false, connected, pushEnabled = false
    const current = () => !retired && live.current?.identity === identity
    let dirty = false
    const socket = messageSocket(() => live.current.services.openMessageSocket({}), changed => { dirty ||= Boolean(changed); void check() })
    const check = async () => {
      if (!current() || document.hidden || navigator.onLine === false) return
      if (running) { again = true; return }
      running = true
      let refreshView = dirty
      dirty = false
      try {
        const result = await live.current.services.readMessageAlerts({ cursor, ...(refreshView && { recheckAssignments: true }) })
        if (!current() || document.hidden) { dirty ||= refreshView; return }
        cursor = result.cursor
        connected = Boolean(result.live)
        pushEnabled = Boolean(result.publicKey)
        if (connected) void socket.connect()
        else socket.stop()
        if (result.messages.length) {
          receive(result.messages, messageId => {
            if (current()) live.current.navigate('messages', { messageId })
          })
        }
        refreshView ||= result.messages.length > 0
        if (refreshView) {
          if (live.current.editing) deferredWake.current = () => { if (current()) dirty = true }
          else await live.current.refresh({ passive: true, recheckGrants: true })
          refreshView = false
        }
        if (supported() && !changing.current) {
          const binding = result.publicKey && await deviceState(result.bindings)
          if (current() && !changing.current) setDevice(result.publicKey ? { identity, binding, key: result.publicKey } : null)
        }
      } catch {
        // Keep the wake through failures without starting a polling loop.
        dirty ||= refreshView
      }
      finally {
        running = false
        if (again) { again = false; void check() }
      }
    }
    const wake = event => { if (event.data?.type === 'FITFINITY_NEW_MESSAGE') { dirty = true; void check() } }
    const visibility = event => {
      if (event.type === 'pageshow' && !event.persisted) return
      if (document.hidden || navigator.onLine === false) socket.stop()
      else if (connected && globalThis.WebSocket) void socket.connect()
      else if (connected !== false || pushEnabled) void check()
    }
    void check()
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('online', visibility)
    window.addEventListener('offline', visibility)
    window.addEventListener('pagehide', socket.stop)
    window.addEventListener('pageshow', visibility)
    navigator.serviceWorker?.addEventListener('message', wake)
    return () => {
      retired = true
      socket.stop()
      document.removeEventListener('visibilitychange', visibility)
      window.removeEventListener('online', visibility)
      window.removeEventListener('offline', visibility)
      window.removeEventListener('pagehide', socket.stop)
      window.removeEventListener('pageshow', visibility)
      navigator.serviceWorker?.removeEventListener('message', wake)
    }
  }, [enabled, identity, receive, isDemo])

  if (!enabled || !device || device.identity !== identity) return null
  return { binding: device.binding, enabled: Boolean(device.binding), busy: device.busy, async toggle() {
    if (changing.current) return
    changing.current = true
    setDevice({ ...device, busy: true })
    try {
      const binding = device.binding ? await disableDevice(services, device.binding) : await enableDevice(services, device.key)
      if (live.current?.identity !== identity) return
      setDevice({ ...device, binding })
      if (binding === false) notify({ tone: 'info', message: notificationHelp(navigator.userAgent) })
      else notify({ message: binding ? 'Device notifications enabled.' : 'Device notifications disabled.' })
    } catch {
      if (live.current?.identity === identity) {
        setDevice(device)
        notify({ tone: 'warning', message: 'Check your device notification settings.' })
      }
    } finally { if (live.current?.identity === identity) changing.current = false }
  } }
}
