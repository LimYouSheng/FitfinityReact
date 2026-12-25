import { ApiError } from './apiClient.js'
import { reconciledCommand } from './apiCommand.js'

function verified(value, input) {
  if (!value || value.kind !== input.kind || !/^[0-9a-f]{64}$/.test(value.expected) ||
      value.expected !== input.expected || input.recordingVersion !== value.inputs?.recordingVersion || !value.inputs?.client?.name ||
      (input.kind === 'progress' ? value.inputs.client.id !== input.targetId || value.inputs.client.reportPackageId !== input.purchaseId || !Array.isArray(value.inputs.client.strengthProgress)
        : value.inputs.session?.id !== input.targetId || value.inputs.session.packageId !== input.purchaseId || typeof value.inputs.summary !== 'string' || !Array.isArray(value.inputs.videos) ||
          value.inputs.videos.length !== input.videoIds.length || input.videoIds.some(id => !value.inputs.videos.some(video => video?.id === id)))) {
    throw new ApiError('API_RESPONSE', 'The report content could not be verified. Reload before sharing.')
  }
  return value
}

const reportScope = ({ kind, targetId, purchaseId, includeSummary, recordingVersion, videoIds }) =>
  JSON.stringify([kind, targetId, purchaseId, includeSummary, recordingVersion, videoIds])

export function reportSharingCommands(http, actionSession) {
  // A report check verifies access and may recover a historical proposal.
  // It cannot launch a share, create a proposal or write the share audit.
  // Retain its key in this login without holding an app update for a read.
  const checks = new Set()
  http.onSessionClear?.(() => { for (const retire of [...checks]) retire() })
  const authorization = {
    ...http,
    holdUpdate(retire) {
      checks.add(retire)
      return () => checks.delete(retire)
    },
  }
  const command = reconciledCommand(authorization, actionSession, {
    scopeFor: reportScope,
    label: 'Report sharing', path: () => '/api/report-sharing', receiptPath: '/api/report-sharing',
    roles: ['owner', 'admin', 'trainer'], validate: verified,
    definitiveReceiptRejection: error => error.code === 'forbidden' && error.status === 403 ||
      error.code === 'state_conflict' && error.status === 409,
  })
  const check = async (input, generation, retryOnly = false) => {
    try { return await command(input, generation, { retryOnly }) }
    finally {
      // Only idle checks may be evicted. An older selection then needs a
      // fresh review and cannot inherit another report's permission.
      for (const old of command.pendingInputs(generation).slice(0, -8)) {
        command.retireForGrantLoss(generation, reportScope(old))
      }
    }
  }
  return {
    async prepare({ background = false, ...selection }, generation) {
      const { user } = await actionSession(generation)
      // Opening an Admin dialog only reviews the current selection.
      if (background) {
        const adminReview = user.role === 'admin' && (selection.videoIds?.length === 0 ||
          selection.videoIds?.length && Number.isSafeInteger(selection.recordingVersion) && selection.recordingVersion > 0)
        if (selection.kind !== 'session' || (!adminReview && !['owner', 'trainer'].includes(user.role))) throw new ApiError('forbidden', 'Review this report before sharing.', 403)
        const post = (path, body) => http.post(path, body, { csrf: true, idempotencyKey: crypto.randomUUID(), expectedGeneration: generation })
        const review = await post('/api/report-sharing/review', selection)
        const input = { ...selection, expected: review?.expected, at: new Date().toISOString() }
        verified(review, input)
        if (adminReview) {
          if (selection.videoIds.length && typeof review.directRecordingShare !== 'boolean') throw new ApiError('API_RESPONSE', 'Recording permission could not be verified.')
          return review
        }
        // Owner/Trainer authorization only validates immutable content and has no receipt.
        return verified(await post('/api/report-sharing', input), input)
      }
      const scope = reportScope(selection)
      if (command.hasPending(generation, scope)) {
        const recovered = await command.reconcile(generation, { scope })
        if (recovered) return recovered.result
        throw new ApiError('SAVE_UNCERTAIN', 'We couldn’t confirm the report request.')
      }
      const value = await http.post('/api/report-sharing/review', selection, { csrf: true, idempotencyKey: crypto.randomUUID(), expectedGeneration: generation })
      verified(value, { ...selection, expected: value?.expected })
      // Recover a durable approved/pending proposal after navigation or a fresh login.
      if (user.role === 'admin') {
        const proposals = await http.get('/api/admin-requests', { expectedGeneration: generation })
        if (!Array.isArray(proposals)) throw new ApiError('API_RESPONSE', 'Report requests could not be verified.')
        const existing = proposals.find(item => item.actorId === user.id && item.operation === `report.${selection.kind}` &&
          ['pending', 'approved'].includes(item.status) && item.body?.body?.expected === value.expected &&
          item.body.body.targetId === selection.targetId && item.body.body.purchaseId === selection.purchaseId)
        if (existing) return verified(await http.get(`/api/report-sharing/requests/${existing.id}`, { expectedGeneration: generation }), { ...selection, expected: value.expected })
      }
      return check({ ...selection, expected: value.expected, at: new Date().toISOString() }, generation)
    },
    async retry(selection, generation) {
      const input = command.pendingInput(generation, reportScope(selection))
      if (!input) throw new ApiError('INVALID_REQUEST', 'Review the current report before sharing.')
      return check(input, generation, true)
    },
  }
}
