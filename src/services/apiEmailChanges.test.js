import { expect, it, vi } from 'vitest'
import { createApiPortalAdapter } from './apiPortalAdapter.js'
import { confirmReceipt } from './confirmReceipt.js'
import { createPortalServices } from './portalService.js'
import { authPolicy, failure, jsonResponse, sessionInfo, csrfToken } from '../test/api.js'
import { directoryData, directoryId } from '../test/directory.js'

const change = { id: directoryId(90), email: 'new@example.test', state: 'pending', signedOut: false }
const input = { id: directoryId(1), expectedVersion: 1, patch: { email: ' New@example.test ' } }
const update = { service: 'trainerService', operation: 'update', input }
const make = fetchImpl => createApiPortalAdapter({ baseUrl: 'https://api.example', fetchImpl })

it('reserves the normalized address without sending a verification code', async () => {
  const fetch = vi.fn(async url => jsonResponse(url.endsWith('/me') ? sessionInfo() : { ...change, state: 'requested' }))
  await make(fetch).invoke(update)
  const [, options] = fetch.mock.calls.find(([url]) => url.endsWith('/email-change'))
  expect(JSON.parse(options.body)).toEqual({ email: 'new@example.test', expectedVersion: 1 })
  expect(options.headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/)
  expect(options.headers['X-CSRF-Token']).toBe(csrfToken)
  expect(fetch.mock.calls.some(([url]) => url.endsWith('/send'))).toBe(false)
})

it('reconciles an uncertain manager request before any explicit identical retry', async () => {
  let posted = 0
  const fetch = vi.fn(async (url, options) => {
    if (url.endsWith('/me')) return jsonResponse(sessionInfo())
    if (options.method === 'POST') { posted++; throw new Error('response lost') }
    return jsonResponse({ ...change, state: 'requested' })
  })
  const adapter = make(fetch)
  await expect(adapter.invoke(update)).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
  await expect(adapter.invoke({ ...update, input: { ...input, patch: { email: 'other@example.test' } } })).rejects.toMatchObject({ code: 'SAVE_UNCERTAIN' })
  expect((await adapter.invoke(update)).email).toBe('new@example.test')
  expect(posted).toBe(1)
  expect(fetch.mock.calls.some(([url]) => url.includes('/api/trainer-email-requests/'))).toBe(true)
})

it('binds verification to the rendered login and rejects a changed cookie before sending the code', async () => {
  let token = csrfToken
  const fetch = vi.fn(async url => jsonResponse(url.endsWith('/auth/policy') ? authPolicy : url.endsWith('/api/directory') ? directoryData() : { ...sessionInfo(), csrfToken: token }))
  const services = createPortalServices(make(fetch))
  const snapshot = await services.load()
  token = 'b'.repeat(64)
  await expect(services.forSession(snapshot.sessionGeneration).auth.verifyEmailChange({ id: change.id, code: '123456' })).rejects.toMatchObject({ code: 'SESSION_CHANGED' })
  expect(fetch.mock.calls.filter(([, options]) => options.method === 'POST')).toHaveLength(0)
})

it('does not automatically repeat a lost send or verification request', async () => {
  const fetch = vi.fn(async (url, options) => options.method === 'POST' ? failure('AUTH_UNAVAILABLE', 503) : jsonResponse(sessionInfo()))
  const adapter = make(fetch)
  for (const operation of ['sendEmailCode', 'verifyEmailChange']) {
    await expect(adapter.session({ operation, input: { id: change.id, ...(operation === 'verifyEmailChange' ? { code: '123456' } : {}) } })).rejects.toMatchObject({ code: 'AUTH_UNAVAILABLE' })
  }
  expect(fetch.mock.calls.filter(([, options]) => options.method === 'POST')).toHaveLength(2)
})

it('validates the verification response before clearing the login', async () => {
  const fetch = vi.fn(async url => jsonResponse(url.endsWith('/me') ? sessionInfo() : { ...change, signedOut: true }))
  const adapter = make(fetch)
  await expect(adapter.session({ operation: 'verifyEmailChange', input: { id: change.id, code: '123456' } })).rejects.toMatchObject({ code: 'API_RESPONSE' })
  fetch.mockImplementation(async url => jsonResponse(url.endsWith('/me') ? sessionInfo() : { ...change, state: 'completed', signedOut: true }))
  expect((await adapter.session({ operation: 'reconcileEmailChange', input: { id: change.id } })).signedOut).toBe(true)
})

