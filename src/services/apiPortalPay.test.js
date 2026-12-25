import { expect, it, vi } from 'vitest'
import { createApiClient } from './apiClient.js'
import { createPortalReadState } from './portalReadState.js'
import { portalPay, portalPayDetail } from './apiPortalPay.js'
import { jsonResponse, sessionInfo } from '../test/api.js'
import { directoryId } from '../test/directory.js'
import { createApiPortalAdapter } from './apiPortalAdapter.js'
import { createPortalServices } from './portalService.js'

const row = { trainerId: directoryId(80), trainerName: 'Trainer', sessions: 2, totalSessions: 2, minutes: 120, amountCents: 11000, reviewCount: 0, status: 'Pending approval', changed: false }
const page = patch => ({ identity: sessionInfo(), businessDate: '2026-12-04', cycle: { key: '2026-11', start: '2026-10-16', end: '2026-11-15', payout: '2026-11-16' }, isCurrent: false, totalTrainers: 1, page: 1, pageCount: 1, trainers: [row], totals: { sessions: 2, minutes: 120, amountCents: 11000, anyReview: false }, ...patch })
function setup(value) {
  const fetch = vi.fn(async () => jsonResponse(value))
  const http = createApiClient({ baseUrl: 'https://api.example', fetchImpl: fetch })
  http.acceptSession(value.identity)
  return { fetch, read: portalPay(http, createPortalReadState(http.generation), () => 0) }
}
it('retains a verified cycle page without another request on revisit', async () => {
  const { fetch, read } = setup(page())
  const first = await read({ cycle: '2026-11' }, 0)
  expect(first.items).toEqual([row])
  expect(await read({ cycle: '2026-11', page: 1 }, 0)).toEqual(first)
  expect(fetch).toHaveBeenCalledTimes(1)
})
it('keeps global totals when the second page contains only part of the cycle', async () => {
  const { read } = setup(page({ totalTrainers: 11, page: 2, pageCount: 2, totals: { sessions: 9, minutes: 540, amountCents: 49500, anyReview: true } }))
  const result = await read({ cycle: '2026-11', page: 2 }, 0)
  expect(result.totals.amountCents).toBe(49500)
  expect(result.items[0].amountCents).toBe(11000)
})
it.each([{ totalTrainers: 2 }, { totals: { sessions: 1, minutes: 120, amountCents: 11000, anyReview: false } }, { totals: { sessions: 99, minutes: 120, amountCents: 999999, anyReview: true } }, { trainers: [{ ...row, changed: true }] }])('rejects inconsistent financial summaries %j', patch => {
  const { read } = setup(page(patch))
  return expect(read({ cycle: '2026-11' }, 0)).rejects.toMatchObject({ code: 'API_RESPONSE' })
})
it('rejects a foreign trainer even in a structurally valid page', () => {
  const identity = sessionInfo()
  identity.user = { ...identity.user, role: 'trainer', trainerId: directoryId(90) }
  const { read } = setup(page({ identity }))
  return expect(read({ cycle: '2026-11' }, 0)).rejects.toMatchObject({ code: 'API_RESPONSE' })
})
it('caches historical cycle summaries separately from trainer overview pages', async () => {
  const overview = page()
  const cycle = { key: overview.cycle.key, cycle: overview.cycle, isCurrent: false, totals: overview.totals }
  const current = { ...cycle, key: '2026-12', isCurrent: true, cycle: { key: '2026-12', start: '2026-11-16', end: '2026-12-15', payout: '2026-12-16' } }
  const { read, fetch } = setup({ identity: sessionInfo(), businessDate: '2026-12-04', page: 1, pageCount: 1, total: 2, years: ['2026'], items: [current, cycle] })
  expect((await read({ history: true }, 0)).items).toEqual([current, cycle])
  await read({ history: true }, 0)
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(fetch.mock.calls[0][0]).toContain('/api/portal/remuneration-cycles?page=1')
})
it('invalidates a page accepted during uncertain approval when the original receipt resolves', async () => {
  let status = 'Pending approval', reads = 0, writes = 0, receipts = 0
  const input = { cycle: '2026-11', trainerId: row.trainerId, revision: 'a'.repeat(64) }
  const fetch = vi.fn(async (url, options) => {
    if (url.endsWith('/me')) return jsonResponse(sessionInfo())
    if (options?.method === 'POST') { writes++; throw new Error('Response interrupted') }
    if (url.includes('/remuneration-approvals/')) { receipts++; return jsonResponse({ id: directoryId(81), ...input, approvedAt: '2026-12-01T00:00:00Z' }) }
    if (url.includes('/api/portal/remuneration?')) { reads++; return jsonResponse(page({ trainers: [{ ...row, status }] })) }
    throw new Error(`Unexpected path: ${url}`)
  })
  const services = createPortalServices(createApiPortalAdapter({ fetchImpl: fetch }))
  await expect(services.remunerationService.approve(input)).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
  expect((await services.readPayPage({ cycle: input.cycle })).items[0].status).toBe('Pending approval')
  status = 'Approved'
  await services.remunerationService.approve(input)
  expect((await services.readPayPage({ cycle: input.cycle })).items[0].status).toBe('Approved')
  expect({ reads, writes, receipts }).toEqual({ reads: 2, writes: 1, receipts: 1 })
})
it('revalidates on server business-day change even within the freshness window', async () => {
  let today = '2026-12-04'
  const fetch = vi.fn(async () => jsonResponse(page({ businessDate: today })))
  const http = createApiClient({ baseUrl: 'https://api.example', fetchImpl: fetch })
  http.acceptSession(sessionInfo())
  const read = portalPay(http, createPortalReadState(http.generation), () => 0, () => today)
  await read({ cycle: '2026-11' }, 0)
  await read({ cycle: '2026-11' }, 0)
  expect(fetch).toHaveBeenCalledTimes(1)
  today = '2026-12-05'
  expect((await read({ cycle: '2026-11' }, 0)).businessDate).toBe(today)
  expect(fetch).toHaveBeenCalledTimes(2)
})
it('retains a verified line report on revisit but retires it with the login generation', async () => {
  let generation = 0
  const detail = vi.fn().mockResolvedValue({ trainerId: row.trainerId, revision: 'a'.repeat(64), rows: [] })
  const read = portalPayDetail(createPortalReadState(() => generation), () => 0, detail, () => '2026-12-05')
  const input = { cycle: '2026-11', trainerId: row.trainerId }
  await Promise.all([read(input, 0), read(input, 0)])
  await read(input, 0)
  expect(detail).toHaveBeenCalledTimes(1)
  const fresh = { trainerId: row.trainerId, revision: 'b'.repeat(64), rows: [] }
  detail.mockResolvedValueOnce(fresh)
  await read({ ...input, fresh: true }, 0)
  expect((await read(input, 0)).items[0]).toEqual(fresh)
  generation = 1
  await expect(read(input, 0)).rejects.toMatchObject({ code: 'SESSION_CHANGED' })
  expect(detail).toHaveBeenCalledTimes(2)
})
it('does not stamp a pre-midnight line report as current after Singapore midnight', async () => {
  let today = '2026-12-15'
  const read = portalPayDetail(createPortalReadState(() => 0), () => 0, async () => {
    today = '2026-12-16'
    return { closed: false, status: 'In progress' }
  }, () => today)
  await expect(read({ cycle: '2026-12', trainerId: row.trainerId }, 0)).rejects.toMatchObject({ code: 'READ_SUPERSEDED' })
})

