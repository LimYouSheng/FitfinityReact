import ControlIcon from './ControlIcon.jsx'
import BusyLabel from './BusyLabel.jsx'

export function DeactivateMenuItem({ label, busy, disabled, checking, onClick }) {
  return <button type="button" className="profile-menu-danger" disabled={disabled || busy} onClick={onClick}>
    {busy ? <BusyLabel>{checking}</BusyLabel> : <>{label}<ControlIcon name="bin" /></>}
  </button>
}

export default function LifecycleAction({ label, add = false, disabled, busy, onClick }) {
  return <button type="button" className={`action-icon lifecycle-action ${add ? 'text-action' : 'danger-button'}`}
    title={label} aria-label={label} disabled={busy || disabled} onClick={onClick}>
    {busy ? <BusyLabel /> : <ControlIcon name={add ? 'plus' : 'bin'} />}
  </button>
}
