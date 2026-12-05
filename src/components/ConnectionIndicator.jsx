import { useEffect, useId, useState } from 'react'

export default function ConnectionIndicator({ offline }) {
  const id = useId()
  const [phase, setPhase] = useState(offline ? 'offline' : 'hidden')
  if (offline && phase !== 'offline') setPhase('offline')
  else if (!offline && phase === 'offline') setPhase('restored')

  useEffect(() => {
    if (phase !== 'restored') return
    const timer = setTimeout(() => setPhase('hidden'), 2000)
    return () => clearTimeout(timer)
  }, [phase])

  if (phase === 'hidden') return null
  return <span className="connection-indicator" data-state={phase} role="status" aria-label={phase === 'offline' ? 'No connection' : 'Connection restored'}>
    <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      {phase === 'offline' ? <><defs><clipPath id={`${id}-left`}><path d="M0 0H12L10 9l4 4-2 5v6H0Z" /></clipPath><clipPath id={`${id}-right`}><path d="M12 0H24V24H12v-6l2-5-4-4Z" /></clipPath></defs><g className="connection-cloud"><path clipPath={`url(#${id}-left)`} d="M6 18a4 4 0 0 1-.5-7.97A6.5 6.5 0 0 1 18 8a5 5 0 0 1 0 10Z" /></g><g className="connection-cloud connection-cloud-right"><path clipPath={`url(#${id}-right)`} d="M6 18a4 4 0 0 1-.5-7.97A6.5 6.5 0 0 1 18 8a5 5 0 0 1 0 10Z" /></g></> : <><circle cx="12" cy="12" r="9" /><path className="connection-tick" pathLength="1" d="m7.5 12 3 3 6-6" /></>}
    </svg>
    {phase === 'offline' && <span className="connection-caption">Looks like you might be offline...</span>}
  </span>
}
