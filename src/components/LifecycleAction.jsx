import ControlIcon from './ControlIcon.jsx'
import BusyLabel from './BusyLabel.jsx'

export function DeactivateMenuItem({ label, busy, disabled, checking, onClick }) {
  return <button type="button" className="profile-menu-danger" aria-label={busy ? checking : label} title={label} disabled={disabled || busy} onClick={onClick}>
    {busy ? <BusyLabel>{checking}</BusyLabel> : <><span className="profile-action-name">{label}</span><svg className="control-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><circle cx="9" cy="7.5" r="4"/><path d="M2 20v-1a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v1M16.5 10h6"/></svg></>}
  </button>
}

export default function LifecycleAction({ label, add = false, disabled, busy, onClick }) {
  return <button type="button" className={`action-icon lifecycle-action ${add ? 'text-action' : 'danger-button'}`}
    title={label} aria-label={label} disabled={busy || disabled} onClick={onClick}>
    {busy ? <BusyLabel /> : <ControlIcon name={add ? 'plus' : 'bin'} />}
  </button>
}
