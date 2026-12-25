import { ApiError } from './apiClient.js'
import { directoryPageKey, directoryQuery, normalizeDirectory } from './apiPortalDirectory.js'
import { normalizeSessionPage, sessionPageKey, sessionPageQuery } from './apiPortalSessionPage.js'
import { withClientNotes } from './apiClientNotes.js'
import { clientReadKey } from './apiPortalClientReads.js'
import { clientAssessmentRecords } from './apiAssessmentRecords.js'
import { clientProgressKey, normalizeClientProgress } from './apiSessionOutcomes.js'
import { pendingEmailState } from './apiEmailChanges.js'

const fail = () => { throw new ApiError('API_RESPONSE', 'The initial directory records could not be verified.') }

/** Validate the whole roster before handing any child to the normal retained read path. */
export function preparedRoster(http, resource, records, page, user, assessments, generation) {
  if (!Array.isArray(records) || records.length !== page.items.length) fail()
  const manager = ['owner', 'admin'].includes(user.role)
  const staged = new Map()
  const directory = (input, value) => {
    const key = directoryPageKey(input)
    if (staged.has(key) || !value) fail()
    const data = normalizeDirectory(http, value, directoryQuery(input))
    staged.set(key, data)
    return data
  }
  for (const [index, item] of page.items.entries()) {
    const row = records[index]
    const id = item.id
    const detail = directory({ resource, subject: id }, row?.profile)
    if (resource === 'trainers') {
      if (manager) {
        directory({ resource: 'clients', trainer: id, assigned: true }, row.assigned)
        staged.set(`details/trainers/${id}/email-change`, pendingEmailState(row.email))
      } else if (row.assigned || row.email) fail()
      continue
    }
    const client = detail.items[0]
    if (detail.scope.coachingNotes) {
      withClientNotes(client, row.notes)
      staged.set(clientReadKey('notes', client), row.notes)
      if (row.progressDeferred === true) {
        if (row.progress !== null) fail()
        detail.progressDeferred = true
      } else staged.set(clientProgressKey({ id, includeCounts: true }), normalizeClientProgress(row.progress, id, true))
    } else if (row.notes || row.progress || row.progressDeferred) fail()
    if (manager && !assessments.hasPending(id, generation)) {
      const data = clientAssessmentRecords(row.assessments, client)
      staged.set(clientReadKey('assessments', client), { ...data, pending: null })
    } else if (!manager && row.assessments) fail()
    if (!Array.isArray(row.sessions) || row.sessions.length !== 2) fail()
    for (const [position, period] of ['history', 'upcoming'].entries()) {
      const query = sessionPageQuery({ client: id, period })
      staged.set(sessionPageKey(query), normalizeSessionPage(http, row.sessions[position], query))
    }
  }
  return staged
}
