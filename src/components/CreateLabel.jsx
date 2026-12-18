import BusyLabel from './BusyLabel.jsx'

/** Reserve the spinner space without changing the label or shifting the button. */
export default function CreateLabel({ busy }) {
  return <span className="create-label">Create{busy && <BusyLabel />}</span>
}
