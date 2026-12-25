import { expect, it, vi } from 'vitest'
import { createApiPortalAdapter } from './apiPortalAdapter.js'
import { createPortalServices } from './portalService.js'
import { renewalState } from './apiMessages.js'
import { directoryData, directoryId } from '../test/directory.js'
import { personalNotice } from '../test/messageApi.js'
import { authPolicy, failure, jsonResponse, sessionInfo, staff } from '../test/api.js'

const input = { id: directoryId(90), expectedClientVersion: 2 }
const result = { id: input.id, renewalStatus: 'removed', renewalDismissal: { at: '2026-10-13T12:00:00Z', by: { id: staff.id, name: staff.name } } }
function transport(handler, directory = directoryData) {
  return vi.fn(async (url, options) => {
    if (url.endsWith('/auth/policy')) return jsonResponse(authPolicy)
    if (url.endsWith('/me')) return jsonResponse(sessionInfo())
    if (url.endsWith('/api/directory')) return jsonResponse({ ...directory(), personalMessages: true, renewalDismissalWrites: true })
    return handler(url, options)
  })
}
const servicesFor = fetch => createPortalServices(createApiPortalAdapter({ fetchImpl: fetch }))

it('submits only the reviewed client version and decodes shared dismissal evidence', async () => {
  const fetch = transport(() => jsonResponse(result))
  expect(await servicesFor(fetch).messageService.dismissRenewal(input)).toEqual(result)
  const [url, options] = fetch.mock.calls.find(([, options]) => options.method === 'POST')
  expect(new URL(url).pathname).toBe(`/api/messages/${input.id}/dismiss-renewal`)
  expect(JSON.parse(options.body)).toEqual({ expectedClientVersion: 2 })
  expect(options.headers['Idempotency-Key']).toBeTruthy()
})

it('reconciles a committed removal on snapshot reload without repeating the write', async () => {
  let writes = 0
  const services = servicesFor(transport((url, options) => {
    if (options.method === 'POST') { writes++; throw new Error('offline') }
    return jsonResponse(url.includes('/renewal-dismissal-saves/') ? result : [personalNotice({ kind: 'renewal', ...result })])
  }))
  await expect(services.messageService.dismissRenewal(input)).rejects.toThrow()
  const snapshot = await services.load()
  expect(snapshot).not.toHaveProperty('renewalDismissalPending')
  expect(services.peekRecovery({ resource: 'update' })).toBe(false)
  expect(snapshot.capabilities.renewalDismissalWrites).toBe(true)
  expect(snapshot.data.messages[0].renewalDismissal).toEqual(result.renewalDismissal)
  expect(writes).toBe(1)
})

it('retains the original unresolved body through reload and requires identical explicit retry', async () => {
  let writes = 0
  const fetch = transport((url, options) => {
    if (options.method === 'POST') { if (++writes === 1) throw new Error('offline'); return jsonResponse(result) }
    return url.includes('/renewal-dismissal-saves/') ? failure('not_found', 404) : jsonResponse([])
  })
  const services = servicesFor(fetch)
  await expect(services.messageService.dismissRenewal(input)).rejects.toThrow()
  expect(await services.load()).not.toHaveProperty('renewalDismissalPending')
  expect(services.peekRecovery({ resource: 'update' })).toBe(true)
  await expect(services.messageService.dismissRenewal({ ...input, expectedClientVersion: 3 })).rejects.toMatchObject({ code: 'SAVE_UNCERTAIN' })
  expect(await services.messageService.dismissRenewal(input)).toEqual(result)
  const attempts = fetch.mock.calls.filter(([, options]) => options.method === 'POST').map(([, options]) => options)
  expect(attempts[0].body).toBe(attempts[1].body)
  expect(attempts[0].headers['Idempotency-Key']).toBe(attempts[1].headers['Idempotency-Key'])
})

it('accepts an already-renewed result without inventing dismissal evidence', async () => {
  const saved = { id: input.id, renewalStatus: 'renewed', renewalDismissal: null }
  expect(await servicesFor(transport(() => jsonResponse(saved))).messageService.dismissRenewal(input)).toEqual(saved)
})

it('rejects missing review versions before posting', async () => {
  const fetch = transport(() => jsonResponse(result))
  await expect(servicesFor(fetch).messageService.dismissRenewal({ id: input.id })).rejects.toMatchObject({ code: 'INVALID_REQUEST' })
  expect(fetch.mock.calls.filter(([, options]) => options.method === 'POST')).toHaveLength(0)
})

