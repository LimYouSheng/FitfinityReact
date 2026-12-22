import { useContext, useEffect, useId, useState } from 'react'
import { RELOAD_APP } from '../app/appUpdates.js'
import { UpdateStatus } from './AppUpdateGate.jsx'
import ControlIcon from './ControlIcon.jsx'
import BusyLabel from './BusyLabel.jsx'

function UpdateIndicator() {
  const status = useContext(UpdateStatus)
  if (status === 'ready') return <button type="button" className="app-reload" aria-label="Update ready. Reload OneFitfinity"
    onClick={() => window.dispatchEvent(new Event(RELOAD_APP))}>
    <ControlIcon name="refresh" />
    <span className="update-copy"><strong>Update ready</strong><span className="update-tap">Tap to reload</span><span className="update-click">Click to reload</span></span>
  </button>
  if (status === 'checking') return <span role="status" className="update-check"><BusyLabel>Checking</BusyLabel></span>
  if (typeof status !== 'object') return null
  const { completed, total } = status
  return <span className="update-progress">
    <ControlIcon name="download" />
    <span className="update-copy">
      <span className="update-files"><strong>Updating</strong><span>{completed}/{total}</span></span>
      <progress aria-label="App files saved" max={total} value={completed} />
    </span>
  </span>
}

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

  if (phase === 'hidden') return <UpdateIndicator />
  return <span className="connection-indicator" data-state={phase} role="status" aria-label={phase === 'offline' ? 'No connection' : 'Connection restored'}>
    <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      {phase === 'offline' ? <><defs><clipPath id={`${id}-left`}><path d="M0 0H12L10 9l4 4-2 5v6H0Z" /></clipPath><clipPath id={`${id}-right`}><path d="M12 0H24V24H12v-6l2-5-4-4Z" /></clipPath></defs><g className="connection-cloud"><path clipPath={`url(#${id}-left)`} d="M6 18a4 4 0 0 1-.5-7.97A6.5 6.5 0 0 1 18 8a5 5 0 0 1 0 10Z" /></g><g className="connection-cloud connection-cloud-right"><path clipPath={`url(#${id}-right)`} d="M6 18a4 4 0 0 1-.5-7.97A6.5 6.5 0 0 1 18 8a5 5 0 0 1 0 10Z" /></g></> : <><circle cx="12" cy="12" r="9" /><path className="connection-tick" pathLength="1" d="m7.5 12 3 3 6-6" /></>}
    </svg>
    <span className="connection-caption">{phase === 'offline' ? 'You’re offline.' : 'Back online.'}</span>
  </span>
}
