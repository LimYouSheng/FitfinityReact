import { useEffectEvent, useLayoutEffect } from 'react'

// A review can disappear on an authority change without calling its Close handler.
export default function useClientReviewGuard(open, onEditing) {
  const report = useEffectEvent(editing => onEditing(editing))
  useLayoutEffect(() => {
    if (!open) return
    report(true)
    return () => report(false)
  }, [open])
}
