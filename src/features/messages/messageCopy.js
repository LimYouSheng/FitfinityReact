// Format only the receipt projected for this reader. Looking up today's booking,
// Trainer or client could disclose a reassignment or rewrite the event's history.
const timing = /^(\d{2}\/\d{2}\/\d{4}) · (\d\d:\d\d)–(\d\d:\d\d)$/
const period = /^\d{2}\/\d{2}\/\d{4} – \d{2}\/\d{2}\/\d{4}$/
const join = new Intl.ListFormat('en', { type: 'conjunction' })
const plural = (n, word) => `${n} ${word}${Number(n) === 1 ? '' : 's'}`

export function isSlotChange(line) {
  const parts = line.split(' → ')
  return parts.length === 2 && parts.every(value => value === 'Open' || timing.test(value))
}

function bookingChange(actor, name, first) {
  const [from, to] = first.split(' → ')
  const before = timing.exec(from)
  const after = timing.exec(to)
  if (to === 'Open') return `${actor} postponed ${name}’s session without setting a new date.`
  if (!after) return `${actor} updated ${name}’s session.`
  if (from === 'Open') return `${actor} scheduled ${name}’s session for ${after[1]} at ${after[2]}.`
  if (!before) return `${actor} updated ${name}’s session on ${after[1]}.`
  if (before[1] !== after[1]) return `${actor} moved ${name}’s session from ${before[1]} at ${before[2]} to ${after[1]} at ${after[2]}.`
  if (before[2] === after[2]) return `${actor} changed the end of ${name}’s session on ${after[1]} from ${before[3]} to ${after[3]}.`
  return `${actor} moved ${name}’s session from ${before[2]} to ${after[2]} on ${after[1]}.`
}

function accessChange(actor, name, lines) {
  const changes = lines.map(line => /^(.+) · (Enabled|Disabled)$/.exec(line)).filter(Boolean)
  if (changes.length !== 1) return `${actor} updated ${changes.length ? changes.length + ' ' : ''}permissions for ${name || 'you'}.`
  const [, permission, state] = changes[0]
  const grant = state === 'Enabled' ? `granted ${name || 'you'}` : `removed ${name ? name + '’s' : 'your'}`
  return `${actor} ${grant} permission to ${permission.toLowerCase()}.`
}

function planChange(actor, name, heading, lines) {
  const date = timing.exec(lines[0])?.[1]
  const when = date ? ' for ' + date : ''
  const plan = name + '’s exercise plan' + when
  if (heading === 'Exercise plan cleared') return `${actor} cleared ${plan}.`
  if (heading === 'Exercise plan copied') return `${actor} copied a previous plan into ${name}’s session${when}.`
  const added = lines.filter(line => line.startsWith('Added · ')).length
  const removed = lines.filter(line => line.startsWith('Removed · ')).length
  const changes = []
  if (added) changes.push('added ' + plural(added, 'exercise'))
  if (removed) changes.push('removed ' + plural(removed, 'exercise'))
  if (changes.length === 1) return `${actor} ${changes[0]} ${added ? 'to' : 'from'} ${plan}.`
  if (changes.length) return `${actor} ${join.format(changes)} in ${plan}.`
  return `${actor} updated ${plan}.`
}

function purchase(actor, name, first, lines, trainer, newClient) {
  const count = /^(\d+) sessions? · \d+ days?$/.exec(first)?.[1]
  const terms = count ? count + '-session ' : ''
  const assigned = trainer ? 'you' : lines.find(line => line.startsWith('Package Trainer · '))?.slice('Package Trainer · '.length)
  const target = assigned && !(trainer && actor === 'You') ? assigned : ''
  if (newClient) return target
    ? `${actor} added ${name} and assigned the ${terms}package to ${target}.`
    : `${actor} added ${name} with a ${terms}package.`
  return `${actor} added a ${terms}package for ${name}${target ? ' and assigned it to ' + target : ''}.`
}

