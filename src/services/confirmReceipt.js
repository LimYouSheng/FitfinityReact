// A failed transport can lose a successful reply. Only the original request's
// read-only receipt endpoint may be polled. The deadline includes response bodies.
export function interruptedWrite(error) {
  return error.requestMethod === 'POST' && error.code === 'NETWORK_ERROR' ||
    error.status >= 500 || error.code === 'SAVE_PENDING' || error.code === 'INVITATION_BUSY' || error.code === 'API_RESPONSE'
}

export async function confirmReceipt(read, active, delays = [0, 500, 1500]) {
  const controller = new AbortController()
  let timer
  const deadline = new Promise(resolve => {
    timer = setTimeout(() => { controller.abort(); resolve(null) }, 10000)
  })
  try {
    for (const delay of delays) {
      if (delay) await Promise.race([new Promise(resolve => setTimeout(resolve, delay)), deadline])
      if (!active() || controller.signal.aborted) return null
      try {
        const receipt = await Promise.race([read(controller.signal), deadline])
        if (receipt?.found) return receipt
      } catch (error) {
        if (controller.signal.aborted) return null
        if (error.status >= 400 && error.status < 500 && error.status !== 429 || error.code === 'SESSION_CHANGED') throw error
      }
    }
    return null
  } finally { clearTimeout(timer) }
}
