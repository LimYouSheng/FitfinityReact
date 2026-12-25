import { cleanClientProgressRecords, packageForRecord } from './clientPackages.js'

export const PROGRESS_REPORT_ACTIONS = {
  pdf_export: 'PDF export',
  pdf_share_opened: 'PDF share opened',
  csv_export: 'CSV export',
  whatsapp_opened: 'WhatsApp opened',
}

const decimal = value => typeof value === 'number' || typeof value === 'string'
const validLoad = value => decimal(value) && /^\d+(?:\.\d{1,4})?$/.test(String(value)) && Number(value) <= 2000
const validCount = (value, max) => decimal(value) && /^\d+$/.test(String(value)) && Number(value) >= 1 && Number(value) <= max
const measured = (load, reps, sets) => validLoad(load) && validCount(reps, 1000) && validCount(sets, 100)

export function validateExerciseResults(results) {
  if (!Array.isArray(results)) throw new Error('Recorded exercise results are required.')
  const ids = new Set()
  const recorded = results.filter(row => row.loadKg !== '' && row.loadKg != null)
  if (recorded.length > 2000) throw new Error('Use up to 2,000 measured exercises.')
  return recorded.map(row => {
    const load = Number(row.loadKg), reps = Number(row.reps), sets = Number(row.sets)
    if (!row.id || ids.has(row.id) || !row.name?.trim() || !measured(row.loadKg, row.reps, row.sets)) throw new Error('Each recorded result needs a load of 0–2000 kg, 1–1000 reps and 1–100 sets.')
    ids.add(row.id)
    return { id: row.id, name: row.name.trim(), loadKg: load, reps, sets }
  })
}

// A signed plan supplies defaults; explicit measured results take precedence.
export function exerciseResultsFor(session) {
  return (session.exercisePlan ?? []).map(item => {
    const saved = session.exerciseResults?.find(result => result.id === item.id)
    if (saved) return { ...saved }
    const match = String(item.weight ?? '').trim().match(/^(\d+(?:\.\d+)?)\s*(?:kg)?$/i)
    const reps = String(item.reps ?? '').trim(), sets = String(item.rounds ?? '').trim()
    const usable = match && measured(match[1], reps, sets)
    return { id: item.id, name: item.name, loadKg: usable && !session.exerciseResults ? Number(match[1]) : '', reps, sets }
  })
}

export function clientProgressExercises(client, sessions) {
  const exercises = []
  const starts = new Map()
  for (const session of sessions.filter(item => item.clientId === client.id && item.status === 'completed')) {
    const purchased = packageForRecord(client, session)
    if (session.acknowledgement?.method !== 'signature' || !purchased) continue
    starts.set(session.id, session.from ?? '')
    const results = session.exerciseResults ?? validateExerciseResults(exerciseResultsFor(session))
    for (const result of results) {
      let exercise = exercises.find(item => item.name.toLowerCase() === result.name.toLowerCase())
      if (!exercise) { exercise = { id: `progress-${result.id}`, name: result.name, points: [] }; exercises.push(exercise) }
      exercise.points.push({ id: `result-${session.id}-${result.id}`, sessionId: session.id, packageId: purchased.id, date: session.date, load: result.loadKg, reps: result.reps, sets: result.sets })
    }
  }
  for (const exercise of exercises) exercise.points.sort((a, b) =>
    a.date.localeCompare(b.date) || starts.get(a.sessionId).localeCompare(starts.get(b.sessionId)) || a.id.localeCompare(b.id))
  return exercises.filter(exercise => exercise.points.length)
}

export function updateClientProgress(db, clientId) {
  const client = db.clients.find(item => item.id === clientId)
  if (!client) return
  cleanClientProgressRecords(db, client)
  // Session evidence owns reports; the stored aggregate is only a derived cache.
  delete client.progressBaseline
  client.strengthProgress = clientProgressExercises(client, db.sessions)
}

// Count sessions, not debited credits or exercise rows. Pending/no-show records
// remain visible in history without claiming a measured workout occurred.
export function progressSessionSummary(client, sessions, packageId) {
  const completed = sessions.filter(session => session.clientId === client.id && session.status === 'completed' &&
    (packageId === undefined || packageForRecord(client, session)?.id === packageId))
  const recorded = new Set((client.strengthProgress ?? []).flatMap(exercise => exercise.points
    .filter(point => packageId === undefined || point.packageId === packageId).map(point => point.sessionId)))
  return { completed: completed.length, recorded: completed.filter(session => session.acknowledgement?.method === 'signature' && recorded.has(session.id)).length }
}
