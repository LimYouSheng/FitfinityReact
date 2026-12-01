import { clientPackages } from './clientPackages.js'

export function deactivatePurchase(purchased, staff, at, reason) {
  if (purchased.status === 'inactive') return
  const by = { id: staff.id, name: staff.name }
  Object.assign(purchased, { status: 'inactive', deactivatedAt: at, deactivatedBy: by, deactivationReason: reason })
  purchased.statusHistory = [...(purchased.statusHistory ?? []), { status: 'inactive', reason, at, by }]
}

export function restoreClientPurchases(client, at, by) {
  for (const purchased of clientPackages(client)) {
    if (purchased.status !== 'inactive' || purchased.deactivationReason !== 'client' || at < purchased.deactivatedAt) continue
    restorePurchase(purchased, at, by, 'client_reactivated')
  }
}

export function restorePurchase(purchased, at, by, reason = 'package_reactivated') {
  if (purchased.status !== 'inactive') return
  purchased.status = 'active'
  purchased.statusHistory = [...(purchased.statusHistory ?? []), { status: 'active', reason, at, by }]
  delete purchased.deactivationReason
  delete purchased.deactivatedAt
  delete purchased.deactivatedBy
}

// Upgrade only identifiable prior mutations. Never infer ownership from a person's name.
export function normalizePackageLifecycle(db, client) {
  for (const purchased of clientPackages(client)) {
    if (!purchased.renewalRequest) continue
    let request
    try { request = JSON.parse(purchased.renewalRequest) } catch { continue }
    const previous = (client.packageHistory ?? []).find(item => item.id === request.expectedPackageId)
    if (!previous) continue
    previous.trainerId ??= request.expectedTrainerId
  }
  const deactivation = (db.messages ?? []).filter(message => !message.reversedAt && message.clientId === client.id && message.kind === 'client_status' && message.id.startsWith('client-off-')).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]
  for (const purchased of clientPackages(client)) {
    if (purchased.status === 'inactive' && !purchased.deactivationReason && purchased.deactivatedAt &&
      (purchased.deactivatedAt === client.deactivatedAt || purchased.deactivatedAt === deactivation?.createdAt)) purchased.deactivationReason = 'client'
  }
  if (client.status === 'inactive') return
  const reactivation = (db.messages ?? []).filter(message => !message.reversedAt && message.clientId === client.id && message.kind === 'client_status' && message.id.startsWith('client-on-')).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]
  if (reactivation) restoreClientPurchases(client, reactivation.createdAt, client.reactivatedBy ?? { id: null, name: 'Unknown staff' })
}
