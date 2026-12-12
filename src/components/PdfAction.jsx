import BusyLabel from './BusyLabel.jsx'
import ControlIcon from './ControlIcon.jsx'

export default function PdfAction({ icon = 'share', label, title = label, disabled, busy = false, onClick }) {
  return <button type="button" className="secondary-button small pdf-action" aria-label={label} title={title}
    disabled={disabled || busy} aria-busy={busy} onClick={onClick}>
    {busy ? <BusyLabel /> : <ControlIcon name={icon} />}
  </button>
}
