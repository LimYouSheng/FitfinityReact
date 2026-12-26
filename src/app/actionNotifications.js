export function withMessage(notice, messageId, navigate) {
  return messageId && navigate ? { ...notice, messageId, viewMessage: () => navigate('messages', { messageId }) } : notice
}

export function scheduleNotification(subject, result) {
  const booking = subject === 'Session time' || subject === 'Trainer change'
  if (result.outcome === 'requested') {
    return { tone: 'info', message: booking ? 'Session change submitted for approval.' : 'Request submitted for approval.' }
  }
  const message = booking ? 'Session updated.' : subject === 'Fixed weekly schedule' ? 'Weekly schedule updated.' : 'Availability saved.'
  return { tone: 'success', message }
}

// A paged detail need not be in the portal snapshot. Use the original
// command for edits and leave creation feedback to the destination list.
export function catalogueNotification(label, { id, draft, statusOnly, removeMedia }) {
  if (!id) return null
  if (statusOnly) return draft.status === 'inactive'
    ? { tone: 'warning', message: `${label} deactivated.` }
    : { tone: 'success', message: `${label} reactivated.` }
  if (removeMedia) return { tone: 'warning', message: 'Exercise saved and attachment removed.' }
  return { tone: 'success', message: `${label} saved.` }
}

export function planNotification(previous, next) {
  if (previous.some(item => item.videoAttached && !next.find(entry => entry.id === item.id)?.videoAttached)) {
    return { tone: 'warning', message: 'Video removed. Exercise plan saved.' }
  }
  if (next.some(item => {
    const old = previous.find(entry => entry.id === item.id)
    return item.videoAttached && (!old?.videoAttached || item.video?.attachedAt !== old.video?.attachedAt)
  })) {
    return { tone: 'success', message: 'Video saved.' }
  }
  return { tone: 'success', message: 'Exercise plan saved.' }
}

export function batchApprovalNotice({ reviews }) {
  const count = Object.keys(reviews).length
  return { message: `Remuneration approved for ${count} trainer${count === 1 ? '' : 's'}.` }
}
