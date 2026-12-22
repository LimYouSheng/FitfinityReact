import { useMemo, useSyncExternalStore } from 'react'

/** Share one media subscription per screen, including when a tablet rotates. */
export default function useSessionLayout(query) {
  const layout = useMemo(() => {
    const media = window.matchMedia(query)
    return {
      matches: () => media.matches,
      subscribe(update) {
        media.addEventListener('change', update)
        return () => media.removeEventListener('change', update)
      },
    }
  }, [query])
  return useSyncExternalStore(layout.subscribe, layout.matches, () => false)
}
