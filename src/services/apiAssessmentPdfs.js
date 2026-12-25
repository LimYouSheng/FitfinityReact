import { validPdfContent } from '../utils/formPdfFiles.js'
import { ASSESSMENT_FORMS, assessmentAnswerErrors, assessmentFields } from '../app/assessmentForms.js'
import { ApiError } from './apiClient.js'
import { assessmentUuid } from './apiAssessmentRecords.js'
import { assessmentPersonCommands } from './assessmentPersonCommands.js'

const forms = new Map(ASSESSMENT_FORMS.map(form => [form.source, form]))
const fail = () => { throw new ApiError('API_RESPONSE', 'The form files could not be verified. Review them again.') }
const validFile = file => file && Object.keys(file).length === 2 && forms.has(file.filename)
  && validPdfContent(file.content)
const filesValid = files => Array.isArray(files) && files.length > 0 && files.length <= 11
  && files.every(validFile) && new Set(files.map(file => file.filename)).size === files.length
  && files.reduce((size, file) => size + file.content.length, 0) <= 4 * 1024 * 1024
const changesValid = row => {
  if (!row.changes || typeof row.changes !== 'object' || Array.isArray(row.changes)) return false
  const definition = forms.get(row.filename)
  if (Object.keys(assessmentAnswerErrors(definition, row.changes, false)).length) return false
  const fields = new Map(assessmentFields(definition).map(field => [field.id, field]))
  return Object.entries(row.changes).every(([name, value]) =>
    fields.get(name).type === 'number' ? typeof value === 'number' : typeof value === 'string' && value.trim().length > 0)
}

export function assessmentPdfCommands(http, actionSession, readSession, granted = () => false) {
  const authorizedSession = async (generation, session = actionSession) => {
    const current = await session(generation)
    if (current.user.role !== 'owner' && (!['admin', 'trainer'].includes(current.user.role) || !granted(current.sessionGeneration))) {
      throw new ApiError('forbidden', 'Manage Health Forms is disabled.', 403)
    }
    return current
  }
  const authorize = async (generation, session) => (await authorizedSession(generation, session)).sessionGeneration
  const commands = assessmentPersonCommands(http, generation => authorizedSession(generation), {
    label: 'Form import', roles: ['owner', 'admin', 'trainer'], receiptPath: '/api/assessment-pdf-imports',
    definitiveReceiptRejection: error => error.status === 403 && error.code === 'forbidden',
    path: input => `/api/people/${input.personId}/assessment-pdfs/import`,
    bodyFor: ({ files, expected }) => ({ files, expected }),
    validate(value, input) {
      if (!value || Object.keys(value).length !== 3 || !assessmentUuid(value.importId)
        || !Array.isArray(value.saved) || !Array.isArray(value.retained)
        || value.retained.length !== input.files.length
        || value.retained.some((name, index) => name !== input.files[index].filename)
        || new Set(value.saved).size !== value.saved.length
        || value.saved.some(id => !input.files.some(file => forms.get(file.filename).id === id))) fail()
      return value
    },
  })
  return {
    async originals({ personId, offset = 0 }, generation) {
      if (!assessmentUuid(personId) || !Number.isSafeInteger(offset) || offset < 0) fail()
      const current = await authorize(generation)
      const value = await http.get(`/api/people/${personId}/assessment-pdfs/originals?offset=${offset}`, { expectedGeneration: current })
      if (!value || Object.keys(value).length !== 3 || value.offset !== offset || typeof value.hasMore !== 'boolean'
        || !Array.isArray(value.items) || value.items.length > 25 || (value.hasMore && value.items.length !== 25)
        || value.items.some(row => !assessmentUuid(row.id) || !forms.has(row.filename) || !Number.isFinite(Date.parse(row.createdAt)))) fail()
      return value
    },
    async original({ id }, generation) {
      if (!assessmentUuid(id)) fail()
      const current = await authorize(generation)
      const value = await http.get(`/api/assessment-pdf-originals/${id}`, { expectedGeneration: current })
      if (!validFile(value)) fail()
      return value
    },
    async export({ personId, version, requestId = crypto.randomUUID() }, generation) {
      if (!assessmentUuid(requestId) || !assessmentUuid(personId) || !Number.isSafeInteger(version) || version < 1) fail()
      // Reuse the generation-bound identity. The export POST checks live form access,
      // session CSRF, active person and version before recording the manifest.
      const current = await authorize(generation, readSession)
      const value = await http.post(`/api/people/${personId}/assessment-pdfs/export`, { expectedPersonVersion: version },
        { csrf: true, idempotencyKey: requestId, expectedGeneration: current })
      if (!value || Object.keys(value).length !== 2 || !assessmentUuid(value.exportId)
        || !filesValid(value.files) || value.files.length !== 11) fail()
      return value.files
    },
    async review({ personId, files }, generation) {
      if (!assessmentUuid(personId) || !filesValid(files)) fail()
      const current = await authorize(generation)
      const value = await http.post(`/api/people/${personId}/assessment-pdfs/review`, { files }, { csrf: true, expectedGeneration: current })
      if (!value || Object.keys(value).length !== 2 || !/^[0-9a-f]{64}$/.test(value.expected)
        || !Array.isArray(value.rows) || value.rows.length !== files.length
        || value.rows.some((row, index) => row.filename !== files[index].filename
          || row.formId !== forms.get(row.filename)?.id || typeof row.title !== 'string'
          || !['replace', 'blocked'].includes(row.status) || typeof row.reason !== 'string'
          || !changesValid(row))) fail()
      return value
    },
    async import({ retryOnly, ...input }, generation) {
      if (!assessmentUuid(input.personId) || !filesValid(input.files) || !/^[0-9a-f]{64}$/.test(input.expected)) fail()
      return commands.save(input, generation, { retryOnly }).catch(error => {
        // A failed check can have the same status as a definitive write rejection.
        if (error instanceof Error) error.assessmentImportPending = Boolean(commands.pending(generation, input.personId))
        throw error
      })
    },
    retireImport: commands.retire,
    async recover(generation, personId) {
      // Client tabs mount this control on every visit. Only an interrupted import
      // needs a receipt check. Reconcile authorizes the current user before reading it.
      const pending = commands.pendingPeople(generation)
      const target = personId ?? (pending.length === 1 ? pending[0] : null)
      if (!pending.includes(target)) return { recovered: null, pending: null }
      const recovered = await commands.reconcile(generation, target)
      return { recovered, pending: commands.pending(generation, target) }
    },
  }
}