it.each([
  { key: '2026-11', isCurrent: false, start: '2026-10-16', end: '2026-11-15', payout: '2026-11-16' },
  { key: '2026-12', isCurrent: false, start: '2026-11-16', end: '2026-12-15', payout: '2026-12-16' },
  { key: '2027-01', isCurrent: true, start: '2026-12-16', end: '2027-01-15', payout: '2027-01-16' },
])('rejects history without the actual current SG cycle first: %j', ({ isCurrent, ...cycle }) => {
  const { read } = setup({ identity: sessionInfo(), businessDate: '2026-12-04', page: 1, pageCount: 1, total: 1, years: ['2026'], items: [{ key: cycle.key, cycle, isCurrent, totals: page().totals }] })
  return expect(read({ history: true }, 0)).rejects.toMatchObject({ code: 'API_RESPONSE' })
})

it('keeps closed cycle cache entries separate and rejects history outside the selected end month', async () => {
  const past = page()
  const row = { key: past.cycle.key, cycle: past.cycle, isCurrent: false, totals: past.totals }
  const { fetch, read } = setup({ identity: sessionInfo(), businessDate: '2026-12-04', years: ['2026'], page: 1, pageCount: 1, total: 1, items: [row] })
  const filters = { history: true, year: '2026', month: '11', status: 'closed' }
  expect((await read(filters, 0)).items).toEqual([row])
  await read(filters, 0)
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(fetch.mock.calls[0][0]).toContain('/api/portal/remuneration-cycles?month=11&page=1&status=closed&year=2026')
  await expect(read({ ...filters, month: '10' }, 0)).rejects.toMatchObject({ code: 'API_RESPONSE' })
  await expect(read({ ...filters, year: '2025' }, 0)).rejects.toMatchObject({ code: 'API_RESPONSE' })
  await expect(read({ ...filters, status: 'current' }, 0)).rejects.toMatchObject({ code: 'API_RESPONSE' })
  expect(fetch).toHaveBeenCalledTimes(4)
})
