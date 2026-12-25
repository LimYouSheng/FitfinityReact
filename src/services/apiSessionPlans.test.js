import { expect, it, vi } from 'vitest'
import { sessionPlanCommands } from './apiSessionPlans.js'
import { ApiError } from './apiClient.js'
import { createConfiguredPortalServices } from './defaultPortalServices.js'
import { jsonResponse, sessionInfo } from '../test/api.js'
import { directoryId as id } from '../test/directory.js'

const item = () => ({ id: 'draft-one', name: 'Squat', weight: '12 kg', reps: '8', rounds: '3', rest: '60s', customDetails: [{ id: 'detail-a', value: 'Slow descent' }] })
const review = () => ({ sessionId: id(1), version: 2, expected: 'a'.repeat(64), items: [] })
const input = () => ({ sessionId: id(1), reviewed: review(), items: [item()] })
const result = () => ({ sessionId: id(1), version: 3, items: [{ ...item(), id: id(2), version: 1, notes: '', videoAttached: false }], savedAt: '2026-10-23T07:00:00Z' })
const actor = async () => ({ user: { role: 'trainer' }, sessionGeneration: 0 })

it.each(['owner', 'admin', 'trainer'])('configured %s plan writes preserve ordered details and server-assigned identity', async role => {
  const fetch = vi.fn(async (url, options) => jsonResponse(url.endsWith('/me') ? { ...sessionInfo(), user: { ...sessionInfo().user, role, ...(role === 'trainer' ? { trainerId: id(9) } : {}) } } : options.method === 'GET' ? review() : result()))
  const services = createConfiguredPortalServices({ mode: 'api', fetchImpl: fetch }).forSession(0)
  expect((await services.reviewSessionPlan({ id: id(1), expectedVersion: 2 })).reviewed).toEqual(review())
  expect(await services.sessionService.saveExercisePlan(input())).toEqual(result())
  const [, options] = fetch.mock.calls.find(([, options]) => options.method === 'POST')
  expect(JSON.parse(options.body)).toEqual({ expected: review().expected, items: [item()] })
  expect(options.headers['Idempotency-Key']).toEqual(expect.any(String))
})

it('freezes original details after a lost response and reconciles without a second write', async () => {
  const http = { post: vi.fn(async () => { throw new ApiError('NETWORK_ERROR', 'Lost') }), get: vi.fn(async () => result()) }
  const service = sessionPlanCommands(http, actor)
  await expect(service.save(input(), 0)).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
  expect(await service.review({ id: id(1), expectedVersion: 3 }, 0)).toEqual({ reviewed: review(), draft: [item()], uncertain: true })
  await expect(service.save({ ...input(), items: [{ ...item(), name: 'Different' }] }, 0)).rejects.toMatchObject({ code: 'SAVE_UNCERTAIN' })
  expect(await service.save(input(), 0)).toEqual(result())
  expect(http.post).toHaveBeenCalledTimes(1)
  expect(service.pendingInput(0)).toBeNull()
})

it('rejects stale reviews, foreign response identities and lost details rather than claiming success', async () => {
  let saved = { ...result(), sessionId: id(8) }
  const service = sessionPlanCommands({ get: async () => review(), post: async () => saved }, actor)
  await expect(service.review({ id: id(1), expectedVersion: 1 }, 0)).rejects.toMatchObject({ code: 'VERSION_CONFLICT' })
  await expect(service.save(input(), 0)).rejects.toMatchObject({ code: 'API_RESPONSE' })
  expect(service.pendingInput(0)).toEqual(input())
  const next = sessionPlanCommands({ get: async () => review(), post: async () => saved }, actor)
  saved = result(); saved.items[0].customDetails = []
  await expect(next.save(input(), 0)).rejects.toMatchObject({ code: 'API_RESPONSE' })
})

