import { clientIsActive, clientPending } from '../app/clientActivity.js'
import StatusBadge from './StatusBadge.jsx'

export function sessionClientLabel(client) {
  return client && !clientPending(client) && !clientIsActive(client) ? 'Client inactive' : ''
}

export default function SessionClientBadge({ label }) {
  return label && <StatusBadge tone="neutral">{label}</StatusBadge>
}
