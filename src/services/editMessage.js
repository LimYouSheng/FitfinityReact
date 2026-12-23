const messageId = prefix => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

export function appendSavedEditMessage(db, {
  actor, actorName = actor?.name, actorId = actor?.id, management = true,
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
  const createdAt = new Date().toISOString()
  db.messages.push({
    id,
    createdAt,
    ...(management ? { recipientRole: 'owner' } : {}),
    ...(trainerId ? { recipientTrainerId: trainerId, trainerId } : {}),
    ...(trainerIds ? { recipientTrainerIds: trainerIds } : {}),
    ...(clientId ? { clientId } : {}),
    ...(sessionId ? { sessionId } : {}),
    ...(exerciseId ? { exerciseId } : {}),
    ...(packageId ? { packageId } : {}),
    ...(contentId ? { contentId } : {}),
    ...(actorId ? { actorId } : {}),
    ...(actorName ? { actorName } : {}),
    title,
    body,
    kind,
    readBy: actor ? { [actor.id]: { readAt: createdAt } } : {},
  })
  return id
}

export function savedFields(patch) {
  return Object.keys(patch)
    .map(field => field.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase())
    .join(', ')
}