it('retains existing item identities and rejects unexpected private fields', async () => {
  const data = input(); data.items[0].id = id(3)
  const service = sessionPlanCommands({ get: async () => ({ ...review(), healthNotes: 'private' }), post: async () => result() }, actor)
  await expect(service.review({ id: id(1), expectedVersion: 2 }, 0)).rejects.toMatchObject({ code: 'API_RESPONSE' })
  await expect(service.save(data, 0)).rejects.toMatchObject({ code: 'API_RESPONSE' })
})

const source = () => ({ ...review(), sessionId: id(8), items: result().items, date: '2026-10-01', startsAt: '10:00:00' })
const copyInput = () => ({ sessionId: id(1), reviewed: review(), copySource: source() })
const copied = () => ({ ...result(), items: [{ ...result().items[0], id: id(7) }], copiedFromSessionId: id(8) })

it('configured previous-plan preview and copy bind both reviews without sending source media or actors', async () => {
  const fetch = vi.fn(async (url, options) => jsonResponse(url.endsWith('/me') ? sessionInfo() : options.method === 'GET' ? { target: review(), source: source() } : copied()))
  const services = createConfiguredPortalServices({ mode: 'api', fetchImpl: fetch }).forSession(0)
  expect(await services.sessionService.previousPlanFor({ sessionId: id(1) })).toEqual({ target: review(), source: source(), uncertain: false })
  expect(await services.sessionService.copyPreviousPlan(copyInput())).toEqual(copied())
  const [url, options] = fetch.mock.calls.find(([, options]) => options.method === 'POST')
  expect(url).toMatch(/\/copy-plan$/)
  expect(JSON.parse(options.body)).toEqual({ expected: review().expected, sourceId: id(8), sourceExpected: source().expected })
})

it('an uncertain copy blocks ordinary edits and reconciles the exact original source without another POST', async () => {
  const http = { post: vi.fn(async () => { throw new ApiError('NETWORK_ERROR', 'Lost copy') }), get: vi.fn(async () => copied()) }
  const service = sessionPlanCommands(http, actor)
  await expect(service.copy(copyInput(), 0)).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
  await expect(service.review({ id: id(1), expectedVersion: 2 }, 0)).rejects.toMatchObject({ code: 'SAVE_UNCERTAIN' })
  await expect(service.save(input(), 0)).rejects.toMatchObject({ code: 'SAVE_UNCERTAIN' })
  const original = await service.previous({ sessionId: id(1) }, 0)
  expect(original).toEqual({ target: review(), source: source(), uncertain: true })
  expect(await service.copy(copyInput(), 0)).toEqual(copied())
  expect(http.post).toHaveBeenCalledTimes(1)
  expect(service.pendingInput(0)).toBeNull()
})

it('an uncertain ordinary save blocks previous-plan preview and copying', async () => {
  const service = sessionPlanCommands({ post: async () => { throw new ApiError('NETWORK_ERROR', 'Lost') } }, actor)
  await expect(service.save(input(), 0)).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
  await expect(service.previous({ sessionId: id(1) }, 0)).rejects.toMatchObject({ code: 'SAVE_UNCERTAIN' })
  await expect(service.copy(copyInput(), 0)).rejects.toMatchObject({ code: 'SAVE_UNCERTAIN' })
})