it('rejects malformed pending state and codes without fabricating an empty pending change', async () => {
  const fetch = vi.fn(async url => jsonResponse(url.endsWith('/me') ? sessionInfo() : {}))
  const adapter = make(fetch)
  await expect(adapter.session({ operation: 'pendingEmailChange', input: {} })).rejects.toMatchObject({ code: 'API_RESPONSE' })
  const count = fetch.mock.calls.length
  await expect(adapter.session({ operation: 'verifyEmailChange', input: { id: change.id, code: 'abcdef' } })).rejects.toMatchObject({ code: 'INVALID_CODE' })
  expect(fetch).toHaveBeenCalledTimes(count)
})


it('binds a correction to the reviewed request and retains it through lost-response recovery', async () => {
  let posted = 0
  const corrected = { ...change, id: directoryId(91), state: 'requested' }
  const fetch = vi.fn(async (url, options) => {
    if (url.endsWith('/me')) return jsonResponse(sessionInfo())
    if (options.method === 'POST') { posted++; throw new Error('response lost') }
    return jsonResponse(corrected)
  })
  const adapter = make(fetch)
  const correction = { ...update, input: { ...input, patch: { ...input.patch, supersedes: change.id } } }
  await expect(adapter.invoke(correction)).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
  expect(JSON.parse(fetch.mock.calls.find(([, options]) => options.method === 'POST')[1].body)).toEqual({ email: 'new@example.test', expectedVersion: 1, supersedes: change.id })
  await expect(adapter.invoke({ ...correction, input: { ...correction.input, patch: { ...input.patch, supersedes: directoryId(92) } } })).rejects.toMatchObject({ code: 'SAVE_UNCERTAIN' })
  expect(await adapter.invoke(correction)).toEqual(corrected)
  expect(posted).toBe(1)
})

it.each([null, change])('reuses trainer email status, including an empty result, and retires it after a write (%j)', async initial => {
  const { emptyDirectory, portalContextData } = await import('../test/directory.js')
  let current = initial, own = null
  const fetch = vi.fn(async (url, options) => {
    if (url.endsWith('/auth/policy')) return jsonResponse(authPolicy)
    if (url.endsWith('/me')) return jsonResponse({ ...sessionInfo(), readCaching: true })
    if (url.endsWith('/api/portal/context')) return jsonResponse(portalContextData({ ...sessionInfo(), readCaching: true }, emptyDirectory()))
    if (url.endsWith('/api/portal/summary')) return jsonResponse({ identity: sessionInfo(), unread: 0, renewalCount: 0, approvalCount: 0, renewals: [] })
    if (url.endsWith('/api/owner-profile')) return jsonResponse({ ...sessionInfo().user, version: 1, phone_country_code: '+65', phone_number: '91234567', birthday: '1990-01-02', gender: 'Other' })
    if (url.endsWith('/auth/email-change')) return jsonResponse({ change: own })
    if (url.endsWith(`/api/trainers/${input.id}/email-change`)) {
      if (options.method === 'POST') { current = { ...change, state: 'requested' }; return jsonResponse(current) }
      return jsonResponse({ change: current })
    }
    throw new Error(`Unexpected request: ${url}`)
  })
  const adapter = make(fetch)
  await adapter.load({ resources: ['directory'] })
  const read = () => adapter.session({ operation: 'pendingTrainerEmailChange', input: { id: input.id } })
  const identityReads = () => fetch.mock.calls.filter(([url]) => url.endsWith('/me')).length
  const verified = identityReads()
  expect(await read()).toEqual(initial)
  expect(identityReads()).toBe(verified)
  const requests = fetch.mock.calls.length
  expect(await read()).toEqual(initial)
  expect(fetch).toHaveBeenCalledTimes(requests)
  await adapter.invoke(update)
  expect(identityReads()).toBe(verified + 1)
  expect(await read()).toEqual({ ...change, state: 'requested' })
  const emailReads = fetch.mock.calls.filter(([url, options]) => url.endsWith(`/api/trainers/${input.id}/email-change`) && options.method === 'GET')
  expect(emailReads).toHaveLength(2)
  const status = (fresh = false) => adapter.session({ operation: 'pendingEmailChange', input: { fresh } })
  expect(await status()).toBeNull()
  own = change
  expect(await status()).toBeNull()
  expect(await status(true)).toEqual(change)
  expect(await status()).toEqual(change)
})

