import { portalContextData } from '../test/directory.js'
import { expect, it, vi } from 'vitest'
import { createApiPortalAdapter } from './apiPortalAdapter.js'
import { jsonResponse, sessionInfo, staff } from '../test/api.js'

const details = { name: 'Updated Owner', email: staff.email, phone_country_code: '+65', phone_number: '91234567', birthday: '1990-01-02', gender: 'Other' }
const input = { id: staff.id, expectedVersion: 1, details }
const saved = { id: staff.id, version: 2, ...details }
const command = { service: 'ownerService', operation: 'saveProfile', input }

it('recovers a lost Owner save from its receipt without a second write', async () => {
  const fetch = vi.fn(async (url, options) => {
    if (url.endsWith('/me')) return jsonResponse(sessionInfo())
    if (options.method === 'POST') throw new Error('response lost')
    return jsonResponse(saved)
  })
  const adapter = createApiPortalAdapter({ baseUrl: 'https://api.example', fetchImpl: fetch })
  await expect(adapter.invoke(command)).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
  await expect(adapter.invoke({ ...command, input: { ...input, details: { ...details, name: 'Different' } } })).rejects.toMatchObject({ code: 'SAVE_UNCERTAIN' })
  expect(await adapter.invoke(command)).toEqual(saved)
  expect(fetch.mock.calls.filter(([, options]) => options.method === 'POST')).toHaveLength(1)
  expect(fetch.mock.calls.some(([url]) => url.includes('/api/owner-profile/saves/'))).toBe(true)
})

it('rejects a profile read for a different identity', async () => {
  const fetch = vi.fn(async url => jsonResponse(url.endsWith('/me') ? sessionInfo() : { ...saved, id: '00000000-0000-4000-8000-000000000002' }))
  const adapter = createApiPortalAdapter({ baseUrl: 'https://api.example', fetchImpl: fetch })
  await expect(adapter.invoke({ service: 'ownerService', operation: 'getProfile', input: {} })).rejects.toMatchObject({ code: 'API_RESPONSE' })
})

it('reserves the Owner email without sending a code or changing identity', async () => {
  const change = { id: '00000000-0000-4000-8000-000000000003', email: 'new-owner@example.test', state: 'requested', signedOut: false }
  const fetch = vi.fn(async url => jsonResponse(url.endsWith('/me') ? sessionInfo() : change))
  const adapter = createApiPortalAdapter({ baseUrl: 'https://api.example', fetchImpl: fetch })
  expect(await adapter.session({ operation: 'requestOwnerEmailChange', input: { email: change.email, expectedVersion: 1 } })).toEqual(change)
  expect(fetch.mock.calls.some(([url]) => url.endsWith('/api/owner-profile/email-change'))).toBe(true)
  expect(fetch.mock.calls.some(([url]) => url.endsWith('/send'))).toBe(false)
})

it('warms profile and passive email concurrently and reuses both verified results', async () => {
  const { authPolicy } = await import('../test/api.js')
  const { emptyDirectory } = await import('../test/directory.js')
  let releaseProfile, releaseDirectory, emailStarted
  const started = new Promise(resolve => { emailStarted = resolve })
  const fetch = vi.fn(async (url, options) => {
    if (url.endsWith('/auth/policy')) return jsonResponse(authPolicy)
    if (url.endsWith('/api/portal/summary')) return jsonResponse({ identity: sessionInfo(), unread: 0, renewalCount: 0, approvalCount: 0, renewals: [] })
    if (url.endsWith('/me')) return jsonResponse({ ...sessionInfo(), readCaching: true })
    if (url.endsWith('/api/portal/context')) return new Promise(resolve => { releaseDirectory = () => resolve(jsonResponse(portalContextData({ ...sessionInfo(), readCaching: true }, emptyDirectory()))) })
    expect(options.headers['X-CSRF-Token']).toBe(sessionInfo().csrfToken)
    if (url.endsWith('/api/owner-profile')) return new Promise(resolve => { releaseProfile = () => resolve(jsonResponse(saved)) })
    if (url.endsWith('/auth/email-change')) { emailStarted(); return jsonResponse({ change: null }) }
    throw new Error(`Unexpected request: ${url}`)
  })
  const adapter = createApiPortalAdapter({ baseUrl: 'https://api.example', fetchImpl: fetch })
  const loading = adapter.load({ resources: ['directory'], onSnapshot: () => {} })
  await started
  expect(releaseProfile).toEqual(expect.any(Function))
  await vi.waitFor(() => expect(releaseDirectory).toEqual(expect.any(Function)))
  releaseProfile()
  releaseDirectory()
  const snapshot = await loading
  expect(snapshot.accountReads).toEqual({ profile: saved, emailChange: null })
  const callsAfterLogin = fetch.mock.calls.length
  expect(await adapter.invoke({ service: 'ownerService', operation: 'getProfile', input: {} })).toEqual(saved)
  expect(await adapter.session({ operation: 'pendingEmailChange', input: {} })).toBeNull()
  expect(fetch).toHaveBeenCalledTimes(callsAfterLogin)
  expect(fetch.mock.calls.filter(([url]) => url.endsWith('/api/owner-profile'))).toHaveLength(1)
  expect(fetch.mock.calls.filter(([url]) => url.endsWith('/auth/email-change'))).toHaveLength(1)
})

