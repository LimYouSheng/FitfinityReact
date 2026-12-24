import AnchoredHelp from './AnchoredHelp.jsx'
import LoadingIndicator from './LoadingIndicator.jsx'
import { permissionHelp } from '../app/permissionHelp.js'

function Help({ label }) {
  const [actions, on, off, note] = permissionHelp[label]
  return <AnchoredHelp label={label} icon={
    <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round">
      <circle cx="10" cy="10" r="8.1"/><path d="M10 9.3v4.3"/><circle cx="10" cy="6.2" r="1" fill="currentColor" stroke="none"/>
    </svg>
  }>
    <ul>{actions.map(action => <li key={action}>{action}</li>)}</ul>
    <dl><dt>Checked</dt><dd>{on}</dd><dt>Unchecked</dt><dd>{off}</dd></dl>
    {note && <p>{note}</p>}
  </AnchoredHelp>
}

export default function ApprovalSetting({ loading = false, label, description, checked, disabled = false, onChange }) {
  return <div className="approval-setting">
    <label className="permission-choice">
      {loading ? <LoadingIndicator variant="spinner" label={`Loading ${label.toLowerCase()} requirement…`}/> : <input autoComplete="off" type="checkbox" checked={checked} disabled={disabled} onChange={event => onChange?.(event.target.checked)}/>}
      <span>{label}{description && <small>{description}</small>}</span>
    </label>
    {!loading && <Help label={label}/>}
  </div>
}
