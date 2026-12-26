import { ActionConfirmationProvider } from '../../components/ActionConfirmationProvider.jsx'
import { afterEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { render } from '../../test/renderWithNotifications.jsx'
import { createApiClient } from '../../services/apiClient.js'
import { createPortalReadState } from '../../services/portalReadState.js'
import { portalInbox } from '../../services/apiPortalInbox.js'
import { directoryId } from '../../test/directory.js'
import { personalNotice } from '../../test/messageApi.js'
import { jsonResponse, sessionInfo, staff } from '../../test/api.js'
import MessagesPage from './MessagesPage.jsx'
import { PortalData } from '../../hooks/usePortalData.js'

afterEach(() => { cleanup(); history.replaceState({}, '', '/'); vi.restoreAllMocks() })

it('uses the same paged messages for results and the empty state when the recipient title differs', async () => {
  const user = { ...staff, role: 'trainer', trainerId: directoryId(15) }
  const item = personalNotice({
    kind: 'package_added', title: 'Package assigned to you · Jamie', actorId: directoryId(20),
    actorName: 'Alex', trainerId: user.trainerId, body: '12 sessions · 90 days',
  })
  const readPage = vi.fn(async ({ query }) => {
    const items = query === 'Other' ? [] : [item]
    return { items, currentPage: 1, pageCount: 1, total: items.length }
  })
  render(<PortalData value={{ snapshot: { user, sessionGeneration: 1 }, services: {} }}>
    <ActionConfirmationProvider><MessagesPage user={user} readPage={readPage} messages={[]} timeZone="Asia/Singapore" /></ActionConfirmationProvider>
  </PortalData>)
  fireEvent.click(screen.getByRole('button', { name: 'Message filters' }))
  const search = screen.getByLabelText('Search messages')
  fireEvent.change(search, { target: { value: 'Package added' } })
  await waitFor(() => expect(readPage).toHaveBeenCalledWith(expect.objectContaining({ query: 'Package added' })))
  expect(await screen.findByText('Package assigned to you')).toBeVisible()
  expect(screen.queryByText('No messages match these filters.')).toBeNull()
  fireEvent.change(search, { target: { value: 'Other' } })
  expect(await screen.findByText('No messages match these filters.')).toBeVisible()
  expect(screen.queryByText('Package assigned to you')).toBeNull()
})

it.each(['Undo', 'Renewal'])('pauses the same Trainer %s decision while rechecking the open message', async action => {
  const user = { ...staff, role: 'trainer', trainerId: directoryId(8) }
  const item = personalNotice({ read: true, clientId: directoryId(20), purchaseId: directoryId(21), trainerId: user.trainerId,
    ...(action === 'Undo'
      ? { undo: { id: 'mutation', status: 'available', count: 2, expiresAt: new Date(Date.now() + 86400000).toISOString() } }
      : { kind: 'renewal', renewalStatus: 'active' }) })
  const detail = { ...item, canDismissRenewal: action === 'Renewal', renewalClientVersion: action === 'Renewal' ? 7 : null, relatedLinks: [] }
  const gate = Promise.withResolvers()
  let checking = false
  const readPage = vi.fn(async query => {
    if (query.subject && checking) await gate.promise
    return { items: [query.subject ? detail : item], currentPage: 1, pageCount: 1, total: 1 }
  })
  const write = vi.fn().mockResolvedValue(undefined)
  const surface = revision => <PortalData value={{ snapshot: { user, sessionGeneration: 1 } }}>
    <ActionConfirmationProvider><MessagesPage user={user} messages={[]} readPage={readPage} revision={revision} onDismissRenewal={write} onUndo={write} /></ActionConfirmationProvider>
  </PortalData>
  const view = render(surface(0))
  const open = await screen.findByRole('button', { name: 'Open ' + item.title })
  await act(async () => fireEvent.click(open))
  const opener = action === 'Undo' ? 'Undo ' + item.title : 'Delete ' + item.title + ' from renewals'
  fireEvent.click(screen.getByRole('button', { name: opener }))
  const confirm = screen.getByRole('button', { name: 'Confirm' })
  expect(confirm).toBeEnabled()
  checking = true
  await act(async () => view.rerender(surface(1)))
  expect(confirm).toBeVisible()
  expect(confirm).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Cancel' })).toBeEnabled()
  await act(async () => gate.resolve())
  expect(confirm).toBeEnabled()
  expect(write).not.toHaveBeenCalled()
  expect(readPage).toHaveBeenCalledTimes(4)
  await act(async () => fireEvent.click(confirm))
  expect(write).toHaveBeenCalledOnce()
})

it.each(['available', 'denied', 'retired session'])('retains an opened off-page Undo until its detail is %s', async outcome => {
  const item = personalNotice({ undo: { id: 'mutation', status: 'available', count: 2, expiresAt: new Date(Date.now() + 86400000).toISOString() } })
  let completeDetail, removeFromPage = false
  const detail = new Promise((resolve, reject) => { completeDetail = outcome !== 'available' ? () => reject(Object.assign(new Error('Access removed'), { resourceDenied: true })) : () => resolve({ items: [item] }) })
  const readPage = vi.fn(query => query.subject ? detail : Promise.resolve({ items: removeFromPage ? [] : [item], currentPage: 1, pageCount: 1, total: removeFromPage ? 0 : 1 }))
  const onUndo = vi.fn().mockResolvedValue(undefined)
  const props = { user: staff, messages: [], readPage, onMarkRead: vi.fn(), onUndo }
  const surface = (revision, sessionGeneration = 1) => <PortalData.Provider value={{ snapshot: { user: staff, sessionGeneration } }}><ActionConfirmationProvider><MessagesPage {...props} revision={revision} /></ActionConfirmationProvider></PortalData.Provider>
  const view = render(surface(0))
  const open = await screen.findByRole('button', { name: `Open ${item.title}`, exact: true })
  await act(async () => fireEvent.click(open))
  fireEvent.click(screen.getByRole('button', { name: `Undo ${item.title}`, exact: true }))
  expect(screen.getByRole('dialog', { name: 'Undo session change?', exact: true })).toBeVisible()
  removeFromPage = true
  await act(async () => view.rerender(surface(1)))
  expect(screen.queryByRole('button', { name: `Open ${item.title}`, exact: true })).not.toBeInTheDocument()
  expect(screen.getByRole('dialog', { name: 'Undo session change?', exact: true })).toBeVisible()
  expect(onUndo).not.toHaveBeenCalled()
  if (outcome === 'retired session') {
    await act(async () => view.rerender(surface(1, 2)))
    expect(screen.queryByRole('dialog', { name: 'Undo session change?', exact: true })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: `Undo ${item.title}`, exact: true })).not.toBeInTheDocument()
  }
  await act(async () => completeDetail())
  if (outcome !== 'available') {
    expect(screen.queryByRole('dialog', { name: 'Undo session change?', exact: true })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: `Undo ${item.title}`, exact: true })).not.toBeInTheDocument()
    expect(onUndo).not.toHaveBeenCalled()
  } else {
    await act(async () => fireEvent.click(within(screen.getByRole('dialog', { name: 'Undo session change?', exact: true })).getByRole('button', { name: 'Confirm', description: 'Undo Change', exact: true })))
    expect(onUndo).toHaveBeenCalledExactlyOnceWith(item.id)
    expect(within(screen.getByRole('dialog', { name: item.title, exact: true })).getByRole('status')).toHaveTextContent('Undone')
  }
})

