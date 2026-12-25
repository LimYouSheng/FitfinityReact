import { act, cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { PortalDataProvider } from './PortalDataProvider.jsx'
import usePortalData from '../hooks/usePortalData.js'
import { createConfiguredPortalServices } from '../services/defaultPortalServices.js'
import { authPolicy, jsonResponse, sessionInfo } from '../test/api.js'
import { emptyDirectory } from '../test/directory.js'
import { NotificationProvider } from './NotificationProvider.jsx'
import FailureFeedback from './FailureFeedback.jsx'

afterEach(cleanup)
const snapshot = () => ({ user: { id: 'verified-owner', role: 'owner' }, sessionGeneration: 0, policy: { timeZone: 'Asia/Singapore' }, businessDate: '2026-10-13', data: {}, capabilities: { realAuthentication: true, clientCreation: true, trainerCreation: true } })

it.each(['client', 'trainer'])('retains a %s draft during directory outages and retires it on verified identity change', async kind => {
  let current, fail = false, identity = false
  const services = { load: vi.fn(async () => {
    if (fail) throw Object.assign(new Error('Directory unavailable'), identity ? { verifiedIdentity: { id: 'replacement', role: 'admin', sessionGeneration: 1 } } : {})
    return snapshot()
  }) }
  function Probe() { current = usePortalData(); return null }
  render(<PortalDataProvider services={services}><Probe /></PortalDataProvider>)
  await waitFor(() => expect(current[`${kind}Creation`]).toBeTruthy())
  const creation = current[`${kind}Creation`], version = creation.version()
  creation.update({ form: { draft: { name: 'Retained private client' }, submitted: { original: true } } })
  fail = true
  await act(async () => { await current.refresh().catch(() => {}) })
  expect(current.snapshot.user.id).toBe('verified-owner')
  expect(current[`${kind}Creation`]).toBe(creation)
  expect(creation.getSnapshot().form.draft.name).toBe('Retained private client')
  identity = true
  await act(async () => { await current.refresh().catch(() => {}) })
  expect(current[`${kind}Creation`]).toBeNull()
  expect(creation.update({ form: { created: 'late old result' } }, version)).toBe(false)
  expect(creation.getSnapshot()).toEqual({})
})

it.each(['client', 'trainer'])('forbidden %s creation retires the private workflow and removes the directory', async kind => {
  let current
  const services = { load: vi.fn(async () => snapshot()), [`${kind}Service`]: { create: vi.fn(async () => { throw Object.assign(new Error('No current authority'), { code: 'forbidden', status: 403 }) }) } }
  function Probe() { current = usePortalData(); return null }
  render(<PortalDataProvider services={services}><Probe /></PortalDataProvider>)
  await waitFor(() => expect(current[`${kind}Creation`]).toBeTruthy())
  const original = current[`${kind}Creation`]
  original.update({ form: { submitted: { original: true } } })
  await act(async () => { await current.services[`${kind}Service`].create({ draft: {} }).catch(() => {}) })
  expect(current[`${kind}Creation`]).toBeNull()
  expect(current.snapshot).toBeNull()
  expect(original.getSnapshot()).toEqual({})
})

it.each(['client', 'trainer'])('retires private %s drafts when a later snapshot read discovers a changed login', async kind => {
  let current, changed = false
  const services = { load: vi.fn(async () => {
    if (changed) throw Object.assign(new Error('Login changed during Messages read'), { code: 'SESSION_CHANGED', verifiedIdentity: { id: 'verified-owner', role: 'owner', sessionGeneration: 0 } })
    return snapshot()
  }) }
  function Probe() { current = usePortalData(); return null }
  render(<PortalDataProvider services={services}><Probe /></PortalDataProvider>)
  await waitFor(() => expect(current[`${kind}Creation`]).toBeTruthy())
  const original = current[`${kind}Creation`], version = original.version()
  original.update({ form: { draft: { name: 'Private client' } } })
  changed = true
  await act(async () => { await current.refresh().catch(() => {}) })
  expect(current.snapshot).toBeNull()
  expect(current[`${kind}Creation`]).toBeNull()
  expect(original.getSnapshot()).toEqual({})
  expect(original.update({ form: { draft: { name: 'Late result' } } }, version)).toBe(false)
})

it('keeps notes drafts editable through an outage and retires them on logout or verified identity changes', async () => {
  let current, failure = null, identity = snapshot()
  const services = { load: vi.fn(async () => { if (failure) throw failure; return identity }) }
  function Probe() { current = usePortalData(); return null }
  render(<PortalDataProvider services={services}><Probe /></PortalDataProvider>)
  await waitFor(() => expect(current.snapshot?.user).toBeTruthy())
  const original = current.draftRecovery
  original.set('client/one/remarks', { draft: 'Private unsaved note', reviewed: { expectedVersion: 2 } })
  failure = Object.assign(new Error('Offline'), { code: 'NETWORK_ERROR' })
  await act(async () => { await current.refresh().catch(() => {}) })
  expect(current.snapshot.user.id).toBe('verified-owner')
  expect(current.draftRecovery.get('client/one/remarks')).toEqual({ draft: 'Private unsaved note', reviewed: { expectedVersion: 2 } })
  expect(original.get('client/one/remarks')).toEqual({ draft: 'Private unsaved note', reviewed: { expectedVersion: 2 } })
  original.set('client/one/remarks', { draft: 'Edited while offline', reviewed: { expectedVersion: 2 } })
  failure = null
  await act(async () => { await current.refresh() })
  expect(current.draftRecovery.get('client/one/remarks')).toEqual({ draft: 'Edited while offline', reviewed: { expectedVersion: 2 } })
  identity = { ...snapshot(), user: { id: 'different-owner', role: 'owner' }, sessionGeneration: 1 }
  await act(async () => { await current.refresh() })
  expect(current.draftRecovery.get('client/one/remarks')).toBeUndefined()
  original.set('client/one/remarks', { draft: 'Old identity callback' })
  expect(current.draftRecovery.get('client/one/remarks')).toBeUndefined()
  current.draftRecovery.set('client/one/remarks', { draft: 'New identity' })
  identity = { ...snapshot(), user: null }
  await act(async () => { await current.refresh() })
  identity = snapshot()
  await act(async () => { await current.refresh() })
  expect(current.draftRecovery.get('client/one/remarks')).toBeUndefined()
})

it('loads once at bootstrap and once per focus event without a second identity-triggered refresh', async () => {
  let current
  const services = { load: vi.fn(async () => snapshot()) }
  function Probe() { current = usePortalData(); return null }
  render(<PortalDataProvider services={services}><Probe /></PortalDataProvider>)
  await waitFor(() => expect(current.snapshot?.user).toBeTruthy())
  expect(services.load).toHaveBeenCalledTimes(1)
  await act(async () => { window.dispatchEvent(new Event('focus')) })
  expect(services.load).toHaveBeenCalledTimes(2)
})

it.each(['page', 'notes'])('shows the replacement account when a %s read overlaps an identity-changing refresh', async overlapping => {
  let current, changing = false, hold = false
  const waiting = []
  const replacement = { ...sessionInfo(), csrfToken: 'b'.repeat(64), user: { ...sessionInfo().user, id: '00000000-0000-4000-8000-000000000002', role: 'admin' } }
  const fetch = vi.fn(async url => {
    if (url.endsWith('/auth/policy')) return jsonResponse(authPolicy)
    if (url.endsWith('/api/directory')) return jsonResponse({ ...emptyDirectory(), ...(changing ? { viewerId: '00000000-0000-4000-8000-000000000002' } : {}) })
    if (url.endsWith('/me') && hold) return new Promise(resolve => waiting.push(resolve))
    return jsonResponse(changing ? replacement : sessionInfo())
  })
  const services = createConfiguredPortalServices({ mode: 'api', baseUrl: 'https://api.example', fetchImpl: fetch })
  function Probe() {
    current = usePortalData()
    return !current.snapshot && current.error ? <FailureFeedback error={{ message: current.error, code: current.errorCode }} reading /> : null
  }
  render(<NotificationProvider><PortalDataProvider services={services}><Probe /></PortalDataProvider></NotificationProvider>)
  await waitFor(() => expect(current.snapshot?.user.role).toBe('owner'))
  current.draftRecovery.set('remarks', { draft: 'Owner only' })
  await act(async () => { window.dispatchEvent(new Event('offline')) })
  expect(current.noConnection).toBe(true)
  changing = true
  hold = true
  let first, second
  await act(async () => {
    first = (overlapping === 'page' ? current.refresh({ waitForBackground: true }) : current.services.readClientNotes({ id: '00000000-0000-4000-8000-000000000003', version: 1, people: [] })).catch(error => error)
    second = current.refresh({ waitForBackground: true }).catch(error => error)
  })
  expect(waiting.length).toBeGreaterThan(0)
  hold = false
  await act(async () => {
    for (const finish of waiting) finish(jsonResponse(replacement))
    await Promise.all([first, second])
  })
  await waitFor(() => expect({ role: current.snapshot?.user.role, error: current.error, code: current.errorCode }).toEqual({ role: 'admin', error: '', code: '' }))
  if (overlapping === 'notes') {
    expect(await first).toMatchObject({ code: 'SESSION_CHANGED' })
    expect(fetch.mock.calls.some(([url]) => url.endsWith('/notes'))).toBe(false)
  }
  expect(current.draftRecovery.get('remarks')).toBeUndefined()
})


it('retains permitted Trainer creation in the same login and retires it when the grant is withdrawn', async () => {
  let current, allowed = true
  const services = { load: vi.fn(async () => ({ ...snapshot(), user: { id: 'trainer-user', role: 'trainer', trainerId: 'own' },
    capabilities: { realAuthentication: true, clientCreation: allowed } })) }
  function Probe() { current = usePortalData(); return null }
  render(<PortalDataProvider services={services}><Probe /></PortalDataProvider>)
  await waitFor(() => expect(current.clientCreation).toBeTruthy())
  const original = current.clientCreation
  original.update({ form: { draft: { name: 'Retained client' } } })
  await act(async () => current.refresh())
  expect(current.clientCreation).toBe(original)
  expect(original.getSnapshot().form.draft.name).toBe('Retained client')
  allowed = false
  await act(async () => current.refresh())
  expect(current.clientCreation).toBeNull()
  expect(original.getSnapshot()).toEqual({})
})

it.each([
  'reviewPackageAction', 'deactivatePackage', 'saveAssessment', 'update',
  'reviewAssessmentPdfs', 'importAssessmentPdfs', 'exportAssessmentPdfs',
])('withholds revoked controls and refreshes once after %s without replay', async method => {
  let current, release
  const client = method === 'update', forms = method.includes('Assessment')
  const initial = snapshot()
  initial.user.role = 'trainer'
  initial.user.healthFormExchange = true
  initial.canExchangeHealthForms = true
  initial.capabilities = { ...initial.capabilities, packageActionWrites: true, clientRenewalWrites: true, clientAssessmentWorkflows: true, clientPersonalWrites: true }
  const denied = Object.assign(new Error('Permission changed'), { code: 'forbidden', status: 403 })
  const operation = vi.fn(async () => { throw denied })
  const services = { load: vi.fn().mockResolvedValueOnce(initial).mockImplementation(() => new Promise(resolve => { release = resolve })),
    reviewPackageAction: operation, reviewAssessmentPdfs: operation,
    importAssessmentPdfs: operation, exportAssessmentPdfs: operation, clientService: { deactivatePackage: operation, saveAssessment: operation, update: operation } }
  function Probe() { current = usePortalData(); return null }
  render(<PortalDataProvider services={services}><Probe /></PortalDataProvider>)
  await waitFor(() => expect(current.clientCreation).toBeTruthy())
  const prior = current.clientCreation
  const action = current.services[method] ?? current.services.clientService[method]
  await act(async () => { await expect(action({})).rejects.toBe(denied) })
  expect(services.load).toHaveBeenCalledTimes(2)
  expect(current.snapshot.user).toEqual({ ...initial.user, healthFormExchange: !forms })
  expect(current.snapshot.canExchangeHealthForms).toBe(!forms)
  if (forms) expect(current.clientCreation).toBe(prior)
  expect(current.snapshot.capabilities.clientCreation).toBe(!client)
  expect(current.snapshot.capabilities.clientAssessmentWorkflows).toBe(true)
  expect(current.snapshot.capabilities.packageActionWrites).toBe(client || forms)
  const confirmed = { ...current.snapshot, serverAt: 'confirmed' }
  await act(async () => release(confirmed))
  expect(current.snapshot.serverAt).toBe('confirmed')
  expect(operation).toHaveBeenCalledTimes(1)
})

it.each(['offline', 'switch'])('keeps a denied assessment isolated when the grant check encounters %s', async scenario => {
  let current, complete, fail
  const trainer = snapshot()
  trainer.user = { id: 'trainer', role: 'trainer' }
  trainer.capabilities.clientAssessmentWorkflows = true
  const replacement = { ...snapshot(), sessionGeneration: 1 }
  const denied = Object.assign(new Error('Access changed'), { status: 403, code: 'forbidden' })
  const saveAssessment = vi.fn().mockRejectedValue(denied)
  const load = vi.fn().mockResolvedValueOnce(trainer)
    .mockImplementationOnce(() => new Promise((resolve, reject) => { complete = resolve; fail = reject }))
    .mockResolvedValueOnce(replacement)
  function Probe() { current = usePortalData(); return null }
  render(<PortalDataProvider services={{ load, clientService: { saveAssessment } }}><Probe /></PortalDataProvider>)
  await waitFor(() => expect(current.clientCreation).toBeTruthy())
  const prior = current.clientCreation
  prior.update({ form: { draft: { name: 'Retired client' } } })
  await act(async () => { await expect(current.services.clientService.saveAssessment({})).rejects.toBe(denied) })
  expect(load).toHaveBeenLastCalledWith(expect.objectContaining({ recheckGrants: true, passive: true, fresh: true }))
  if (scenario === 'offline') {
    await act(async () => fail(Object.assign(new Error('Offline'), { code: 'NETWORK_ERROR' })))
    expect(current.snapshot.user).toEqual({ ...trainer.user, healthFormExchange: false })
    expect(current.snapshot.capabilities.clientAssessmentWorkflows).toBe(true)
    expect(current.clientCreation).toBe(prior)
    expect(load).toHaveBeenCalledTimes(2)
  } else {
    await act(async () => { await current.refresh() })
    await act(async () => complete(trainer))
    expect(current.snapshot.user).toEqual(replacement.user)
    expect(current.clientCreation).not.toBe(prior)
    expect(load).toHaveBeenCalledTimes(3)
    expect(prior.getSnapshot()).toEqual({})
  }
  expect(saveAssessment).toHaveBeenCalledTimes(1)
})

it.each(['previewClientMatches', 'create'])('rechecks both grants after %s without discarding permitted contacts', async method => {
  let current, release
  const initial = { ...snapshot(), user: { id: 'trainer', role: 'trainer' }, canAddClient: true, canManagePackages: true }
  const error = Object.assign(new Error('Permission changed'), { status: 403, code: 'forbidden' })
  const operation = vi.fn().mockRejectedValue(error)
  const services = { load: vi.fn().mockResolvedValueOnce(initial).mockImplementationOnce(() => new Promise(resolve => { release = resolve })),
    previewClientMatches: operation, clientService: { create: operation } }
  function Probe() { current = usePortalData(); return null }
  render(<PortalDataProvider services={services}><Probe /></PortalDataProvider>)
  await waitFor(() => expect(current.clientCreation).toBeTruthy())
  const prior = current.clientCreation
  const draft = { people: [{ name: 'Keep contact' }], includePackage: true }
  prior.update({ form: { draft } })
  const action = current.services[method] ?? current.services.clientService[method]
  await act(async () => { await expect(action({ draft })).rejects.toBe(error) })
  expect(current.snapshot.checkingClientGrants).toBe(true)
  expect(current.snapshot.canManagePackages).toBe(false)
  await act(async () => release({ ...initial, canManagePackages: false }))
  expect(current.snapshot.checkingClientGrants).toBeUndefined()
  expect(current.clientCreation).toBe(prior)
  expect(prior.getSnapshot().form.draft.people[0].name).toBe('Keep contact')
  expect(operation).toHaveBeenCalledOnce()
  services.load.mockResolvedValueOnce({ ...initial, canAddClient: false, capabilities: { clientCreation: false } })
  await act(async () => current.refresh())
  expect(current.clientCreation).toBeNull()
  expect(prior.getSnapshot()).toEqual({})
})

it('rolls the active form into the next Singapore day using server time without reloading it', async () => {
  vi.useFakeTimers()
  try {
    vi.setSystemTime(new Date('2026-10-13T14:32:00Z'))
    const services = { load: vi.fn(async () => ({ ...snapshot(), serverAt: '2026-10-13T15:59:58Z', directoryReceivedAt: Date.now() })) }
    let current
    function Probe() { current = usePortalData(); return null }
    await act(async () => { render(<PortalDataProvider services={services}><Probe /></PortalDataProvider>) })
    const creation = current.clientCreation
    expect(creation).toBeTruthy()
    await act(async () => vi.advanceTimersByTimeAsync(1999))
    expect(current.today).toBe('2026-10-13')
    await act(async () => vi.advanceTimersByTimeAsync(1))
    expect(current.today).toBe('2026-10-14')
    expect(current.clientCreation).toBe(creation)
    expect(services.load).toHaveBeenCalledOnce()
  } finally {
    cleanup()
    vi.useRealTimers()
  }
})
