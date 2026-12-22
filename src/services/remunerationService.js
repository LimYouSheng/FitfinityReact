import { canViewRemuneration, canManageRemuneration } from '../app/permissions.js'
import { delay, mockDb } from './mockDb.js'
import { businessNow, requireActiveActor } from '../app/scheduleChanges.js'
import { formatDate } from '../utils/date.js'
import { cycleForDate, remunerationDraft, remunerationRecord, remunerationCycles, cycleTrainers } from '../app/remuneration.js'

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
      const approved = pending.map(record => saveApproval(db, cycle, record.trainerId, reviews[record.trainerId]?.revision, manager, true))
      const sessions = approved.reduce((sum, row) => sum + row.sessions, 0)
      db.messages.push({
        id: `remuneration-batch-${cycle}-${approved[0].trainerId}`, recipientRole: 'owner',
        actorName: manager.name, actorId: manager.id, remunerationCycle: cycle, kind: 'remuneration_batch', title: 'Remuneration approved',
        body: approvalText(approved[0].cycle, sessions, manager, approved.length),
        status: 'approved', createdAt: approved[0].approvedAt, readBy: { [manager.id]: { readAt: approved[0].approvedAt } },
      })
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

function approvalText(period, count, manager, trainers = 0) {
  const prefix = trainers ? `${trainers} trainer${trainers === 1 ? '' : 's'} · ` : ''
  return `${formatDate(period.start)} – ${formatDate(period.end)}\n${prefix}${count} completed session${count === 1 ? '' : 's'}\nApproved by ${manager.name ?? manager.role}`
}

function saveApproval(db, cycle, trainerId, revision, manager, batch = false) {
  const draft = freshDraft(db, cycle, trainerId, revision)
  if (!draft.sessions || draft.sessions !== draft.totalSessions || draft.reviewCount) throw new Error('Complete every session and correct any invalid session details or missing trainer rates before approval.')
  const approvedAt = new Date().toISOString()
  const record = { ...draft, status: 'Approved', approvedAt, approvedBy: manager.id }
  db.remunerationApprovals = [...(db.remunerationApprovals ?? []), record]
  const base = { actorId: manager.id, actorName: manager.name, trainerId, remunerationCycle: cycle, title: 'Remuneration approved',
    body: approvalText(draft.cycle, draft.sessions, manager),
    kind: 'remuneration_approval', status: 'approved', createdAt: approvedAt, readBy: {} }
  if (!batch) db.messages.push({ ...base, id: `remuneration-approved-${cycle}-${trainerId}-owner`, title: `Remuneration approved · ${draft.trainerName}`, recipientRole: 'owner', readBy: { [manager.id]: { readAt: approvedAt } } })
  db.messages.push({ ...base, id: `remuneration-approved-${cycle}-${trainerId}-trainer`, recipientTrainerId: trainerId })
  return record
}
