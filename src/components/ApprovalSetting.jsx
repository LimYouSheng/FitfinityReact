import LoadingIndicator from './LoadingIndicator.jsx'
export default function ApprovalSetting({ loading = false, label, checked, disabled = false, onChange }) {
  return (
    <label className="approval-setting">
      {loading ? <LoadingIndicator label={`Loading ${label.toLowerCase()} requirement…`} /> : <input autoComplete="off" type="checkbox" checked={checked} disabled={disabled} onChange={event => onChange?.(event.target.checked)} />}
      <span>{label}</span>
    </label>
  )
}
