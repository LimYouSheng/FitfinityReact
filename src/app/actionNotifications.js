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

export function exerciseNotification(previous, saved) {
  if (!previous) return { tone: 'success', message: 'Exercise created.' }
  if (previous.status !== saved.status) return saved.status === 'inactive'
    ? { tone: 'warning', message: 'Exercise deactivated.' }
    : { tone: 'success', message: 'Exercise reactivated.' }
  if (previous.media && !saved.media) return { tone: 'warning', message: 'Attachment removed. Exercise saved.' }
  return { tone: 'success', message: 'Exercise saved.' }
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
