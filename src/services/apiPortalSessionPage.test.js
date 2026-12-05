import { expect, it, vi } from 'vitest'
import { createApiClient } from './apiClient.js'
import { createPortalReadState } from './portalReadState.js'
import { portalSessionPage } from './apiPortalSessionPage.js'
import { jsonResponse, sessionInfo } from '../test/api.js'
import { calendarData } from '../test/sessionReads.js'

it('uses the server-relative day for fresh reuse and revalidates at its midnight', async () => {
  let day = '2026-10-13'
  const identity = sessionInfo()
  const fetch = vi.fn(async () => jsonResponse({ identity, page: 1, pageCount: 1, total: 1, query: '', period: 'upcoming', status: '', start: null, end: null, businessDate: day, value: calendarData() }))
  const http = createApiClient({ baseUrl: 'https://api.example', fetchImpl: fetch })
  http.acceptSession(identity)
  const read = portalSessionPage(http, createPortalReadState(http.generation), () => 0, () => day)
  await read({}, 0)
  await read({}, 0)
  expect(fetch).toHaveBeenCalledTimes(1)
  day = '2026-10-14'
  expect((await read({}, 0)).businessDate).toBe(day)
  expect(fetch).toHaveBeenCalledTimes(2)
})