function setup(patch = {}, beforeDetail = async () => {}) {
  const rows = Array.from({ length: 11 }, (_, index) => personalNotice({ id: directoryId(100 + index), title: `Notice ${index + 1}`, version: index + 1, ...(index === 10 ? patch : {}) }))
  const fetch = vi.fn(async raw => {
    const query = new URL(raw).searchParams
    const subject = query.get('subject')
    const page = Number(query.get('page') ?? 1)
    if (subject) await beforeDetail()
    return jsonResponse({ identity: sessionInfo(), subject, category: 'all', query: '', start: null, end: null, page: subject ? 1 : page, pageCount: subject ? 1 : 2, total: subject ? 1 : 11, unread: 11, context: subject ? { links: [], canDismissRenewal: patch.kind === 'renewal', renewalClientVersion: patch.kind === 'renewal' ? 7 : null } : null, items: subject ? rows.filter(row => row.id === subject) : rows.slice((page - 1) * 10, page * 10) })
  })
  const http = createApiClient({ baseUrl: 'https://api.example', fetchImpl: fetch })
  http.acceptSession(sessionInfo())
  const read = portalInbox(http, createPortalReadState(http.generation), () => 0)
  return { rows, fetch, readPage: query => read(query, 0) }
}

it('reuses earlier pages and submits only the selected visible reviewed message', async () => {
  const { rows, fetch, readPage } = setup()
  const markRead = vi.fn().mockResolvedValue(undefined)
  render(<MessagesPage user={staff} messages={[]} unreadCount={11} readPage={readPage} onMarkRead={markRead} />)
  expect(await screen.findByRole('button', { name: 'Open Notice 1', exact: true })).toBeVisible()
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Next', exact: true })))
  expect(await screen.findByRole('button', { name: 'Open Notice 11', exact: true })).toBeVisible()
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Open Notice 11' })))
  expect(markRead).not.toHaveBeenCalled()
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Mark as Read' })))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(markRead).toHaveBeenCalledExactlyOnceWith(rows[10].id, expect.objectContaining({ version: 11 }))
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Previous', exact: true })))
  expect(await screen.findByRole('button', { name: 'Open Notice 1', exact: true })).toBeVisible()
  expect(fetch.mock.calls.map(([url]) => new URL(url).searchParams.get('subject'))).toEqual([null, null, rows[10].id])
})

