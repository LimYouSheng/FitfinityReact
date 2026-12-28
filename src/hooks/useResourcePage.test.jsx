import { submitReviewed } from '../app/rejectedReview.js'
import { useLayoutEffect } from 'react'
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { PortalData } from './usePortalData.js'
import useResourcePage from './useResourcePage.js'
import { createPortalReadState } from '../services/portalReadState.js'

const queryFor = input => ({ page: input.page, query: input.query })
const keyFor = query => `sessions/${JSON.stringify(query)}`
function Page({ read, revision = 0, query = '', hold = false, onCommit }) {
  const page = useResourcePage({ query }, 'same query', read, revision, queryFor, keyFor, 120000, false, null, 'pagination', hold)
  useLayoutEffect(() => { onCommit?.({ pending: page.pending, names: page.items.map(item => item.name) }) })
  return <section><h1>Sessions</h1><span>{page.items.map(item => item.name).join(', ')}</span><button onClick={page.retry}>Retry</button></section>
}

afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks() })

it.each(['owner', 'trainer'])('restores stale route values only for a trusted %s scope', async role => {
  const reads = createPortalReadState(() => 0, { now: () => Date.now() - 120001 })
  const key = keyFor({ page: 1, query: '' })
  await reads.read(key, 0, 0, async () => ({ items: [{ id: 'one', name: 'Retained value' }] }))
  let reject
  const read = vi.fn(() => new Promise((_resolve, fail) => { reject = fail }))
  const observeRead = ({ key, onChange }) => {
    const dispose = reads.subscribe(key, 0, onChange)
    onChange({ retained: reads.retained(key, 0) })
    return dispose
  }
  const commits = []
  render(<PortalData value={{ snapshot: { user: { id: 'actor', role }, sessionGeneration: 0 }, services: { observeRead } }}><Page read={read} onCommit={value => commits.push(value)} /></PortalData>)
  await act(async () => {})
  expect(Boolean(screen.queryByText('Retained value'))).toBe(role === 'owner')
  await act(async () => reject(new Error('Temporary outage')))
  expect(Boolean(screen.queryByText('Retained value'))).toBe(role === 'owner')
  expect(commits.at(-1).pending).toBe(role === 'trainer')
  expect(read).toHaveBeenCalledTimes(1)
})

it('cancels a queued search on lock or outage and resumes only after verified readiness', async () => {
  vi.useFakeTimers()
  const read = vi.fn().mockResolvedValue({ items: [] })
  const page = (state, noConnection = false) => <PortalData value={{ snapshot: { dailyMfa: { state } }, noConnection, services: {} }}><Page read={read} query="client" /></PortalData>
  const view = render(page('ready'))
  view.rerender(page('locked', true))
  await act(async () => vi.advanceTimersByTimeAsync(1000))
  expect(read).not.toHaveBeenCalled()
  view.rerender(page('ready', true))
  await act(async () => vi.advanceTimersByTimeAsync(1000))
  expect(read).not.toHaveBeenCalled()
  view.rerender(page('ready'))
  await act(async () => vi.advanceTimersByTimeAsync(250))
  expect(read).toHaveBeenCalledTimes(1)
})

it('keeps a hidden queued search unsent and dispatches once on visibility return', async () => {
  vi.useFakeTimers()
  let hidden = true
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden)
  const read = vi.fn().mockResolvedValue({ items: [] })
  render(<Page read={read} query="client" />)
  await act(async () => vi.advanceTimersByTimeAsync(250))
  expect(read).not.toHaveBeenCalled()
  hidden = false
  await act(async () => document.dispatchEvent(new Event('visibilitychange')))
  await act(async () => document.dispatchEvent(new Event('visibilitychange')))
  expect(read).toHaveBeenCalledTimes(1)
})

it.each(['role', 'sessionGeneration', 'id'])('immediately withholds private rows after %s changes, including a failed replacement', async field => {
  let reject
  const read = vi.fn().mockResolvedValueOnce({ items: [{ id: 'private', name: 'Old account data' }] }).mockImplementationOnce(() => new Promise((_resolve, fail) => { reject = fail }))
  const snapshot = { user: { id: 'same-user', role: 'owner' }, sessionGeneration: 1 }
  const page = value => <PortalData value={{ snapshot: value, services: {} }}><Page read={read} /></PortalData>
  const view = render(page(snapshot))
  await act(async () => {})
  expect(screen.getByText('Old account data')).toBeVisible()
  const next = field === 'sessionGeneration' ? { ...snapshot, sessionGeneration: 2 } : { ...snapshot, user: { ...snapshot.user, [field]: field === 'role' ? 'admin' : 'new-user' } }
  view.rerender(page(next))
  expect(screen.queryByText('Old account data')).not.toBeInTheDocument()
  await act(async () => reject(Object.assign(new Error('Offline'), { code: 'NETWORK_ERROR' })))
  expect(screen.queryByText('Old account data')).not.toBeInTheDocument()
  expect(read).toHaveBeenCalledTimes(2)
})

