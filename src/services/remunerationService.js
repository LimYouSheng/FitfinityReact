import { canViewRemuneration, canManageRemuneration } from '../app/permissions.js'
import { delay, mockDb } from './mockDb.js'
import { businessNow, requireActiveActor } from '../app/scheduleChanges.js'
import { cycleForDate, formatMoney, remunerationDraft, remunerationRecord, remunerationCycles, cycleTrainers } from '../app/remuneration.js'

function payManager(db, actor) {
  const manager = requireActiveActor(db, actor)
  if (!canManageRemuneration(manager)) throw new Error('Remuneration approval is restricted.')
  return manager
}
function freshDraft(db, cycle, trainerId, revision) {
  const draft = remunerationDraft(db, cycle, trainerId)
  if ((db.remunerationApprovals ?? []).some(record => record.cycle.key === cycle && record.trainerId === trainerId)) throw new Error('This trainer’s pay cycle is already approved.')
  if (draft.revision !== revision) throw new Error('The sessions or rates changed. Refresh the page and review them again.')
  return draft
}

export const remunerationService = {
  list(actor, now = new Date()) {
    const db = mockDb.read(), user = requireActiveActor(db, actor)
    if (!canViewRemuneration(user)) throw new Error('Remuneration access is restricted.')
    const currentCycle = cycleForDate(businessNow(now, db.settings.timeZone).date, db.settings.remuneration)
    return remunerationCycles(db, user, now).map(key => ({ key, isCurrent: key === currentCycle, trainers: cycleTrainers(db, key, user, now) }))
  },
  detail(cycle, trainerId, actor, now) {
    const db = mockDb.read(), user = requireActiveActor(db, actor)
    if (!canViewRemuneration(user) || (!canManageRemuneration(user) && user.trainerId !== trainerId)) throw new Error('This remuneration belongs to another trainer.')
    return remunerationRecord(db, cycle, trainerId, now)
  },
  async approveAll(cycle, reviews, actor) {
    await delay(100)
    const state = mockDb.mutate(db => {
      const manager = payManager(db, actor)
      const records = cycleTrainers(db, cycle, manager)
      const pending = records.filter(record => record.totalSessions && record.status !== 'Approved')
      if (!pending.length || records.some(record => record.changed) || pending.length !== Object.keys(reviews).length) throw new Error('The pay cycle changed. Review it again.')
      for (const record of pending) saveApproval(db, cycle, record.trainerId, reviews[record.trainerId]?.revision, manager)
    })
    return state.remunerationApprovals.filter(record => record.cycle.key === cycle && Object.hasOwn(reviews, record.trainerId))
  },
  async approve(cycle, trainerId, revision, actor) {
    await delay(100)
    const state = mockDb.mutate(db => {
      const manager = payManager(db, actor)
      saveApproval(db, cycle, trainerId, revision, manager)
    })
    return state.remunerationApprovals.find(record => record.cycle.key === cycle && record.trainerId === trainerId)
  },
}

function saveApproval(db, cycle, trainerId, revision, manager) {
  const draft = freshDraft(db, cycle, trainerId, revision)
  if (!draft.sessions || draft.sessions !== draft.totalSessions || draft.reviewCount) throw new Error('Complete every session and correct any invalid session details or missing trainer rates before approval.')
  const approvedAt = new Date().toISOString()
  const record = { ...draft, status: 'Approved', approvedAt, approvedBy: manager.id }
  db.remunerationApprovals = [...(db.remunerationApprovals ?? []), record]
  const base = { trainerId, remunerationCycle: cycle, title: `Remuneration approved · ${draft.trainerName} · ${cycle}`,
    body: `${draft.sessions} completed sessions approved at ${formatMoney(draft.amountCents, db.settings)} for ${draft.cycle.start} to ${draft.cycle.end}. Open the remuneration breakdown for the approved record.`,
    kind: 'remuneration_approval', status: 'approved', createdAt: approvedAt, readBy: {} }
  db.messages.push({ ...base, id: `remuneration-approved-${cycle}-${trainerId}-owner`, recipientRole: 'owner' },
    { ...base, id: `remuneration-approved-${cycle}-${trainerId}-trainer`, recipientTrainerId: trainerId })
}
