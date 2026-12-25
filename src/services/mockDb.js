import { groupedRestrictions } from '../app/adminApprovals.js'
import { SCHEDULE_FIELDS } from '../app/constants.js'
import { MOCK_DATABASE_KEY } from '../app/demoStorage.js'
import { clientPackages, packageForRecord } from '../app/clientPackages.js'
import { updateClientProgress } from '../app/progress.js'
import { normalizePackageLifecycle } from '../app/packageLifecycle.js'
import { createDemoSeed, normalizeDemoPackageValidity, normalizeDemoSessionMessages, seed } from '../data/seed.js'
import { businessClock } from '../app/clock.js'
import { migrateRenewalMessages } from '../app/renewals.js'
import { normalizeMessageReceipts } from '../app/messageInbox.js'

const KEY = MOCK_DATABASE_KEY

// A rejected demo command may refresh its reads, never repeat its write.
export function staleRecord(message) {
  return Object.assign(new Error(message), { code: 'STALE_DEMO_RECORD', status: 409 })
}
const clone = value => JSON.parse(JSON.stringify(value))

function normalizeSession(session) {
  const normalized = { ...session }
  // Migrate only absent fields. An explicit null means no handoff occurred;
  // it must not disappear or revive an obsolete legacy timestamp on reload.
  for (const [current, legacy] of [['whatsappOpenedAt', 'whatsappSentAt'], ['whatsappOpenCount', 'whatsappSendCount']]) {
    if (!Object.hasOwn(normalized, current) && Object.hasOwn(session, legacy)) normalized[current] = session[legacy]
  }
  return normalized
}

function normalizeClientRecords(db, client) {
  normalizeDemoPackageValidity(client)
  normalizePackageLifecycle(db, client)
  // Old demo sessions were constructed from this exact purchase, even when their
  // example dates preceded it. Stable seed identity can recover that original link.
  for (const session of db.sessions.filter(item => item.clientId === client.id && item.packageId == null)) {
    const original = seed.sessions.find(item => item.id === session.id && item.clientId === client.id &&
      item.date === session.date && item.sessionNumber === session.sessionNumber && item.packageTotal === session.packageTotal)
    if (original && clientPackages(client).some(item => item.id === original.packageId)) session.packageId = original.packageId
  }
  updateClientProgress(db, client.id)
  for (const credit of db.packageCreditTransactions ?? []) {
    if (credit.clientId !== client.id || credit.packageId != null) continue
    const session = db.sessions.find(item => item.id === credit.sessionId && item.clientId === client.id)
    const purchased = session && packageForRecord(client, session)
    if (purchased) credit.packageId = purchased.id
  }
}

export function trainerPermissions(settings = {}) {
  const blocked = SCHEDULE_FIELDS.some(field => settings[field] !== false)
  return {
    ...settings,
    ...Object.fromEntries(SCHEDULE_FIELDS.map(field => [field, blocked])),
    addClient: settings.addClient === true,
    managePackages: settings.managePackages === true,
    healthFormExchange: settings.healthFormExchange ?? true,
  }
}

function normalizePermissions(db) {
  for (const trainer of db.trainers) trainer.approvalNeeded = trainerPermissions(trainer.approvalNeeded)
  for (const user of db.users) {
    if (user.role === 'admin' && user.approvalNeeded) user.approvalNeeded = groupedRestrictions(user.approvalNeeded)
    if (user.role === 'owner' && !user.email) user.email = seed.users.find(person => person.id === user.id)?.email ?? ''
  }
}

function load() {
  let loaded, stored
  try {
    stored = localStorage.getItem(KEY)
    loaded = stored ? JSON.parse(stored) : createDemoSeed(businessClock(new Date(), seed.settings.timeZone).date)
  } catch {
    return createDemoSeed(businessClock(new Date(), seed.settings.timeZone).date)
  }
  const normalized = { ...loaded, settings: { ...clone(seed.settings), ...loaded.settings }, exerciseLibrary: loaded.exerciseLibrary ?? clone(seed.exerciseLibrary), contentEntries: loaded.contentEntries ?? [], packages: loaded.packages ?? clone(seed.packages), sessions: (loaded.sessions ?? []).map(normalizeSession) }
  // A legacy-data migration must persist successfully before it is published to the UI.
  const before = JSON.stringify(loaded)
  // Only newly issued demo sessions use the current lifetime. Preserve stored handle expiries.
  if ([8, 180 * 24].includes(loaded.settings?.sessionHours)) normalized.settings.sessionHours = seed.settings.sessionHours
  const password = loaded.settings?.password
  if (password?.minimumLength === 12 && password.maximumLength === 128 && Object.keys(password).length === 2) {
    normalized.settings.password = clone(seed.settings.password)
  }
  normalizePermissions(normalized)
  for (const client of normalized.clients) normalizeClientRecords(normalized, client)
  const renewalChanged = migrateRenewalMessages(normalized)
  normalizeDemoSessionMessages(normalized)
  normalizeMessageReceipts(normalized)
  if (!stored || renewalChanged || JSON.stringify(normalized) !== before) localStorage.setItem(KEY, JSON.stringify(normalized))
  return normalized
}

// Keep the canonical JSON snapshot so reads only parse an independent copy.
// Re-serializing every plan, signature and progress point on each read is costly.
let snapshotJson
const current = () => snapshotJson ??= JSON.stringify(load())

function commit(next, afterNormalize) {
  for (const client of next.clients) normalizeClientRecords(next, client)
  normalizeMessageReceipts(next)
  afterNormalize?.(next)
  // Publish to memory only after storage succeeds, so failures can be retried safely.
  const serialized = JSON.stringify(next)
  localStorage.setItem(KEY, serialized)
  snapshotJson = serialized
  return JSON.parse(serialized)
}

export function requireDemoAuthenticatorSetup(db, role, profileId) {
  db.pendingAuthenticatorSetup = [...new Set([...(db.pendingAuthenticatorSetup ?? []), role + '/' + profileId])]
}

export const mockDb = {
  read() { return JSON.parse(current()) },
  reload() { const serialized = JSON.stringify(load()); snapshotJson = serialized; return JSON.parse(serialized) },
  write(next) { return commit(clone(next)) },
  mutate(mutator, afterNormalize) {
    const next = JSON.parse(current())
    mutator(next)
    return commit(next, afterNormalize)
  },
  reset(referenceDate) {
    const db = referenceDate ? createDemoSeed(referenceDate) : clone(seed)
    normalizePermissions(db)
    return commit(db)
  },
}

export const delay = (ms = 120) => new Promise(resolve => setTimeout(resolve, ms))
