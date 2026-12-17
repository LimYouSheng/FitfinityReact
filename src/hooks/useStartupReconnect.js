import { useEffect } from 'react'

const delays = [2000, 5000, 15000, 30000]

// A blocked first read has no navigation controls to recover it. A browser can
// also stay "online" throughout an outage, or signal online before DNS recovers.
export default function useStartupReconnect(blocked, refresh) {
  useEffect(() => {
    if (!blocked) return
    let active = true, pending = false, step = 0, timer
    // Connectivity hints can stay stale after a PWA resumes. Keep one slow
    // foreground probe even if the browser never announces reconnection.
    const available = () => active && !document.hidden
    const schedule = () => {
      clearTimeout(timer)
      if (available() && !pending) timer = setTimeout(reconnect, navigator.onLine === false ? delays.at(-1) : delays[step])
    }
    async function reconnect() {
      clearTimeout(timer)
      if (!available() || pending) return
      pending = true
      try {
        await refresh({ waitForBackground: true })
      } catch (error) {
        if (error.code !== 'NETWORK_ERROR') return
        pending = false
        step = Math.min(step + 1, delays.length - 1)
        schedule()
      }
    }
    const pause = () => { clearTimeout(timer); step = 0 }
    const offline = () => { pause(); schedule() }
    const returned = () => { if (document.hidden) pause(); else void reconnect() }
    window.addEventListener('online', reconnect)
    window.addEventListener('offline', offline)
    document.addEventListener('visibilitychange', returned)
    schedule()
    return () => {
      active = false
      pause()
      window.removeEventListener('online', reconnect)
      window.removeEventListener('offline', offline)
      document.removeEventListener('visibilitychange', returned)
    }
  }, [blocked, refresh])
}