it.each([
  ['verifyEmailChange', 'verify', 'completed'],
  ['cancelEmailChange', 'cancel', 'superseded'],
])('uses only the matching reservation receipt after interrupted %s', async (operation, suffix, state) => {
  let key
  const fetch = vi.fn(async (url, options) => {
    if (url.endsWith('/me')) return jsonResponse(sessionInfo())
    if (url.endsWith('/email-change')) {
      key = options.headers['Idempotency-Key']
      return jsonResponse(change)
    }
    if (url.endsWith('/' + suffix)) {
      if (suffix === 'cancel') return failure('AUTH_BUSY', 409)
      throw new Error('Response interrupted')
    }
    if (url.endsWith('/api/trainer-email-requests/' + key)) return jsonResponse({ ...change, state })
    throw new Error('Unexpected request')
  })
  const adapter = createApiPortalAdapter({ baseUrl: 'https://api.example', fetchImpl: fetch, confirmReceipt })
  await adapter.invoke(update)
  const input = { id: change.id, ...(suffix === 'verify' && { code: '123456' }) }
  await expect(adapter.session({ operation, input })).resolves.toEqual({ ...change, state })
  const posts = fetch.mock.calls.filter(([, options]) => options.method === 'POST')
  expect(posts).toHaveLength(2)
  expect(posts[1][0]).toBe('https://api.example/auth/email-change/' + change.id + '/' + suffix)
  const [, read] = fetch.mock.calls.at(-1)
  expect(read.method).toBe('GET')
  expect(read.body).toBeUndefined()
})

it('does not infer a successful resend from unchanged or unrelated pending email states', async () => {
  let reads = 0
  const fetch = vi.fn(async (url, options) => {
    if (url.endsWith('/me')) return jsonResponse(sessionInfo())
    if (options.method === 'POST') throw new Error('Response interrupted')
    if (url.endsWith('/auth/email-change')) {
      reads++
      return jsonResponse({ change: reads === 3 ? { ...change, id: directoryId(99), state: 'sending' } : change })
    }
    throw new Error('Unexpected request')
  })
  const adapter = createApiPortalAdapter({ baseUrl: 'https://api.example', fetchImpl: fetch, confirmReceipt })
  await adapter.session({ operation: 'pendingEmailChange', input: {} })
  vi.useFakeTimers()
  try {
    const send = adapter.session({ operation: 'sendEmailCode', input: { id: change.id } })
    const result = expect(send).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
    await vi.advanceTimersByTimeAsync(2100)
    await result
    expect(reads).toBe(4)
    expect(fetch.mock.calls.filter(([, options]) => options.method === 'POST')).toHaveLength(1)
  } finally { vi.useRealTimers() }
})

it('isolates a missing email request by Trainer and recovers with the original key after changing profiles', async () => {
  const first = { ...input, patch: { email: 'first@example.test' } }
  const second = { ...input, id: directoryId(2) }
  const fetch = vi.fn(async (url, options) => {
    if (url.endsWith('/me')) return jsonResponse(sessionInfo())
    if (url.endsWith('/api/trainers/' + first.id + '/email-change')) throw new Error('Interrupted')
    if (options.method === 'POST') return jsonResponse(change)
    return jsonResponse({ ...change, id: directoryId(91), email: first.patch.email })
  })
  const adapter = make(fetch)
  await expect(adapter.invoke({ ...update, input: first })).rejects.toMatchObject({ commandPending: true })
  expect(await adapter.invoke({ ...update, input: second })).toEqual(change)
  expect((await adapter.invoke({ ...update, input: { ...first, retryOnly: true } })).email).toBe(first.patch.email)
  const posts = fetch.mock.calls.filter(([, options]) => options.method === 'POST')
  expect(posts).toHaveLength(2)
  expect(fetch.mock.calls.at(-1)[0]).toContain('/trainer-email-requests/' + posts[0][1].headers['Idempotency-Key'])
})
it('rejects consecutive domain dots before requesting a new staff address', async () => {
  const fetch = vi.fn()
  await expect(make(fetch).invoke({ ...update, input: { ...input, patch: { email: 'new@staff..example' } } })).rejects.toMatchObject({ code: 'INVALID_REQUEST' })
  expect(fetch).not.toHaveBeenCalled()
})
