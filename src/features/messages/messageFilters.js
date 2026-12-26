import { messageCopy } from './messageCopy.js'
import { searchKey } from '../../utils/validation.js'
import { businessClock } from '../../app/clock.js'

// Stable UI categories classify adapter records, never message title text.
export const MESSAGE_CATEGORIES = [
  { key: 'all', label: 'All' },
  { key: 'renewals', label: 'Renewals' },
  { key: 'approvals', label: 'Approvals' },
  { key: 'sessions', label: 'Sessions' },
  { key: 'people', label: 'Clients & Trainers' },
  { key: 'remuneration', label: 'Remuneration' },
  { key: 'updates', label: 'Updates' },
]

export function messageCategory(message) {
  if (message.category !== 'all' && MESSAGE_CATEGORIES.some(item => item.key === message.category)) return message.category
  const kind = message.kind ?? ''
  if (kind === 'renewal') return 'renewals'
  if (message.remunerationCycle || kind.startsWith('remuneration')) return 'remuneration'
  if (message.request || message.requestId || kind.endsWith('_request') || ['request_decision', 'admin_operation_decision'].includes(kind)) return 'approvals'
  if (message.sessionId || kind === 'session' || kind.startsWith('session_') || kind === 'schedule_update') return 'sessions'
  if (kind.startsWith('client_') || kind.startsWith('trainer_') || kind === 'assignment' || kind === 'availability_update') return 'people'
  return 'updates'
}

function dateKey(value, timeZone) {
  const text = String(value ?? '')
  if (!timeZone || /^\d{4}-\d{2}-\d{2}$/.test(text)) return text.slice(0, 10)
  const timestamp = new Date(text)
  return Number.isFinite(timestamp.getTime()) ? businessClock(timestamp, timeZone).date : ''
}

export function filterMessages(messages, { query = '', from = '', to = '', category = 'all', timeZone, user } = {}) {
  const term = searchKey(query)

  return messages.filter(message => {
    if (category === 'renewals' && ['renewed', 'removed'].includes(message.renewalStatus)) return false
    if (category !== 'all' && messageCategory(message) !== category) return false
    if (term) {
      const shown = user && message.title ? messageCopy(message, user) : null
      const content = [message.title, message.body, shown?.heading, shown?.sentence].join(' ')
      if (!searchKey(content).includes(term)) return false
    }
    const createdDate = dateKey(message.createdAt, timeZone)

    if (from && createdDate < from) return false
    if (to && createdDate > to) return false
    return true
  })
}
