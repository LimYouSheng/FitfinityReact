import { useEffect } from 'react'

const delays = [2000, 5000, 15000, 30000]

// A blocked first read has no navigation controls to recover it. A browser can
// also stay "online" throughout an outage, or signal online before DNS recovers.
export default function useStartupReconnect(blocked, refresh) {
  useEffect(() => {
    if (!blocked) return
    let active = true, pending = false, step = 0, timer
    const available = () => active && !document.hidden && navigator.onLine !== false
    const schedule = () => {
      clearTimeout(timer)
      if (available() && !pending) timer = setTimeout(reconnect, delays[step])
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
    const returned = () => { if (document.hidden) pause(); else void reconnect() }
    window.addEventListener('online', reconnect)
    window.addEventListener('offline', pause)
    document.addEventListener('visibilitychange', returned)
    schedule()
    return () => {
      active = false
      pause()
      window.removeEventListener('online', reconnect)
      window.removeEventListener('offline', pause)
      document.removeEventListener('visibilitychange', returned)
    }
  }, [blocked, refresh])
}
