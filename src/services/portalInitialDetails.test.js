import { expect, it, vi } from 'vitest'
import { prepareInitialDetails } from './portalInitialDetails.js'

function fixture(role = 'owner') {
  const calls = []
  const record = id => ({ id, version: 1, people: [{ id: `${id}-person`, version: 1 }] })
  const read = Object.fromEntries(['session', 'directory', 'notes', 'assessments', 'progress', 'sessions', 'email', 'catalogue', 'admin', 'content'].map(name => [name, vi.fn(async input => {
    calls.push([name, input])
    return name === 'directory' ? { items: [record(input.subject)], scope: { coachingNotes: true } } : {}
  })]))
  return { calls, read, options: { user: { role }, capabilities: { clientNoteWrites: true, clientAssessmentWorkflows: true, sessionOutcomeWrites: true, sessionReads: true, trainerEmailWrites: true }, read, retain: (_key, fetch) => fetch() } }
}

it('prepares every first-page client including progress, notes, assessments and both session tabs', async () => {
  const { calls, options } = fixture()
  await prepareInitialDetails('clients', { items: [{ id: 'first' }, { id: 'second' }] }, options)
  expect(calls.filter(([name]) => name === 'directory').map(([, query]) => query.subject)).toEqual(['first', 'second'])
  for (const name of ['notes', 'assessments', 'progress']) expect(calls.filter(([kind]) => kind === name)).toHaveLength(2)
  expect(calls.filter(([name]) => name === 'sessions').map(([, query]) => query).sort((a, b) => a.client.localeCompare(b.client) || a.period.localeCompare(b.period))).toEqual([
    { client: 'first', period: 'history' }, { client: 'first', period: 'upcoming' },
    { client: 'second', period: 'history' }, { client: 'second', period: 'upcoming' },
  ])
  expect(calls.filter(([name]) => name === 'progress').map(([, id]) => id)).toEqual(['first', 'second'])
})

it('keeps Trainer preparation within authorized notes and excludes health assessments and manager-only tabs', async () => {
  const { read, options } = fixture('trainer')
  await prepareInitialDetails('clients', { items: [{ id: 'assigned' }] }, options)
  await prepareInitialDetails('trainers', { items: [{ id: 'self' }] }, options)
  expect(read.notes).toHaveBeenCalledTimes(1)
  expect(read.assessments).not.toHaveBeenCalled()
  expect(read.email).not.toHaveBeenCalled()
  read.directory.mockResolvedValueOnce({ items: [{ id: 'limited' }], scope: { coachingNotes: false } })
  await prepareInitialDetails('clients', { items: [{ id: 'limited' }] }, options)
  expect(read.progress).toHaveBeenCalledTimes(1)
  expect(read.directory.mock.calls.map(([query]) => query)).toEqual([{ resource: 'clients', subject: 'assigned' }, { resource: 'trainers', subject: 'self' }, { resource: 'clients', subject: 'limited' }])
})

it('propagates a missing required child instead of claiming a complete client', async () => {
  const { read, options } = fixture()
  let release
  const held = new Promise(resolve => { release = resolve })
  read.progress.mockImplementation(async id => {
    if (id === 'first') throw new Error('Progress unavailable')
    await held
    return {}
  })
  let settled = false
  const preparing = prepareInitialDetails('clients', { items: ['first', 'second', 'third', 'fourth'].map(id => ({ id })) }, options)
  const rejected = expect(preparing.finally(() => { settled = true })).rejects.toThrow('Progress unavailable')
  await vi.waitFor(() => expect(read.progress).toHaveBeenCalledTimes(3))
  expect(read.directory.mock.calls.map(([query]) => query.subject)).toEqual(['first', 'second', 'third'])
  expect(settled).toBe(false)
  release()
  await rejected
  expect(read.directory).toHaveBeenCalledTimes(3)
})

it('reuses complete Admin and package records but fetches summary-only exercise details', async () => {
  const { read, options } = fixture()
  const admin = { id: 'admin', version: 4, details: { name: 'Admin' } }
  const pack = { id: 'package', version: 2, name: 'Ten sessions' }
  await prepareInitialDetails('admins', { items: [admin] }, options)
  await prepareInitialDetails('packages', { items: [pack], categories: [] }, options)
  await prepareInitialDetails('exercises', { items: [{ id: 'exercise' }], categories: [] }, options)
  expect(read.admin).toHaveBeenCalledWith(admin)
  expect(read.catalogue.mock.calls).toEqual([
    [{ resource: 'packages', subject: 'package' }, { items: [pack], categories: [], currentPage: 1, pageCount: 1, total: 1 }],
    [{ resource: 'exercises', subject: 'exercise' }, undefined],
  ])
})

it('leaves explicitly deferred client progress for the profile without skipping other prepared children', async () => {
  const { read, options } = fixture()
  read.directory.mockResolvedValueOnce({ items: [{ id: 'large', version: 1, people: [] }], scope: { coachingNotes: true }, progressDeferred: true })
  await prepareInitialDetails('clients', { items: [{ id: 'large' }] }, options)
  expect(read.progress).not.toHaveBeenCalled()
  expect(read.notes).toHaveBeenCalledOnce()
  expect(read.sessions).toHaveBeenCalledTimes(2)
})
