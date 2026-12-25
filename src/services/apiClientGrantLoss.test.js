import { expect, it, vi } from 'vitest'
import { confirmReceipt } from './confirmReceipt.js'
import { createApiPortalAdapter } from './apiPortalAdapter.js'
import { authPolicy, failure, jsonResponse, sessionInfo } from '../test/api.js'
import { directoryId, portalContextData } from '../test/directory.js'
import { assignmentReview } from '../test/clientAssignment.js'
import { deactivationReview, reactivationReview } from '../test/clientLifecycleApi.js'
import { weeklyInput } from '../test/clientWeeklySchedule.js'

const assignment = assignmentReview()
const deactivation = deactivationReview()
const reactivation = reactivationReview()
const request = (operation, input) => ({ operation, service: 'clientService', input })
const commands = [
  ['sessionScheduling', request('saveFixedWeeklySchedule', weeklyInput())],
  ['trainerAssignment', request('reassignTrainer', { id: assignment.id, draft: { reviewed: assignment, trainerId: assignment.choices[0].id } })],
  ['clientLifecycle', request('deactivate', { id: deactivation.id, reviewed: deactivation })],
  ['clientLifecycle', request('reactivate', { id: reactivation.id, reviewed: reactivation, dates: {} })],
]

function portal(role, readReceipt = () => failure('not_found', 404)) {
  const identity = { ...sessionInfo(), readCaching: true, user: { ...sessionInfo().user, role, trainerId: role === 'trainer' ? directoryId(1) : null } }
  const context = { ...portalContextData(identity), canManageSchedules: true, blockedActions: [] }
  let checks = 0
  const fetch = vi.fn(async (raw, options) => {
    const path = new URL(raw).pathname
    if (path === '/me') return jsonResponse(identity)
    if (path === '/auth/policy') return jsonResponse(authPolicy)
    if (path === '/api/portal/context') return jsonResponse({ ...context })
    if (path === '/api/portal/summary') return jsonResponse({ identity, unread: 0, renewalCount: 0, approvalCount: 0, renewals: [] })
    if (options.method === 'POST') throw new Error('Lost response')
    if (path.startsWith('/api/client-')) return ++checks <= 3 ? failure('not_found', 404) : readReceipt(path)
    return failure('not_found', 404)
  })
  const adapter = createApiPortalAdapter({ confirmReceipt, baseUrl: 'https://api.example', fetchImpl: fetch })
  const load = () => adapter.load({ path: 'clients', resources: ['directory'], fresh: true, passive: true, recheckGrants: true })
  const pending = () => adapter.peekRecovery({ resource: 'update' })
  const interrupt = async input => {
    vi.useFakeTimers()
    try {
      const result = expect(adapter.invoke(input)).rejects.toMatchObject({ code: 'SAVE_UNCERTAIN', commandPending: true })
      await Promise.all([result, vi.advanceTimersByTimeAsync(10000)])
      expect(checks).toBe(3)
    } finally { vi.useRealTimers() }
  }
  return { context, fetch, adapter, load, pending, interrupt }
}

it.each(commands)('retires a confirmed Admin %s grant loss (case %#) without guessing from an unrelated change', async (area, input) => {
  const { context, fetch, load, pending, interrupt } = portal('admin')
  await load()
  await interrupt(input)
  context.blockedActions = ['clientDetails']
  await load()
  expect(pending()).toBe(true)
  context.blockedActions = [area]
  expect((await load()).user.approvalNeeded[area]).toBe(true)
  expect(pending()).toBe(false)
  expect(fetch.mock.calls.filter(([, options]) => options.method === 'POST')).toHaveLength(1)
})

it('keeps a Trainer schedule through an omitted capability but retires it after explicit withdrawal', async () => {
  const { context, adapter, load, pending, interrupt } = portal('trainer')
  await load()
  await interrupt(commands[0][1])
  delete context.canManageSchedules
  await load()
  expect(pending()).toBe(true)
  context.canManageSchedules = false
  expect((await load()).user.canManageSchedules).toBe(false)
  expect(pending()).toBe(false)
  expect(adapter.peekRecovery({ resource: 'weeklySchedule', id: weeklyInput().id })).toBeNull()
})

it('retains the original schedule on an unavailable receipt and releases it on explicit denial', async () => {
  let denied = false
  const { interrupt, load, pending, fetch } = portal('admin', () =>
    denied ? failure('forbidden', 403) : failure('unavailable', 503))
  await load()
  await interrupt(commands[0][1])
  await load()
  expect(pending()).toBe(true)
  denied = true
  await load()
  expect(pending()).toBe(false)
  expect(fetch.mock.calls.filter(([, options]) => options.method === 'POST')).toHaveLength(1)
})

it('cannot send a late schedule retry after losing access while checking the receipt', async () => {
  const reading = Promise.withResolvers()
  const receipt = Promise.withResolvers()
  const { adapter, context, load, pending, fetch, interrupt } = portal('admin', () => { reading.resolve(); return receipt.promise })
  await load()
  const submit = commands[0][1]
  await interrupt(submit)
  const retry = adapter.invoke({ ...submit, input: { ...submit.input, retryOnly: true } })
  await reading.promise
  context.blockedActions = ['sessionScheduling']
  await load()
  receipt.resolve(failure('not_found', 404))
  await expect(retry).rejects.toMatchObject({ commandPending: false })
  expect(pending()).toBe(false)
  expect(fetch.mock.calls.filter(([, options]) => options.method === 'POST')).toHaveLength(1)
})
