import { ApiError } from './apiClient.js'
import { withClientNotes } from './apiClientNotes.js'
import { portalResourcePolicy } from './portalResourcePolicy.js'

const uuid = value => typeof value === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value)
const version = value => Number.isSafeInteger(value) && value > 0
export const clientReadKey = (kind, client) => `details/clients/${client.id}/${kind}/${JSON.stringify([client.version, client.people?.map(person => [person.id, person.version])])}`
export const assessmentHistoryKey = ({ personId, assessmentId, formId, offset = 0 }) => `details/assessments/${JSON.stringify([assessmentId ?? null, assessmentId ? null : personId, formId, offset])}`
export const originalPdfHistoryKey = ({ personId, offset = 0 }) => `details/assessment-pdfs/${personId}/${offset}`
export const reportHistoryKey = ({ id, packageId }) => `details/clients/${id}/report-history/${packageId ?? 'all'}`

/** Read cache hits do not perform identity IO; original uncertain commands bypass reuse. */
export function portalClientReads(http, reads, readSession, revision, assessments, reports, assessmentPdfs) {
  const read = (key, generation, fetch, force = false) => reads.read(key, generation, revision(), async () => {
    try { return await fetch() }
    catch (error) { if ([403, 404].includes(error.status)) error.resourceDenied = true; throw error }
  }, undefined, { maxAge: portalResourcePolicy.details.freshFor, force })
  const validateClient = client => {
    if (!uuid(client?.id) || !version(client.version) || !Array.isArray(client.people) || client.people.some(person => !uuid(person.id) || !version(person.version))) {
      throw new ApiError('INVALID_REQUEST', 'Reload the client before reading its details.')
    }
  }
  return {
    async notes(client, generation) {
      validateClient(client)
      const value = await read(clientReadKey('notes', client), generation, async () => {
        const { sessionGeneration } = await readSession(generation)
        const value = await http.get(`/api/clients/${client.id}/notes`, { expectedGeneration: sessionGeneration })
        withClientNotes(client, value)
        return value
      })
      return withClientNotes(client, value)
    },
    async assessments(client, generation, revalidate = false) {
      validateClient(client)
      const key = clientReadKey('assessments', client)
      // Receipt recovery may invalidate this domain. Finish it before claiming a
      // cache entry, so it cannot retire the read which is checking that receipt.
      const pending = assessments.hasPending(client.id, generation)
      const recovered = pending ? await assessments.read(client, generation) : null
      const value = await read(key, generation, () => recovered ?? assessments.read(client, generation), pending || revalidate)
      // Missing receipts must remain checkable; caching a pending result would hide later completion.
      if (value.pending) reads.remove(key, generation)
      return value
    },
    history(input, generation) {
      return read(assessmentHistoryKey(input), generation, () => assessments.history(input, generation))
    },
    originalPdfHistory(input, generation) {
      return read(originalPdfHistoryKey(input), generation, () => assessmentPdfs.originals(input, generation))
    },
    reportHistory(input, generation) {
      return read(reportHistoryKey(input), generation, () => reports.history(input, generation))
    },
  }
}
