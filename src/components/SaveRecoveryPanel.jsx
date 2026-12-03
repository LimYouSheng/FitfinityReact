import Panel from './Panel.jsx'
import FailureFeedback from './FailureFeedback.jsx'

/** Presentation only: callers retain the original command and its recovery guards. */
export default function SaveRecoveryPanel({ title, notice = '', children }) {
  return <Panel className="recovery-panel">
    <div className="section-head"><h2>{title}</h2></div>
    <FailureFeedback error={`Save not confirmed. Use Save to check the original request before making another change.${notice ? ` ${notice}` : ''}`} />
    {children}
  </Panel>
}