it('withholds old Trainer membership while a new scope check is pending or fails', async () => {
  let reject
  const read = vi.fn().mockResolvedValueOnce({ items: [{ id: 'private', name: 'Former assigned client' }] }).mockImplementationOnce(() => new Promise((_resolve, fail) => { reject = fail })).mockResolvedValue({ items: [] })
  const portal = { snapshot: { user: { role: 'trainer' } }, services: {} }
  const page = revision => <PortalData value={portal}><Page read={read} revision={revision} /></PortalData>
  const view = render(page(1))
  await act(async () => {})
  expect(screen.getByText('Former assigned client')).toBeVisible()
  view.rerender(page(1))
  expect(read).toHaveBeenCalledTimes(1)
  view.rerender(page(2))
  expect(screen.queryByText('Former assigned client')).not.toBeInTheDocument()
  await act(async () => reject(Object.assign(new Error('Offline'), { code: 'NETWORK_ERROR' })))
  expect(screen.queryByText('Former assigned client')).not.toBeInTheDocument()
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Retry' })))
  expect(read).toHaveBeenCalledTimes(3)
  expect(screen.queryByText('Former assigned client')).not.toBeInTheDocument()
})

it('quietly polls visible ready pages, retains values, and parks after connection failure', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
  let hidden = false, release
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden)
  const first = { items: [{ id: 'one', name: 'Existing booking' }], currentPage: 1, pageCount: 1 }
  const read = vi.fn().mockResolvedValueOnce(first).mockImplementationOnce(() => new Promise(resolve => { release = resolve })).mockRejectedValueOnce(Object.assign(new Error('Offline'), { code: 'NETWORK_ERROR' })).mockResolvedValue(first)
  const portal = { snapshot: { dailyMfa: { state: 'ready' } }, noConnection: false, services: {} }
  const page = value => <PortalData value={value}><Page read={read} /></PortalData>
  const view = render(page(portal))
  await act(async () => {})
  const title = screen.getByRole('heading', { name: 'Sessions' })
  expect(read).toHaveBeenCalledTimes(1)
  await act(async () => vi.advanceTimersByTimeAsync(120000))
  expect(read).toHaveBeenCalledTimes(2)
  expect(screen.getByText('Existing booking')).toBeVisible()
  await act(async () => vi.advanceTimersByTimeAsync(240000))
  expect(read).toHaveBeenCalledTimes(2)
  await act(async () => release(first))
  hidden = true
  await act(async () => vi.advanceTimersByTimeAsync(240000))
  expect(read).toHaveBeenCalledTimes(2)
  hidden = false
  view.rerender(page({ ...portal, snapshot: { dailyMfa: { state: 'locked' } } }))
  await act(async () => vi.advanceTimersByTimeAsync(240000))
  expect(read).toHaveBeenCalledTimes(2)
  view.rerender(page(portal))
  await act(async () => vi.advanceTimersByTimeAsync(30000))
  expect(read).toHaveBeenCalledTimes(3)
  await act(async () => vi.advanceTimersByTimeAsync(600000))
  expect(read).toHaveBeenCalledTimes(3)
  expect(screen.getByText('Existing booking')).toBeVisible()
  expect(screen.getByRole('heading', { name: 'Sessions' })).toBe(title)
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Retry' })))
  expect(read).toHaveBeenCalledTimes(4)
})

it('quietly retries a superseded initial miss once without publishing the obsolete row', async () => {
  vi.useFakeTimers()
  const { createPortalReadState } = await import('../services/portalReadState.js')
  let revision = 0, finish
  const reads = createPortalReadState(() => 1, { revision: () => revision })
  const fetch = vi.fn().mockImplementationOnce(() => new Promise(resolve => { finish = resolve })).mockResolvedValue({ items: [{ name: 'Current row' }] })
  const read = query => reads.read(keyFor(query), 1, revision, fetch)
  render(<Page read={read} />)
  await act(async () => {})
  revision++
  reads.invalidate(1)
  await act(async () => finish({ items: [{ name: 'Obsolete row' }] }))
  expect(screen.queryByText('Obsolete row')).not.toBeInTheDocument()
  await act(async () => vi.advanceTimersByTimeAsync(1))
  expect(screen.getByText('Current row')).toBeVisible()
  expect(fetch).toHaveBeenCalledTimes(2)
})

