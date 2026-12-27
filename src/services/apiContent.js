import { validText } from '../utils/validation.js'
import { contentErrors } from '../app/content.js'
import { ApiError } from './apiClient.js'
import { reconciledCommand } from './apiCommand.js'

const uuid = value => typeof value === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value)
const version = value => Number.isSafeInteger(value) && value > 0
const invalid = () => { throw new ApiError('API_RESPONSE', 'The content record could not be verified.') }
function projectContent(value, full) {
  // Read historical tabs without changing the stored title or permitting new ones.
  const title = typeof value?.title === 'string' ? value.title.replaceAll('\t', ' ') : null
  if (!value || !uuid(value.id) || !version(value.version)
    || !['key', 'title', 'status', ...(full ? ['body'] : [])].every(key => typeof value[key] === 'string')
    || !/^[a-z0-9]+(?:[-/][a-z0-9]+)*$/.test(value.key) || value.key.length > 120 || !validText(title, 180, { required: true }) || !['draft', 'ready', 'archived'].includes(value.status)
    || (full && Object.keys(contentErrors({ ...value, title })).length)
    || Object.keys(value).some(key => !['id', 'version', 'key', 'title', 'status', 'created_at', 'updated_at', ...(full ? ['body'] : [])].includes(key))
    || !['created_at', 'updated_at'].every(key => typeof value[key] === 'string' && Number.isFinite(Date.parse(value[key])))
    || Date.parse(value.updated_at) < Date.parse(value.created_at)) invalid()
  return { id: value.id, version: value.version, key: value.key, title: value.title, ...(full ? { body: value.body } : {}), status: value.status,
    createdAt: value.created_at, updatedAt: value.updated_at }
}
export const contentRecord = value => projectContent(value, true)
export const contentSummary = value => projectContent(value, false)
function commandInput({ id, expectedVersion, draft }) {
  if ((id == null) !== (expectedVersion == null) || (id != null && (!uuid(id) || !version(expectedVersion)))
    || !draft || !['key', 'title', 'body', 'status'].every(key => typeof draft[key] === 'string')
    || Object.keys(draft).some(key => !['key', 'title', 'body', 'status'].includes(key)) || Object.keys(contentErrors(draft)).length) {
    throw new ApiError('INVALID_REQUEST', 'Review the content and its version before saving.')
  }
  return { ...(id ? { id, expectedVersion } : {}), draft: { ...draft, title: draft.title.trim(), body: draft.body.trim() } }
}

export function contentCommands(http, actionSession, reconciled = () => {}) {
  const save = reconciledCommand(http, actionSession, {
    scopeFor: input => input.id ?? 'new',
    label: 'Content', reconciled: (saved, input, generation) => reconciled({ result: saved, input }, generation), path: () => '/api/content', receiptPath: '/api/content-saves',
    validate(value, input) {
      const record = contentRecord(value)
      if (record.version !== (input.id ? input.expectedVersion + 1 : 1) || (input.id && record.id !== input.id)
        || Object.entries(input.draft).some(([key, value]) => record[key] !== value)) invalid()
      return record
    },
  })
  async function recover(generation, verifiedSession, scope) {
    if (generation !== http.generation()) throw new ApiError('SESSION_CHANGED', 'Your sign-in changed. Reload before continuing.')
    const checking = save.hasPending(generation, scope)
    const session = !checking && verifiedSession ? verifiedSession : await actionSession(generation)
    if (!['owner', 'admin'].includes(session.user.role)) throw new ApiError('forbidden', 'Only the Owner or Admin can manage content.', 403)
    let receipt = null
    if (checking) {
      try {
        receipt = await save.reconcile(generation, { scope, receiptSession: () => session, retireDeniedReceipt: true })
      } catch (error) {
        // A temporary receipt outage leaves only this login's original command available.
        const interrupted = ['NETWORK_ERROR', 'SAVE_UNCERTAIN'].includes(error.code) || error.status === 429 || error.status >= 500
        if (!scope || !interrupted || generation !== http.generation() || !save.hasPending(generation, scope)) throw error
      }
    }
    // A vanished pending command can also mean refusal. Only pass back
    // a validated receipt to the matching detail or creation request.
    return { session, pending: save.pendingInput(session.sessionGeneration, scope), ...(scope && receipt && { receipt }) }
  }
  return {
    save: (input, generation) => save(commandInput(input), generation, { retryOnly: input.retryOnly }),
    recover,
    pending: save.pendingInput,
    async read(generation, scope) {
      const { session, ...recovery } = await recover(generation, undefined, scope)
      const value = await http.get('/api/content', { expectedGeneration: session.sessionGeneration })
      if (!Array.isArray(value) || value.length > 2000) invalid()
      const entries = value.map(contentRecord)
      if (new Set(entries.map(row => row.id)).size !== entries.length || new Set(entries.map(row => row.key)).size !== entries.length) invalid()
      return { entries, ...recovery }
    },
  }
}
