import { useCallback, useLayoutEffect, useRef } from 'react'

/** Bind an opening review to this enabled record; later edits cannot revive it. */
export default function useReviewLifetime(disabled, identity = '') {
  const lifetime = useRef(null)
  // A tap or picker return can reach the newly mounted control before a
  // passive effect runs. Bind and retire the record in the same commit.
  useLayoutEffect(() => {
    lifetime.current = {}
    return () => { lifetime.current = null }
  }, [disabled, identity])
  return useCallback(() => {
    const started = lifetime.current
    return () => started !== null && lifetime.current === started
  }, [])
}