it('retires displayed data on a definitive scoped denial while transient reads retain it', async () => {
  const { createPortalReadState } = await import('../services/portalReadState.js')
  const reads = createPortalReadState(() => 1)
  let failure
  const read = query => reads.read(keyFor(query), 1, 0, async () => { if (failure) throw failure; return { items: [{ name: 'Private row' }] } })
  const view = render(<Page read={read} revision={1} />)
  await act(async () => {})
  expect(screen.getByText('Private row')).toBeVisible()
  failure = Object.assign(new Error('Offline'), { code: 'NETWORK_ERROR' })
  view.rerender(<Page read={read} revision={2} />)
  await act(async () => {})
  expect(screen.getByText('Private row')).toBeVisible()
  failure = Object.assign(new Error('Access revoked'), { code: 'forbidden', status: 403 })
  view.rerender(<Page read={read} revision={3} />)
  await act(async () => {})
  expect(screen.queryByText('Private row')).not.toBeInTheDocument()
})

it('defers mutation refresh during a reviewed edit but immediately retires denied sibling projections', async () => {
  const { createPortalReadState } = await import('../services/portalReadState.js')
  const reads = createPortalReadState(() => 1)
  let name = 'Sibling private row'
  const read = vi.fn(query => reads.read(keyFor(query), 1, 0, async () => ({ items: [{ name }] })))
  const services = { observeRead: ({ key, onChange }) => reads.subscribe(key, 1, onChange) }
  const page = hold => <PortalData value={{ services }}><Page read={read} hold={hold} /></PortalData>
  const view = render(page(true))
  await act(async () => {})
  expect(screen.getByText('Sibling private row')).toBeVisible()
  name = 'Committed row'
  await act(async () => reads.invalidate(1))
  expect(read).toHaveBeenCalledTimes(1)
  expect(screen.getByText('Sibling private row')).toBeVisible()
  view.rerender(page(false))
  await act(async () => {})
  expect(read).toHaveBeenCalledTimes(2)
  expect(screen.getByText('Committed row')).toBeVisible()
  view.rerender(page(true))
  await act(async () => { await reads.read('sessions/another-query', 1, 0, async () => { throw Object.assign(new Error('Denied'), { code: 'forbidden', status: 403 }) }).catch(() => {}) })
  expect(screen.queryByText('Committed row')).not.toBeInTheDocument()
})


it.each(['owner', 'admin', 'trainer'])('restores a fresh %s page immediately while its shared read resolves', async role => {
  const reads = createPortalReadState(() => 0)
  const key = keyFor({ page: 1, query: '' })
  await reads.read(key, 0, 0, async () => ({ items: [{ id: 'one', name: 'Fresh retained value' }] }))
  let resolve
  const read = vi.fn(() => new Promise(done => { resolve = done }))
  const observeRead = ({ key, onChange }) => {
    onChange({ retained: reads.retained(key, 0) })
    return reads.subscribe(key, 0, onChange)
  }
  render(<PortalData value={{ snapshot: { user: { id: 'actor', role }, sessionGeneration: 0 }, services: { observeRead } }}><Page read={read} /></PortalData>)
  expect(screen.getByText('Fresh retained value')).toBeVisible()
  await act(async () => resolve({ items: [{ id: 'one', name: 'Fresh retained value' }] }))
  expect(read).toHaveBeenCalledTimes(1)
})


it.each(['owner', 'admin', 'trainer'])('renders a prepared %s page on its first commit and every revisit', async role => {
  const retained = { value: { items: [{ name: 'Prepared booking' }] }, validatedAt: Date.now() }
  const peekRead = vi.fn(() => retained)
  const read = vi.fn().mockResolvedValue(retained.value)
  const commits = []
  const portal = { snapshot: { user: { id: 'actor', role }, sessionGeneration: 1 }, services: { peekRead } }
  for (let visit = 0; visit < 2; visit++) {
    const view = render(<PortalData value={portal}><Page read={read} onCommit={value => commits.push(value)} /></PortalData>)
    await act(async () => {})
    view.unmount()
  }
  expect(commits.length).toBeGreaterThanOrEqual(2)
  expect(commits.every(value => !value.pending && value.names.join() === 'Prepared booking')).toBe(true)
})

