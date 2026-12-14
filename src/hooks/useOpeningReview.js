import { useLayoutEffect, useRef, useState } from 'react'

/** Show the surface immediately. Closing it releases the opener even if the read never settles. */
export default function useOpeningReview(disabled = false, identity = '') {
  const active = useRef(null)
  const [pending, setPending] = useState(false)
  useLayoutEffect(() => () => active.current?.abort(), [disabled, identity])
  const cancel = () => active.current?.abort()
  const read = async load => {
    if (disabled || active.current) return null
    const controller = new AbortController()
    active.current = controller
    setPending(true)
    const { signal } = controller
    const closed = new Promise(resolve => signal.addEventListener('abort', () => resolve(null), { once: true }))
    try {
      const value = await Promise.race([load(signal), closed])
      return signal.aborted ? null : value
    } finally {
      if (active.current === controller) {
        active.current = null
        setPending(false)
      }
    }
  }
  return { pending, read, cancel }
}
