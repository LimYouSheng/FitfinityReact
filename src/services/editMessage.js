const messageId = prefix => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

export function appendSavedEditMessage(db, {
  actorName,
  title,
  body,
  clientId,
  trainerId,
  trainerIds,
  sessionId,
  exerciseId,
  packageId,
  contentId,
  kind = 'saved_edit',
}) {
  db.messages ??= []
  const id = messageId('saved-edit')
  db.messages.push({
    id,
    createdAt: new Date().toISOString(),
    recipientRole: 'owner',
    ...(trainerId ? { recipientTrainerId: trainerId, trainerId } : {}),
    ...(trainerIds ? { recipientTrainerIds: trainerIds } : {}),
    ...(clientId ? { clientId } : {}),
    ...(sessionId ? { sessionId } : {}),
    ...(exerciseId ? { exerciseId } : {}),
    ...(packageId ? { packageId } : {}),
    ...(contentId ? { contentId } : {}),
    ...(actorName ? { actorName } : {}),
    title,
    body,
    kind,
    readBy: {},
  })
  return id
}

export function savedFields(patch) {
  return Object.keys(patch)
    .map(field => field.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase())
    .join(', ')
}
