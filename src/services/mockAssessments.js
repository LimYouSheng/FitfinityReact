import { staleEdit } from '../app/rejectedReview.js'
import { validText } from '../utils/validation.js'
import { clientProfileDraft } from '../app/clientOnboarding.js'
import { isTemporaryCover } from '../app/sessionCover.js'
import { canReadForms, canExchangeForms } from '../app/permissions.js'
import { appendSavedEditMessage } from './editMessage.js'
import { clientPackageTrainers, clientPackages, requireActiveClient } from '../app/clientPackages.js'
import { requireActiveActor } from '../app/scheduleChanges.js'
import { businessClock } from '../app/clock.js'
import { ASSESSMENT_FORMS, assessmentForm, saveAssessment } from '../app/assessmentForms.js'
import { authService } from './authService.js'
import AssessmentPdfWorker from './mockAssessmentPdf.worker.js?worker'
import { mockDb } from './mockDb.js'
import { mutateSessionRecords } from './sessionMutation.js'

const stale = () => { throw staleEdit('Client details changed') }
const incomplete = () => { throw Object.assign(new Error('Review the incomplete client or form details before saving.'), { status: 409 }) }
function read(db, id, actor, write = false) {
  const staff = requireActiveActor(db, actor)
  const client = db.clients.find(item => item.id === id)
  if (write) requireActiveClient(client)
  const granted = canExchangeForms(staff, db.trainers)
  if (!client || (!canReadForms(staff, client) && (write || !isTemporaryCover(staff, client, db.sessions))) || (write && !granted)) {
    throw new Error('Health forms are unavailable for this action.')
  }
  if (write && client.type === 'Couple' && client.people?.length !== 2) incomplete()
  const people = clientProfileDraft(client, db.settings).people.map((person, index) => {
    const personId = id + ':' + index
    for (const [key, record] of Object.entries(person.assessments)) {
      if (!record.assessmentId) Object.assign(record, { clientName: person.name, clientBirthday: person.birthday,
        assessmentId: personId + ':' + key, revision: 1, revisionId: record.savedAt })
    }
    return { ...person, id: personId, version: JSON.stringify([person.name, person.birthday]) }
  })
  return { client, people, staff, businessDate: businessClock(new Date(), db.settings.timeZone).date }
}

function store(context, index, formId, answers, event) {
  const { staff, businessDate, people, client } = context
  const person = people[index]
  const existing = person.assessments[formId]
  const saved = saveAssessment(formId, { date: businessDate, assessor: staff.name, answers },
    new Date().toISOString(), { completed: event !== 'draft' })
  const identity = event === 'correction' ? { clientName: existing.clientName, clientBirthday: existing.clientBirthday }
    : { clientName: person.name, clientBirthday: person.birthday }
  person.assessments[formId] = { ...saved, ...identity, assessmentId: existing?.assessmentId ?? crypto.randomUUID(),
    revision: (existing?.revision ?? 0) + 1, revisionId: crypto.randomUUID() }
  client.people = people.map(({ id: _id, version: _version, ...details }) => details)
}

function healthNotice(db, { client, staff }, title, management = false) {
  const trainerIds = clientPackages(client).length
    ? clientPackageTrainers(client, db.trainers).map(row => row.id) : [client.trainerId].filter(Boolean)
  appendSavedEditMessage(db, { management, actorName: staff.name, actorId: staff.id, actor: management || trainerIds.includes(staff.trainerId) ? staff : undefined, trainerIds, clientId: client.id, kind: 'health_update',
    title: `${title} · ${client.name}`, body: `Updated by ${staff.name}` })
}