it('reopens a history message outside the first page through a separately authorized read', async () => {
  const { rows, fetch, readPage } = setup()
  history.replaceState({ fitfinityOverlay: 'message', messageId: rows[10].id }, '', '/')
  render(<MessagesPage user={staff} messages={[]} unreadCount={11} readPage={readPage} />)
  expect(screen.getByRole('dialog', { name: 'Message', exact: true })).toBeVisible()
  expect(await screen.findByRole('dialog', { name: 'Notice 11', exact: true })).toBeVisible()
  expect(fetch.mock.calls.some(([url]) => new URL(url).searchParams.get('subject') === rows[10].id)).toBe(true)
  expect(screen.queryByRole('button', { name: 'Open Notice 11', exact: true })).not.toBeInTheDocument()
})


it('waits for reviewed renewal context before dismissing an off-page record', async () => {
  const user = userEvent.setup()
  let release
  const gate = new Promise(resolve => { release = resolve })
  const { rows, readPage } = setup({ kind: 'renewal', renewalStatus: 'active', clientId: directoryId(20), purchaseId: directoryId(21) }, () => gate)
  const dismiss = vi.fn().mockResolvedValue({ renewalStatus: 'removed' })
  render(<ActionConfirmationProvider><MessagesPage user={staff} messages={[]} clients={[]} readPage={readPage} onMarkRead={vi.fn()} onDismissRenewal={dismiss} /></ActionConfirmationProvider>)
  await screen.findByRole('button', { name: 'Open Notice 1', exact: true })
  await user.click(screen.getByRole('button', { name: 'Next', exact: true }))
  await user.click(await screen.findByRole('button', { name: 'Open Notice 11', exact: true }))
  const message = await screen.findByRole('dialog', { name: 'Notice 11', exact: true })
  const remove = within(message).getByRole('button', { name: 'Delete Notice 11 from renewals' })
  try {
    expect(remove).toBeDisabled()
    await user.click(remove)
    expect(screen.queryByRole('dialog', { name: 'Delete renewal follow-up?' })).not.toBeInTheDocument()
    expect(dismiss).not.toHaveBeenCalled()
  } finally { await act(async () => release()) }
  await waitFor(() => expect(remove).toBeEnabled())
  await user.click(remove)
  const confirmation = await screen.findByRole('dialog', { name: 'Delete renewal follow-up?' })
  expect(dismiss).not.toHaveBeenCalled()
  await user.click(within(confirmation).getByRole('button', { name: 'Confirm', description: 'Delete', exact: true }))
  await waitFor(() => expect(dismiss).toHaveBeenCalledExactlyOnceWith(rows[10].id, expect.objectContaining({ clientId: directoryId(20), purchaseId: directoryId(21), version: 11, renewalClientVersion: 7 })))
})

it('defers a restored direct message until the page becomes visible', async () => {
  const { rows, fetch, readPage } = setup()
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
  history.replaceState({ fitfinityOverlay: 'message', messageId: rows[10].id }, '', '/')
  render(<MessagesPage user={staff} messages={[]} readPage={readPage} />)
  await act(async () => {})
  expect(fetch).not.toHaveBeenCalled()
  hidden.mockReturnValue(false)
  await act(async () => document.dispatchEvent(new Event('visibilitychange')))
  expect(await screen.findByRole('dialog', { name: 'Notice 11', exact: true })).toBeVisible()
})

it('waits for authorised Trainer links even if stale client and session records are mounted', async () => {
  const user = { ...staff, role: 'trainer', trainerId: directoryId(8) }
  const item = personalNotice({ kind: 'session_transfer', title: 'Session assigned · Amanda Lim', sessionId: directoryId(16),
    clientId: directoryId(17), trainerId: user.trainerId, body: '28/12/2026 · 14:00–15:00' })
  const client = { id: item.clientId, name: 'Amanda Lim', trainerId: user.trainerId }
  const session = { id: item.sessionId, clientId: item.clientId, trainerId: user.trainerId, date: '2026-12-28' }
  const link = { type: 'session', id: session.id, label: 'Session · Amanda Lim · 28/12/2026' }
  let finish
  const detail = new Promise(resolve => { finish = resolve })
  const readPage = vi.fn(query => query.subject ? detail : Promise.resolve({ items: [item], currentPage: 1, pageCount: 1, total: 1 }))
  render(<PortalData.Provider value={{ snapshot: { user, sessionGeneration: 1 } }}>
    <MessagesPage user={user} messages={[]} clients={[client]} sessions={[session]} readPage={readPage} onMarkRead={vi.fn()} />
  </PortalData.Provider>)
  await userEvent.setup().click(await screen.findByRole('button', { name: 'Open ' + item.title }))
  const dialog = within(screen.getByRole('dialog'))
  expect(dialog.queryByRole('navigation', { name: 'Related records' })).not.toBeInTheDocument()
  await act(async () => finish({ items: [{ ...item, relatedLinks: [link] }] }))
  expect(dialog.getByRole('button', { name: link.label })).toBeVisible()
  expect(dialog.queryByRole('button', { name: 'Client · Amanda Lim' })).not.toBeInTheDocument()
})
