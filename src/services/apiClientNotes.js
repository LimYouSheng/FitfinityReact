import { validClientNote } from '../app/clientOnboarding.js'
import { ApiError } from './apiClient.js'
import { reconciledCommand } from './apiCommand.js'

const fail = () => { throw new ApiError('API_RESPONSE', 'Client notes could not be verified.') }
export function withClientNotes(client, value) {
  const newer = (note, row) => note?.id === row?.id && Number.isSafeInteger(note?.version) && note.version > row?.version
  if (value?.id === client.id && (newer(value, client) || (Array.isArray(value.people) && value.people.some((note, i) => newer(note, client.people[i]))))) {
    throw new ApiError('CLIENT_NOTES_CHANGED', 'Client notes changed while the profile was loading.')
  }
  if (!value || value.id !== client.id || value.version !== client.version || typeof value.healthNotes !== 'string' || typeof value.remarks !== 'string' || !Array.isArray(value.people) || value.people.length !== client.people.length || Object.keys(value).some(key => !['id', 'version', 'healthNotes', 'remarks', 'people'].includes(key))) fail()
  const people = client.people.map((person, index) => {
    const note = value.people[index]
    if (!note || note.id !== person.id || note.version !== person.version || typeof note.healthNotes !== 'string' || Object.keys(note).some(key => !['id', 'version', 'healthNotes'].includes(key))) fail()
    return { ...person, healthNotes: note.healthNotes }
  })
  return { ...client, people, healthNotes: value.healthNotes, remarks: value.remarks, notesAvailable: true }
}

export function clientNoteCommands(http, actionSession) {
  const scopeFor = ({ id, patch }) => `${id}/${Object.keys(patch).sort().join(',')}`
  const active = new Set()
  const save = reconciledCommand(http, actionSession, {
    scopeFor,
    label: 'Client notes', roles: ['owner', 'admin', 'trainer'],
    path: input => `/api/clients/${input.id}/notes`, receiptPath: '/api/client-note-saves',
    bodyFor: ({ id: _id, ...body }) => body,
    validate(value, input) {
      if (value?.id !== input.id || value.version !== input.expectedVersion + 1 || Object.keys(value).some(key => !['id', 'version'].includes(key))) fail()
      return value
    },
  })
  const command = async ({ id, patch, reviewed }, generation) => {
    if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id) || !Number.isSafeInteger(reviewed?.expectedVersion) || reviewed.expectedVersion < 1 || !patch || !Object.keys(patch).length || Object.entries(patch).some(([key, value]) => !['remarks', 'healthNotes'].includes(key) || !validClientNote(value))) throw new ApiError('INVALID_REQUEST', 'Reload and review the client notes before saving.')
    // The two panels share a server version, but each submits just its field.
    // A combined patch must still respect an outstanding save of either field.
    const input = { id, expectedVersion: reviewed.expectedVersion, patch }
    const overlaps = previous => previous.id === id && scopeFor(previous) !== scopeFor(input)
      && Object.keys(patch).some(field => Object.hasOwn(previous.patch, field))
    if (save.pendingInputs(generation).some(overlaps) || [...active].some(row => row.generation === generation && overlaps(row.input))) {
      throw Object.assign(new ApiError('SAVE_UNCERTAIN', 'Confirm the original note change first.'), { commandPending: false })
    }
    const entry = { generation, input }
    active.add(entry)
    try { return await save(input, generation, { retryOnly: reviewed.retryOnly }) }
    finally { active.delete(entry) }
  }
  command.pendingInput = (generation, id, field) => {
    if (field === undefined) return save.pendingInputs(generation).find(row => row.id === id) ?? null
    if (!['remarks', 'healthNotes'].includes(field)) return null
    return save.pendingInput(generation, `${id}/${field}`)
  }
  command.recovery = save
  return command
}