it('reports a refreshed profile after rejection without passing new-scope data to the old editor', async () => {
  const profile = version => ({ scope: { authority: 'scope' + version }, items: [{ id: 'same', version }] })
  const read = vi.fn().mockResolvedValueOnce(profile(1)).mockResolvedValueOnce(profile(2)).mockResolvedValue(profile(3))
  const { result } = renderHook(() => useResourcePage({}, 'same', read, 1, queryFor, keyFor))
  await waitFor(() => expect(result.current.items).toEqual(profile(1).items))
  const describe = vi.fn()
  const save = vi.fn().mockRejectedValue({ status: 409, code: 'state_conflict' })
  await act(async () => {
    await expect(submitReviewed(save, () => result.current.revalidateProfile({ afterRejection: true }), 'client', describe))
      .rejects.toMatchObject({ message: 'The client changed and your edits weren’t saved — review the latest details before trying again.' })
  })
  expect(save).toHaveBeenCalledOnce()
  expect(read).toHaveBeenCalledTimes(2)
  expect(describe).not.toHaveBeenCalled()
  expect(result.current.items).toEqual(profile(2).items)
  await act(async () => { expect(await result.current.revalidateProfile()).toBeNull() })
  expect(result.current.items).toEqual(profile(3).items)
})

it.each([503, 403])('keeps a mounted Trainer list steady during a quiet check and handles HTTP %s', async status => {
  const key = keyFor({ page: 1, query: '' })
  const reads = createPortalReadState(() => 0)
  const services = {
    peekRead: ({ key }) => reads.retained(key, 0),
    retainReads: async ({ owner, keys }) => reads.retain(owner, keys, 0, { mounted: true }),
  }
  const gate = Promise.withResolvers()
  const fetchPage = vi.fn().mockResolvedValueOnce({ items: [{ id: 'one', name: 'Current booking' }] })
    .mockReturnValueOnce(gate.promise).mockResolvedValue({ items: [] })
  const read = query => reads.read(keyFor(query), 0, 0, fetchPage)
  const commits = []
  const page = revision => <PortalData value={{ snapshot: { user: { id: 'self', role: 'trainer' } }, services }}>
    <Page read={read} revision={revision} onCommit={state => commits.push(state)} />
  </PortalData>
  const view = render(page(1))
  await screen.findByText('Current booking')
  commits.length = 0
  reads.invalidate(0, () => false, { includeMounted: true })
  expect(reads.states(0)[key].stale).toBe(true)
  await act(async () => view.rerender(page(2)))
  expect(fetchPage).toHaveBeenCalledTimes(2)
  expect(screen.getByText('Current booking')).toBeVisible()
  expect(commits.some(state => state.pending)).toBe(false)
  await act(async () => gate.reject({ status, code: status === 403 ? 'forbidden' : 'service_unavailable' }))
  if (status === 403) {
    expect(reads.retained(key, 0)).toBeNull()
    expect(screen.queryByText('Current booking')).toBeNull()
  } else {
    expect(commits.some(state => state.pending)).toBe(false)
    expect(screen.getByText('Current booking')).toBeVisible()
  }
  await act(async () => view.rerender(page(3)))
  expect(fetchPage).toHaveBeenCalledTimes(3)
  expect(screen.queryByText('Current booking')).toBeNull()
})

it('rechecks an expired visible list even with a recently checked account, without clearing existing rows', async () => {
  const retained = { value: { items: [{ id: 'one', name: 'Current booking' }] }, validatedAt: Date.now() }
  const services = { peekRead: () => retained }
  const changed = Promise.withResolvers()
  const read = vi.fn().mockResolvedValueOnce(retained.value).mockReturnValueOnce(changed.promise)
  const commits = []
  const page = viewCheckId => <PortalData value={{ snapshot: { user: { id: 'self', role: 'trainer' } }, services, viewCheckId }}>
    <Page read={read} revision="same context" onCommit={state => commits.push(state)} />
  </PortalData>
  const view = render(page(1))
  await act(async () => {})
  await act(async () => view.rerender(page(2)))
  expect(read).toHaveBeenCalledOnce()
  retained.validatedAt -= 121000
  await act(async () => view.rerender(page(3)))
  expect(read).toHaveBeenCalledTimes(2)
  expect(screen.getByText('Current booking')).toBeVisible()
  await act(async () => changed.resolve({ items: [] }))
  expect(screen.queryByText('Current booking')).toBeNull()
  expect(commits.some(state => state.pending)).toBe(false)
})