export async function saveClientAssessment(id, input, actor) {
  const { personId, expectedPersonVersion, formId, formVersion, event, record } = input
  let index
  const state = mutateSessionRecords(actor, 'client.saveAssessment', db => {
    const context = read(db, id, actor, true)
    index = context.people.findIndex(person => person.id === personId)
    const person = context.people[index]
    if (!person || person.version !== expectedPersonVersion || !assessmentForm(formId)
      || assessmentForm(formId).version !== formVersion) stale()
    if (!person.birthday && event !== 'correction') incomplete()
    const current = person.assessments[formId]
    if (current?.assessmentId !== input.assessmentId || current?.revision !== input.expectedVersion) {
      if (current?.assessor === context.staff.name && current.date === context.businessDate
        && current.status === (event === 'draft' ? 'draft' : 'filled')
        && JSON.stringify(current.answers) === JSON.stringify(record.answers)) return
      stale()
    }
    if (current?.status === 'filled' ? event !== 'correction' || !validText(input.reason, 2000, { required: true, multiline: true }) : !['completed', 'draft'].includes(event) || input.reason !== undefined) incomplete()
    store(context, index, formId, record.answers, event)
    if (event !== 'draft') {
      const all = event === 'completed' && context.people.every(person =>
        ASSESSMENT_FORMS.every(form => person.assessments[form.id]?.status === 'filled'))
      const text = event === 'completed' ? 'Health form completed' : 'Assessment recorded'
      healthNotice(db, context, all ? 'All required health forms completed' : `${text} · ${assessmentForm(formId).title}`, all)
    }
  })
  return state.clients.find(client => client.id === id).people[index].assessments[formId]
}

function exchangeRead(personId, db = mockDb.read()) {
  const actor = authService.requireCurrent()
  const context = read(db, personId.slice(0, personId.lastIndexOf(':')), actor, true)
  const index = context.people.findIndex(person => person.id === personId)
  if (index < 0) stale()
  return { ...context, index, person: context.people[index] }
}

async function processPdfs({ person, businessDate }, files) {
  const worker = new AssessmentPdfWorker()
  let timer
  try {
    return await new Promise((resolve, reject) => {
      const fail = () => reject(new Error('Could not process the PDFs. Try again with the original forms.'))
      worker.onerror = fail
      worker.onmessage = ({ data }) => data.error ? reject(new Error(data.error)) : resolve(data.value)
      timer = setTimeout(fail, 20000)
      worker.postMessage({ person, day: businessDate, files, base: new URL(import.meta.env.BASE_URL, location.origin).href })
    })
  } finally {
    clearTimeout(timer)
    worker.terminate()
  }
}

// Keep reviewed files in memory only. Cancelled selections can be collected along with their files.
const reviews = new WeakMap()
export const mockAssessments = {
  async recoverAssessmentPdfImport() { return { pending: null } },
  async exportAssessmentPdfs({ personId, version }) {
    const context = exchangeRead(personId)
    if (context.person.version !== version) stale()
    const result = await processPdfs(context)
    if (exchangeRead(personId).staff.id !== context.staff.id) stale()
    return result
  },
  async reviewAssessmentPdfs({ personId, files }) {
    const context = exchangeRead(personId)
    if (!context.person.birthday) incomplete()
    const rows = await processPdfs(context, files)
    const expected = crypto.randomUUID()
    reviews.set(files, { expected, rows, actor: context.staff.id, person: JSON.stringify(context.person) })
    return { expected, rows: structuredClone(rows) }
  },
  async importAssessmentPdfs({ personId, expected, files }) {
    const approved = reviews.get(files)
    if (!approved || approved.expected !== expected) stale()
    mockDb.mutate(db => {
      const context = exchangeRead(personId, db)
      if (approved.actor !== context.staff.id || approved.person !== JSON.stringify(context.person)) stale()
      for (const row of approved.rows) store(context, context.index, row.formId, row.changes, 'draft')
      const count = approved.rows.length
      healthNotice(db, context, `${count} health form${count === 1 ? '' : 's'} imported as draft`)
    })
    reviews.delete(files)
    return { saved: approved.rows.map(row => row.formId), retained: [] }
  },
  async readClientAssessments({ id }) {
    const { people, businessDate } = read(mockDb.read(), id, authService.requireCurrent())
    return { people, businessDate, pending: null }
  },
}
