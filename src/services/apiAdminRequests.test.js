import { expect, it, vi } from 'vitest'
import { createApiPortalAdapter } from './apiPortalAdapter.js'
import { createPortalServices } from './portalService.js'
import { authPolicy, failure, jsonResponse, sessionInfo, staff } from '../test/api.js'
import { directoryId, emptyDirectory } from '../test/directory.js'

const adminId = directoryId(83)
const a = directoryId(91)
const b = directoryId(92)
async function fixture(role = 'owner') {
  const actor = { ...staff, role, id: role === 'admin' ? adminId : staff.id }
  const identity = { ...sessionInfo(), user: actor }
  const proposal = (id, status = 'pending') => ({
    id, actorName: 'Admin', actorId: adminId, area: 'content', operation: 'content.save',
    body: { body: { draft: { title: 'Title', body: 'Reviewed', key: 'about', status: 'draft' } } },
    status, createdAt: '2026-10-05T01:00:00Z', version: status === 'pending' ? 1 : 2,
    resolvedAt: status === 'pending' ? null : '2026-10-05T03:00:00Z', resolvedBy: status === 'pending' ? null : actor.id,
  })
  const state = { receipt: 'missing', first: 'pending', preflight: true, lost: true }
  const writes = []
  const fetchImpl = vi.fn(async (url, options) => {
    const { pathname, searchParams } = new URL(url)
    if (pathname === '/auth/policy') return jsonResponse(authPolicy)
    if (pathname === '/me') return state.preflight ? jsonResponse(identity) : failure('service_unavailable', 503)
    if (pathname === '/api/directory') return jsonResponse({ ...emptyDirectory(), viewerId: actor.id })
    if (pathname === '/api/portal/approvals') {
      const subject = searchParams.get('subject')
      const items = [proposal(subject, subject === a ? state.first : 'pending')]
      return jsonResponse({ identity, subject, page: 1, pageCount: 1, total: 1, items })
    }
    if (pathname.startsWith('/api/admin-requests/decisions/')) {
      if (state.receipt === 'offline') return failure('unavailable', 503)
      if (state.receipt === 'missing') return failure('not_found', 404)
      return jsonResponse(proposal(a, state.receipt))
    }
    if (options.method === 'POST') {
      const body = JSON.parse(options.body)
      writes.push({ pathname, key: options.headers['Idempotency-Key'], body })
      if (state.lost) throw new Error('Interrupted')
      return jsonResponse(proposal(pathname.split('/')[3], body.decision))
    }
    throw new Error('Unexpected request ' + pathname)
  })
  const services = createPortalServices(createApiPortalAdapter({ fetchImpl }))
  await services.load()
  const input = { id: a, expectedVersion: 1, decision: role === 'owner' ? 'approved' : 'cancelled' }
  const held = () => services.peekRecovery({ resource: 'update' })
  return { services, state, writes, input, held }
}

it.each(['owner', 'admin'])('keeps historical %s decisions independent and restores only the original intent', async role => {
  const { services, state, writes, input, held } = await fixture(role)
  await expect(services.decideAdminRequest(input)).rejects.toMatchObject({ commandPending: true })
  state.lost = false
  state.receipt = 'offline'
  const second = await services.readAdminRequests({ subject: b })
  expect(second.pending).toBeNull()
  expect(second.items[0].id).toBe(b)
  await expect(services.decideAdminRequest({ ...input, id: b })).resolves.toMatchObject({ id: b, status: input.decision })
  expect(held()).toBe(true)
  state.receipt = 'missing'
  const original = await services.readAdminRequests({ subject: a })
  expect(original.pending).toEqual(input)
  expect(writes).toHaveLength(2)
  await expect(services.decideAdminRequest({ ...input, retryOnly: true })).resolves.toMatchObject({ id: a })
  expect(writes).toHaveLength(3)
  expect(writes[2]).toEqual(writes[0])
  expect(writes[0].body).toEqual({ expectedVersion: 1, decision: input.decision })
  expect(writes[1].key).not.toBe(writes[0].key)
  expect(held()).toBe(false)
})

it('releases only a confirmed stale historical decision after checking its missing private receipt', async () => {
  const { services, state, writes, input, held } = await fixture()
  await expect(services.decideAdminRequest(input)).rejects.toMatchObject({ commandPending: true })
  state.first = 'cancelled'
  state.receipt = 'offline'
  await services.readAdminRequests({ subject: b })
  expect(held()).toBe(true)
  state.receipt = 'missing'
  await services.readAdminRequests({ subject: b })
  expect(held()).toBe(false)
  await expect(services.decideAdminRequest({ ...input, retryOnly: true })).rejects.toMatchObject({ code: 'SAVE_SETTLED' })
  expect(writes).toHaveLength(1)
})

it('hands an open approval its confirmed result after another read recovered the private receipt', async () => {
  const { services, state, writes, input, held } = await fixture()
  await expect(services.decideAdminRequest(input)).rejects.toMatchObject({ commandPending: true })
  state.first = state.receipt = 'approved'
  await services.readAdminRequests({ subject: b })
  expect(held()).toBe(false)
  await expect(services.decideAdminRequest({ ...input, retryOnly: true })).resolves.toMatchObject({ id: a, status: 'approved' })
  expect(writes).toHaveLength(1)
})

it('distinguishes an unsent historical approval from a lost one during an account outage', async () => {
  const { services, state, writes, input, held } = await fixture()
  state.preflight = false
  await expect(services.decideAdminRequest(input)).rejects.toMatchObject({ status: 503, commandPending: false })
  expect(held()).toBe(false)
  state.preflight = true
  await expect(services.decideAdminRequest(input)).rejects.toMatchObject({ commandPending: true })
  state.preflight = false
  await expect(services.decideAdminRequest({ ...input, retryOnly: true })).rejects.toMatchObject({ status: 503, commandPending: true })
  expect(held()).toBe(true)
  expect(writes).toHaveLength(1)
})

it('rejects a historical decision outside the actor role and retains the original after a wrong receipt', async () => {
  const { services, state, writes, input, held } = await fixture('admin')
  await expect(services.decideAdminRequest({ ...input, decision: 'approved' })).rejects.toMatchObject({ code: 'forbidden' })
  await expect(services.decideAdminRequest(input)).rejects.toMatchObject({ commandPending: true })
  state.receipt = 'approved'
  await expect(services.readAdminRequests({ subject: a })).rejects.toMatchObject({ code: 'API_RESPONSE' })
  expect(held()).toBe(true)
  expect(writes).toHaveLength(1)
})

it('keeps the original proposal reviewable if only its private receipt is unavailable', async () => {
  const { services, state, writes, input, held } = await fixture()
  await expect(services.decideAdminRequest(input)).rejects.toMatchObject({ commandPending: true })
  state.receipt = 'offline'
  const current = await services.readAdminRequests({ subject: a })
  expect(current.pending).toEqual(input)
  expect(current.items[0]).toMatchObject({ id: a, status: 'pending' })
  await expect(services.decideAdminRequest({ ...input, retryOnly: true })).rejects.toMatchObject({ commandPending: true })
  expect(writes).toHaveLength(1)
  expect(held()).toBe(true)
})
