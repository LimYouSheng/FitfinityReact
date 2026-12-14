import ControlIcon from './ControlIcon.jsx'

export default function RecordLink({ className = '', ...props }) {
  return <button type="button" className={`action-icon record-link ${className}`} {...props}>
    <ControlIcon name="next" />
  </button>
}