it.each(['save', 'copy'])('keeps a lost plan %s scoped to its booking across a receipt outage', async kind => {
  const target = { ...review(), sessionId: id(4) }
  const post = vi.fn().mockRejectedValueOnce(new ApiError('NETWORK_ERROR', 'Lost'))
    .mockResolvedValueOnce({ ...(kind === 'save' ? copied() : result()), sessionId: id(4) })
  const get = vi.fn().mockRejectedValueOnce(new ApiError('unavailable', 'Offline', 503))
    .mockResolvedValueOnce(kind === 'save' ? { target, source: source() } : target)
    .mockResolvedValueOnce(kind === 'save' ? result() : copied())
    .mockResolvedValueOnce({ ...target, version: 3 })
  const service = sessionPlanCommands({ post, get }, actor)
  await expect(service[kind](kind === 'save' ? input() : copyInput(), 0)).rejects.toMatchObject({ commandPending: true })
  const receipt = '/api/session-plans/' + post.mock.calls[0][2].idempotencyKey
  if (kind === 'save') {
    const preview = await service.previous({ sessionId: id(4) }, 0)
    expect(preview).toEqual({ target, source: source(), uncertain: false })
    await service.copy({ sessionId: id(4), reviewed: preview.target, copySource: preview.source }, 0)
  } else {
    const preview = await service.review({ id: id(4), expectedVersion: 2 }, 0)
    expect(preview).toEqual({ reviewed: target, draft: [], uncertain: false })
    await service.save({ sessionId: id(4), reviewed: preview.reviewed, items: [item()] }, 0)
  }
  expect(service.pendingInput(0, id(4))).toBeNull()
  const reopened = service.pendingInput(0, id(1))
  expect(reopened.reviewed).toEqual(review())
  expect((await service.review({ id: id(4), expectedVersion: 3 }, 0)).uncertain).toBe(false)
  expect(service.pendingInput(0)).toBeNull()
  expect(await service[kind]({ ...reopened, retryOnly: true }, 0)).toEqual(kind === 'save' ? result() : copied())
  expect(get.mock.calls.map(([path]) => path)).toEqual([receipt, `/api/sessions/${id(4)}/${kind === 'save' ? 'previous-plan' : 'plan-review'}`, receipt, `/api/sessions/${id(4)}/plan-review`])
  expect(post.mock.calls.map(([path]) => path)).toEqual([`/api/sessions/${id(1)}/${kind === 'save' ? 'plan' : 'copy-plan'}`, `/api/sessions/${id(4)}/${kind === 'save' ? 'copy-plan' : 'plan'}`])
})

it('rejects source identity drift, reused source item IDs and fabricated copied media', async () => {
  for (const bad of [{ ...copied(), copiedFromSessionId: id(9) }, { ...copied(), items: source().items }, { ...copied(), items: [{ ...copied().items[0], videoAttached: true }] }]) {
    const service = sessionPlanCommands({ post: async () => bad }, actor)
    await expect(service.copy(copyInput(), 0)).rejects.toMatchObject({ code: 'API_RESPONSE' })
  }
})

it('uses negotiated batched choices for off-page active, archived and custom names without changing write intent', async () => {
  const names = ['Managed active', 'Managed archived', 'My custom movement']
  const items = names.map((name, index) => ({ ...result().items[0], id: id(10 + index), name }))
  const viewed = { ...review(), items, exerciseChoices: { 'Managed active': 'active', 'Managed archived': 'inactive', 'My custom movement': 'custom' } }
  const http = { get: vi.fn(async () => viewed) }
  const commands = sessionPlanCommands(http, actor)
  const value = await commands.review({ id: id(1), expectedVersion: 2, includeCatalogue: true }, 0)
  expect(value.draft.map(item => item.exerciseChoice)).toEqual(['Managed active', '__custom__', '__custom__'])
  expect(value.draft.map(item => item.name)).toEqual(names)
  expect(value.reviewed).toBe(viewed)
  expect(http.get).toHaveBeenCalledExactlyOnceWith(`/api/sessions/${id(1)}/plan-review?include_catalogue=true`, { expectedGeneration: 0 })
  delete viewed.exerciseChoices['Managed active']
  await expect(commands.review({ id: id(1), expectedVersion: 2, includeCatalogue: true }, 0)).rejects.toMatchObject({ code: 'API_RESPONSE' })
})

it('preserves outer tabs and newlines on an unchanged stored detail during unrelated edits', async () => {
  const detail = { id: 'original', value: '\tBreathe\tthen\nbrace\n' }
  const original = { ...result().items[0], customDetails: [detail] }
  const edited = { ...original, reps: '12' }
  const saved = { ...result(), items: [edited] }
  const http = { post: vi.fn().mockResolvedValue(saved) }
  const service = sessionPlanCommands(http, actor)
  const command = { ...input(), reviewed: { ...review(), items: [original] }, items: [edited] }
  await expect(service.save(command, 0)).resolves.toEqual(saved)
  expect(http.post.mock.calls[0][1].items[0].customDetails).toEqual([detail])
})
