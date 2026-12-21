// The socket carries only an invalidation signal. All inbox reads still require a session.
export function messageSocket(ticket, check) {
  let socket, retry, connecting = false, failures = 0, generation = 0
  const available = () => !document.hidden && navigator.onLine !== false
  function reconnect() {
    if (!available() || retry) return
    const delay = Math.min(60000, 1000 * 2 ** Math.min(failures++, 6))
    retry = setTimeout(() => { retry = null; void connect() }, delay + Math.random() * 500)
  }
  async function connect() {
    if (connecting || socket || retry || !available() || !globalThis.WebSocket) return
    const attempt = generation
    connecting = true
    try {
      const grant = await ticket()
      if (attempt !== generation || !available()) return
      const client = new WebSocket(grant.url, ['fitfinity-v1', 'ticket.' + grant.ticket])
      socket = client
      client.onopen = () => {
        if (socket !== client) return
        failures = 0
        check() // Cover commits between the snapshot and connection registration.
      }
      client.onmessage = event => {
        if (socket === client && event.data === 'messages') check(true)
      }
      client.onclose = () => {
        if (socket !== client) return
        socket = null
        reconnect()
      }
    } catch (error) {
      if (attempt === generation && error.code !== 'SESSION_EXPIRED' && error.code !== 'SOCKET_DISABLED') reconnect()
    } finally {
      if (attempt === generation) connecting = false
    }
  }
  function stop() {
    generation++
    clearTimeout(retry)
    retry = null
    connecting = false
    const retired = socket
    socket = null
    retired?.close()
  }
  return { connect, stop }
}
