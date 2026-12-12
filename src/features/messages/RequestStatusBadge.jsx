import StatusBadge from '../../components/StatusBadge.jsx'

const STATES = {
  completed: { label: 'Completed', tone: 'green' },
  pending: { label: 'Pending', tone: 'amber' },
  approved: { label: 'Approved', tone: 'green' },
  rejected: { label: 'Rejected', tone: 'red' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
  superseded: { label: 'Superseded', tone: 'neutral' },
  reversed: { label: 'Undone', tone: 'neutral' },
}

const EMAIL_STATES = { trainer_email_verification: 'pending', trainer_email_completed: 'completed', trainer_email_cancelled: 'cancelled', trainer_email_superseded: 'superseded' }

export default function RequestStatusBadge({ message }) {
  const isRequest = message.request || message.requestId || message.kind?.endsWith('_request') || message.kind === 'request_decision' || message.kind === 'remuneration_approval'
  const state = STATES[EMAIL_STATES[message.kind] ?? (isRequest ? message.status : undefined)]
  if (!state) return null
  return <StatusBadge tone={state.tone} className="request-status"><span className="request-status-dot" aria-hidden="true" />{state.label}</StatusBadge>
}