it('surfaces an account lock immediately while the independent directory read is held', async () => {
  const { authPolicy, failure } = await import('../test/api.js')
  const { emptyDirectory } = await import('../test/directory.js')
  let releaseDirectory, rejectProfile
  const updates = []
  const fetch = vi.fn(async url => {
    if (url.endsWith('/auth/policy')) return jsonResponse(authPolicy)
    if (url.endsWith('/api/portal/summary')) return jsonResponse({ identity: sessionInfo(), unread: 0, renewalCount: 0, approvalCount: 0, renewals: [] })
    if (url.endsWith('/me')) return jsonResponse({ ...sessionInfo(), readCaching: true })
    if (url.endsWith('/api/portal/context')) return new Promise(resolve => { releaseDirectory = () => resolve(jsonResponse(portalContextData({ ...sessionInfo(), readCaching: true }, emptyDirectory()))) })
    if (url.endsWith('/api/owner-profile')) return new Promise(resolve => { rejectProfile = () => resolve(failure('DAILY_MFA_REQUIRED', 423)) })
    if (url.endsWith('/auth/email-change')) return jsonResponse({ change: null })
    throw new Error(`Unexpected request: ${url}`)
  })
  const adapter = createApiPortalAdapter({ baseUrl: 'https://api.example', fetchImpl: fetch })
  const pending = adapter.load({ resources: ['directory'], onSnapshot: value => updates.push(value) })
  const rejected = expect(pending).resolves.toMatchObject({ user: { id: staff.id }, data: null, dailyMfa: { state: 'locked' } })
  await vi.waitFor(() => expect(releaseDirectory).toEqual(expect.any(Function)))
  rejectProfile()
  await rejected
  expect(updates).toEqual([])
  releaseDirectory()
  await Promise.resolve(); await Promise.resolve()
  expect(updates).toEqual([])
})


it('updates the exact cached Owner profile from a validated save without another profile GET', async () => {
  const { authPolicy } = await import('../test/api.js')
  const { emptyDirectory } = await import('../test/directory.js')
  const fetch = vi.fn(async (url, options) => {
    if (url.endsWith('/auth/policy')) return jsonResponse(authPolicy)
    if (url.endsWith('/me')) return jsonResponse({ ...sessionInfo(), readCaching: true })
    if (url.endsWith('/api/portal/context')) return jsonResponse(portalContextData({ ...sessionInfo(), readCaching: true }, emptyDirectory()))
    if (url.endsWith('/api/portal/summary')) return jsonResponse({ identity: sessionInfo(), unread: 0, renewalCount: 0, approvalCount: 0, renewals: [] })
    if (url.endsWith('/api/owner-profile')) return jsonResponse(options.method === 'POST' ? saved : { ...saved, version: 1, name: 'Original' })
    if (url.endsWith('/auth/email-change')) return jsonResponse({ change: null })
    throw new Error(`Unexpected request ${url}`)
  })
  const adapter = createApiPortalAdapter({ baseUrl: 'https://api.example', fetchImpl: fetch })
  await adapter.load({ resources: ['directory'] })
  await adapter.invoke(command)
  const next = await adapter.load({ resources: ['directory'] })
  expect(next.accountReads.profile).toEqual(saved)
  expect(fetch.mock.calls.filter(([url]) => url.endsWith('/auth/email-change'))).toHaveLength(1)
  expect(fetch.mock.calls.filter(([url]) => url.endsWith('/api/portal/context'))).toHaveLength(1)
  expect(fetch.mock.calls.filter(([url, options]) => url.endsWith('/api/owner-profile') && options.method === 'GET')).toHaveLength(1)
})