function shortCopy(message, user) {
  const { title, kind } = message
  const body = message.body ?? ''
  const [, heading, name] = title.match(/^(.+?)(?:(?: · |: )(.+))?$/s) ?? ['', title]
  const lines = body.split('\n')
  const [first, second] = lines
  const trainer = user.role === 'trainer'
  const actor = message.actorId && message.actorId === user.id ? 'You' : message.actorName
  const who = name ? name + '’s' : 'your'
  const copy = (sentence, details = lines, label = heading) => ({ heading: label, sentence, details: details.join('\n') })
  if (kind === 'renewal' && name) {
    const remaining = /^(\d+) sessions? remaining$/.exec(second)?.[1]
    if (remaining) return copy(remaining === '0' ? `${name} used the last session in this package.`
      : `${name} had ${plural(remaining, 'session')} left in this package.`, lines, title)
  }
  if (kind === 'session_reassigned' && timing.test(first)) return copy('This session is no longer assigned to you.', [first])
  if (kind === 'client_assignment' && trainer && title === 'Client reassigned') return copy('This client is no longer assigned to you.', [])
  if (kind === 'package_updated' && title === 'Schedule updated' && trainer) return copy('Your assigned bookings changed.', [])
  if (message.request && message.status === 'pending') {
    const requested = actor || first.match(/^Requested by (.+)$/)?.[1]
    if (requested) return copy(`${requested} requested a change to ${name ? who + ' ' : 'the '}${({
      session_time: 'session time', session_trainer: 'session trainer', fixed_weekly_schedule: 'weekly schedule',
      trainer_availability: 'availability', session_postpone: 'booking date',
    })[message.request.type] || 'schedule'}.`, [], title)
  }
  if (!actor) return null
  const facts = lines.filter(line => !['Updated', 'Approved', 'Reactivated', 'Deactivated', 'Deleted', 'Postponed', 'Reassigned']
    .some(verb => line === verb + ' by ' + message.actorName))
  if (kind === 'trainer_permissions' || kind === 'admin_permissions') {
    const flags = facts.filter(line => / · (Enabled|Disabled)$/.test(line))
    if (!flags.length) return copy(`${actor} updated ${who} permissions.`, facts)
    return copy(accessChange(actor, name, flags), flags.length === 1 ? [] : flags)
  }
  if (kind === 'remuneration_approval' || kind === 'remuneration_batch') {
    const recipient = trainer ? 'your ' : name ? who + ' ' : ''
    const cycle = period.test(first) ? ' for ' + first : ''
    return copy(`${actor} approved ${recipient}remuneration${cycle}.`, cycle ? facts.slice(1) : facts)
  }
  if (kind === 'trainer_rates') return copy(`${actor} updated ${who} session rates.`, facts)
  if (kind === 'assignment' && /^\d+ sessions? reassigned to you$/.test(title)) {
    return copy(`${actor} assigned ${title.split(' reassigned')[0]} to you.`, [], 'Sessions reassigned')
  }
  if (kind === 'client_status' && / (re)?activated$| deactivated$/.test(title)) {
    const action = title.split(' ').at(-1)
    return copy(`${actor} ${action} ${title.slice(0, -action.length - 1)}’s client profile.`, facts, 'Client ' + action)
  }
  if (kind === 'package_updated' && title === 'Package session deletion undone') {
    const count = body.match(/ · (\d+) upcoming sessions?\./)?.[1]
    const restored = count ? plural(count, 'upcoming session') : 'the deleted sessions'
    return copy(`${actor} restored ${restored}${first === 'Package reactivated.' ? ' and reactivated the package' : ''}.`,
      facts.filter(line => !line.startsWith('Restored by ') && line !== 'Package reactivated.'))
  }
  if (!name) return null
  if (heading === 'New client and package' || kind === 'package_added') {
    const sentence = purchase(actor, name, first, lines, trainer, heading === 'New client and package')
    return copy(sentence, period.test(second) ? ['Validity · ' + second] : facts)
  }
  if (kind === 'client_created' && heading === 'New client' && first === 'Package pending') return copy(`${actor} added ${name} without a package.`, [])
  if (['session_completed', 'session_corrected', 'session_no_show'].includes(kind)) {
    const number = body.match(/^Session · (\d+)$/m)?.[1]
    const session = number ? 'session ' + number + ' for ' + name : name + '’s session'
    const text = kind === 'session_corrected' ? `changed ${name}’s attendance from Late / No-show to Completed`
      : kind === 'session_no_show' ? `marked ${session} as Late / No-show` : `completed ${session}`
    return copy(`${actor} ${text}.`, facts.filter(line => line !== 'Late / No-show changed to Completed.' &&
      (kind === 'session_corrected' || !line.startsWith('Session · '))))
  }
  if (kind === 'session_plan') return copy(planChange(actor, name, heading, lines), facts)
  if (kind === 'session_time_update' || kind === 'session_update' || heading === 'Session details saved') {
    return copy(bookingChange(actor, name, first), facts,
      heading === 'Session details saved' ? (first.startsWith('Open → ') ? 'Session scheduled' : 'Session updated') : heading)
  }
  if (kind === 'session_transfer' || kind === 'client_assignment') {
    const what = kind === 'session_transfer' ? 'session' : 'package'
    const incoming = trainer && (kind !== 'session_transfer' || !message.trainerId || user.trainerId === message.trainerId)
    const to = incoming ? 'you' : facts.find(line => line.includes(' → ') && !isSlotChange(line))?.split(' → ')[1]
    const time = !incoming && kind === 'session_transfer' && facts.find(isSlotChange)
    const details = time ? facts.filter(line => line !== time.split(' → ')[1]) : facts
    const change = !time ? '' : time.startsWith('Open → ') ? ' and scheduled it'
      : time.endsWith(' → Open') ? ' and cleared its date and time' : ' and rescheduled it'
    return copy(`${actor} reassigned ${who} ${what}${to ? ' to ' + to : ''}${change}.`, incoming && kind === 'session_transfer' ? [first] : details)
  }
  if (kind === 'schedule_update') {
    const moved = body.match(/^(\d+ sessions?) moved\.$/m)?.[1]
    return copy(`${actor} updated ${who} weekly schedule${moved ? ' and moved ' + moved : ''}.`, facts)
  }
  if (kind === 'package_updated') {
    const deleted = first.match(/^(\d+ upcoming sessions?) deleted/)?.[1]
    const verb = heading === 'Package reactivated' ? 'reactivated' : 'deactivated'
    const details = deleted && !deleted.startsWith('0 ') ? facts.slice(1) : facts
    if (heading === 'Package sessions deleted') return copy(`${actor} deleted ${deleted || 'upcoming sessions'} from ${who} package.`, details)
    if (['Package deactivated', 'Package reactivated'].includes(heading)) return copy(`${actor} ${verb} ${who} package${deleted && !deleted.startsWith('0 ') ? ' and deleted ' + deleted : ''}.`, details)
  }
  if (kind === 'health_update' && /^(?:\d+ health forms? imported as draft|Health form completed|All required health forms completed|Assessment recorded)$/.test(heading)) {
    const client = title.split(' · ').at(-1)
    const imported = heading.match(/^(\d+ health forms?) imported/)?.[1]
    const action = imported ? `imported ${imported} as ${imported === '1 health form' ? 'a draft' : 'drafts'}` : heading.startsWith('Assessment') ? 'recorded an assessment'
      : heading.startsWith('All required') ? 'completed all required health forms' : 'completed a health form'
    return copy(`${actor} ${action} for ${client}.`, title.split(' · ').slice(1, -1))
  }
  const updated = {
    __proto__: null,
    'Client details saved': 'profile', 'Coaching notes updated': 'coaching notes', 'Trainer details saved': 'profile',
    'Admin profile updated': 'profile', 'Availability updated': 'availability',
  }[heading]
  if (updated) {
    const changed = first.startsWith('Changed · ') ? first.slice(10) : ''
    const fields = changed.split(', ').map(field => field.toLowerCase() === 'phone' ? 'phone number' : field.toLowerCase())
    const short = changed && fields.length <= 3
    const summary = short ? join.format(fields) : updated
    return copy(`${actor} updated ${who} ${summary}.`, short ? facts.slice(1) : facts)
  }
  const actions = {
    __proto__: null,
    'Trainer deactivated': 'deactivated the trainer account for', 'Trainer reactivated': 'reactivated the trainer account for',
    'Admin deactivated': 'deactivated the admin account for', 'Admin reactivated': 'reactivated the admin account for',
    'New trainer created': 'created a trainer account for', 'Admin created': 'created an admin account for',
    'Authenticator reset': 'reset the authenticator for', 'Exercise saved': 'saved the exercise',
    'Package created': 'created the package template', 'Package updated': 'updated the package template', 'Content saved': 'saved',
  }[heading]
  if (actions) return copy(`${actor} ${actions} ${name}.`, facts)
  return null
}

/** Retain original detail and avoid inventing facts for legacy or unrecognised receipts. */
export function messageCopy(message, user) {
  const known = shortCopy(message, user)
  if (known) return known
  const { title } = message
  const lines = (message.body ?? '').split('\n')
  const sentence = lines.find(line => /^[^\n]{1,180}[.!?]$/.test(line) && !line.includes(' → ') && !line.startsWith('Request ')) ?? ''
  return { heading: title, sentence, details: lines.filter(line => line !== sentence).join('\n') }
}