it('rejects invalid or excessive dismissal evidence and mismatched result identity', async () => {
  for (const value of [{ ...result, renewalDismissal: null }, { ...result, renewalStatus: 'active' }, { ...result, readBy: {} }, { ...result, renewalDismissal: { ...result.renewalDismissal, by: { ...result.renewalDismissal.by, email: 'private@example.test' } } }]) expect(() => renewalState(value)).toThrow()
  await expect(servicesFor(transport(() => jsonResponse({ ...result, id: directoryId(91) }))).messageService.dismissRenewal(input)).rejects.toMatchObject({ code: 'API_RESPONSE' })
})

it('keeps a forbidden dismissal rejection definitive and permits a new reviewed attempt', async () => {
  let writes = 0
  const fetch = transport(() => ++writes === 1 ? failure('not_found', 404) : jsonResponse(result))
  const services = servicesFor(fetch)
  await expect(services.messageService.dismissRenewal(input)).rejects.toMatchObject({ code: 'not_found' })
  expect(await services.messageService.dismissRenewal({ ...input, expectedClientVersion: 3 })).toEqual(result)
  const attempts = fetch.mock.calls.filter(([, options]) => options.method === 'POST')
  expect(attempts[0][1].headers['Idempotency-Key']).not.toBe(attempts[1][1].headers['Idempotency-Key'])
})

it('lets the next renewal proceed when the first was renewed elsewhere during an interrupted removal', async () => {
  const next = { ...input, id: directoryId(94) }
  const writes = []
  const services = servicesFor(transport((url, options) => {
    if (options.method === 'POST') {
      writes.push(new URL(url).pathname)
      if (writes.length === 1) throw new Error('Interrupted')
      return jsonResponse({ ...result, id: next.id })
    }
    if (url.includes('/renewal-dismissal-saves/')) return failure('not_found', 404)
    return jsonResponse([
      personalNotice({ id: input.id, kind: 'renewal', renewalStatus: 'renewed' }),
      personalNotice({ id: next.id, kind: 'renewal', renewalStatus: 'active' }),
    ])
  }))
  await expect(services.messageService.dismissRenewal(input)).rejects.toThrow()
  expect((await services.load()).data.messages[0].renewalStatus).toBe('renewed')
  await expect(services.messageService.dismissRenewal(next)).resolves.toMatchObject({ id: next.id })
  expect(writes).toEqual([input.id, next.id].map(id => '/api/messages/' + id + '/dismiss-renewal'))
  expect(services.peekRecovery({ resource: 'update' })).toBe(false)
})

it('retires a previous client version only after a missing receipt and the matching renewal and client are both visible', async () => {
  let version = 2, showRow = true, showClient = true, offline = false
  const row = personalNotice({ id: input.id, kind: 'renewal', renewalStatus: 'active', clientId: directoryId(7) })
  const directory = () => {
    const data = directoryData()
    data.clients[0].version = version
    return data
  }
  const writes = []
  const services = servicesFor(transport((url, options) => {
    if (options.method === 'POST') {
      writes.push(options)
      if (writes.length === 1) throw new Error('Interrupted')
      return jsonResponse(result)
    }
    if (url.includes('/renewal-dismissal-saves/')) return offline ? failure('unavailable', 503) : failure('not_found', 404)
    return jsonResponse(showRow ? [{ ...row, clientId: showClient ? row.clientId : directoryId(99) }] : [])
  }, directory))
  await expect(services.messageService.dismissRenewal(input)).rejects.toThrow()
  const refresh = async pending => {
    await services.load()
    expect(services.peekRecovery({ resource: 'update' })).toBe(pending)
    expect(writes).toHaveLength(1)
  }
  await refresh(true)
  version = 3
  showRow = false
  await refresh(true)
  showRow = true
  showClient = false
  await refresh(true)
  showClient = true
  offline = true
  await refresh(true)
  offline = false
  await refresh(false)
  await expect(services.messageService.dismissRenewal({ ...input, expectedClientVersion: 3 })).resolves.toEqual(result)
  expect(writes).toHaveLength(2)
  expect(writes[1].headers['Idempotency-Key']).not.toBe(writes[0].headers['Idempotency-Key'])
  expect(JSON.parse(writes[1].body)).toEqual({ expectedClientVersion: 3 })
})
