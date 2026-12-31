import { render } from '../../test/renderWithNotifications.jsx'
import { useNotifications } from '../../components/NotificationProvider.jsx'
import { submitReviewed } from '../../app/rejectedReview.js'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react'
import { ActionConfirmationProvider } from '../../components/ActionConfirmationProvider.jsx'
import RenewalDismissal from './RenewalDismissal.jsx'
import userEvent from '@testing-library/user-event'
import MessagesPage, { MessageInbox } from './MessagesPage.jsx'
const message = {id:'row-test',title:'Availability request',body:'Review availability.',recipientRole:'owner',kind:'availability_request',status:'pending',read:false,createdAt:'2026-09-05T09:00:00Z'}
function show(markRead) {
  history.replaceState({}, '', '/')
  return render(<MessagesPage user={{id:'owner',role:'owner'}} messages={[message]} onMarkRead={markRead} onOpenRelated={()=>{}} />)
}
beforeEach(() => { vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} })) })
afterEach(()=>{cleanup();vi.unstubAllGlobals();history.replaceState({}, '', '/')})
it('opens the message from time, approval status, row space and the keyboard-accessible title',async()=>{
  for(const target of ['time','status','row','title']){
    const markRead=vi.fn().mockResolvedValue(undefined),user=userEvent.setup()
    const {container}=show(markRead)
    const heading = screen.getByRole('heading', { name: 'Messages', exact: true })
    expect(screen.getByRole('status', { name: 'Unread messages' })).toHaveTextContent('1 new')
    expect(heading.parentElement).toHaveClass('list-heading')
    if(target==='time')await user.click(container.querySelector('time'))
    if(target==='status')await user.click(screen.getByText('Pending',{exact:true}))
    if(target==='row')await user.click(container.querySelector('article'))
    if(target==='title'){
      screen.getByRole('button',{name:'Open Availability request',exact:true}).focus()
      await user.keyboard('{Enter}')
    }
    expect(await screen.findByRole('dialog',{name:message.title})).toBeVisible()
    expect(markRead).not.toHaveBeenCalled()
    expect(history.state.fitfinityDepth).toBe(1)
    await user.click(screen.getByRole('button', { name: 'Close message' }))
    expect(markRead).toHaveBeenCalledExactlyOnceWith(message.id)
    cleanup()
  }
})
it('coalesces repeated clicks while marking the message read into one dialog and history entry',async()=>{
  let finish
  const markRead=vi.fn(()=>new Promise(resolve=>{finish=resolve}))
  const {container}=show(markRead)
  fireEvent.click(container.querySelector('time'))
  expect(screen.getByRole('dialog',{name:message.title})).toHaveTextContent(message.body)
  expect(screen.getByRole('button',{name:'Mark as Read'})).toBeEnabled()
  fireEvent.click(within(container.querySelector('article')).getByText('Pending',{exact:true}))
  expect(screen.getAllByRole('dialog',{name:message.title})).toHaveLength(1)
  expect(history.state.fitfinityDepth).toBe(1)
  fireEvent.click(screen.getByRole('button', { name: 'Mark as Read' }))
  expect(markRead).toHaveBeenCalledTimes(1)
  await act(async()=>finish())
})
it.each(['unmount', 'category'])('does not open a delayed message after a %s navigation', async change => {
  let finish
  const view = show(() => new Promise(resolve => { finish = resolve }))
  fireEvent.click(screen.getByRole('button', { name: 'Open Availability request', exact: true }))
  expect(screen.getByRole('dialog')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Close message' }))
  if (change === 'unmount') view.unmount()
  history.pushState({ fitfinityDepth: 2 }, '', '/#/messages/renewals')
  act(() => window.dispatchEvent(new PopStateEvent('popstate')))
  await act(async () => finish())
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(history.state).toEqual({ fitfinityDepth: 2 })
})
it('closes read-only message details once on Escape and marks that message read', async () => {
  const mark = vi.fn().mockResolvedValue(undefined)
  show(mark)
  fireEvent.click(screen.getByRole('button', { name: 'Open Availability request', exact: true }))
  const dialog = await screen.findByRole('dialog')
  const back = vi.spyOn(history, 'back').mockImplementation(() => {})
  try {
    fireEvent.keyDown(dialog, { key: 'Enter' })
    expect(back).not.toHaveBeenCalled()
    fireEvent.keyDown(within(dialog).getByRole('button', { name: 'Close message' }), { key: 'Escape' })
    fireEvent.keyDown(dialog, { key: 'Escape' })
    expect(back).toHaveBeenCalledTimes(1)
    await act(async () => {})
    expect(mark).toHaveBeenCalledTimes(1)
    expect(mark.mock.calls[0][0]).toBe(message.id)
  } finally { back.mockRestore() }
})

it('coalesces repeated popup Close clicks into one native Back', async () => {
  show(vi.fn().mockResolvedValue(undefined))
  fireEvent.click(screen.getByRole('button', { name: 'Open Availability request', exact: true }))
  await screen.findByRole('dialog')
  const back = vi.spyOn(history, 'back').mockImplementation(() => {})
  fireEvent.click(screen.getByRole('button', { name: 'Close message', exact: true }))
  fireEvent.click(screen.getByRole('button', { name: 'Close message', exact: true }))
  expect(back).toHaveBeenCalledTimes(1)
  back.mockRestore()
})
it('marks the selected message unread once and closes the popup after persistence succeeds', async () => {
  history.replaceState({fitfinityOverlay:'message',messageId:message.id}, '', '/')
  let finish
  const markUnread = vi.fn(() => new Promise(resolve => { finish = resolve }))
  const markRead = vi.fn()
  const back = vi.spyOn(history, 'back').mockImplementation(() => {
    history.replaceState({}, '', '/')
    queueMicrotask(() => window.dispatchEvent(new PopStateEvent('popstate')))
  })
  const inbox = read => <MessagesPage user={{id:'owner',role:'owner'}} messages={[{...message, read}]} onMarkUnread={markUnread} onMarkRead={markRead} />
  const { rerender } = render(inbox(true))
  fireEvent.click(screen.getByRole('button', {name:'Mark as Unread',exact:true}))
  fireEvent.click(screen.getByRole('button', {name:'Mark as Unread',exact:true}))
  expect(markUnread).toHaveBeenCalledExactlyOnceWith(message.id)
  expect(screen.getByRole('dialog')).toBeVisible()
  // The refreshed inbox can arrive before the original save handler finishes.
  rerender(inbox(false))
  await act(async () => finish())
  expect(back).toHaveBeenCalledTimes(1)
  back.mockRestore()
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(markRead).not.toHaveBeenCalled()
})
it('keeps the popup open with a retryable error when marking unread fails', async () => {
  history.replaceState({fitfinityOverlay:'message',messageId:message.id}, '', '/')
  const markUnread = vi.fn().mockRejectedValue(new Error('Could not save unread status.'))
  render(<MessagesPage user={{id:'owner',role:'owner'}} messages={[{...message,read:true}]} onMarkUnread={markUnread} />)
  await userEvent.click(screen.getByRole('button',{name:'Mark as Unread',exact:true}))
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not save unread status.')
  expect(screen.getByRole('dialog')).toBeVisible()
  expect(screen.getByRole('button',{name:'Mark as Unread',exact:true})).toBeEnabled()
})

it('category buttons combine with search and reset pagination without marking messages read', async () => {
  const user = userEvent.setup(), markRead = vi.fn()
  const renewals = Array.from({ length: 12 }, (_, index) => ({ ...message, id: `r${index}`, title: `Renewal ${index}`, kind: 'renewal' }))
  render(<MessagesPage user={{ id: 'owner', role: 'owner' }} messages={[...renewals, { ...message, id: 's1', kind: 'session', title: 'Morning session' }]} onMarkRead={markRead} />)
  fireEvent.click(screen.getByRole('button', { name: 'Message filters' }))
  fireEvent.change(screen.getByLabelText('Message category'), { target: { value: 'renewals' } })
  expect(screen.getByLabelText('Message list').querySelectorAll('article')).toHaveLength(10)
  const titles = () => within(screen.getByLabelText('Message list')).getAllByRole('button', { name: /^Open Renewal/ }).map(item => item.getAttribute('aria-label'))
  const first = titles()
  await user.click(screen.getByRole('button', { name: 'Next', exact: true }))
  expect(screen.getByLabelText('Message list').querySelectorAll('article')).toHaveLength(2)
  const last = titles()
  expect(new Set([...first, ...last])).toHaveLength(12)
  await user.click(screen.getByRole('button', { name: 'Previous' }))
  expect(titles()).toEqual(first)
  await user.click(screen.getByRole('button', { name: 'Next' }))
  expect(titles()).toEqual(last)
  fireEvent.change(screen.getByLabelText('Message category'), { target: { value: 'sessions' } })
  expect(screen.getByRole('button', { name: 'Open Morning session' })).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Previous', exact: true })).not.toBeInTheDocument()
  await user.type(screen.getByLabelText('Search messages'), 'Renewal')
  expect(screen.getByText('No messages match these filters.')).toBeVisible()
  fireEvent.change(screen.getByLabelText('Message category'), { target: { value: 'renewals' } })
  expect(screen.getByLabelText('Message list').querySelectorAll('article')).toHaveLength(10)
  expect(markRead).not.toHaveBeenCalled()
})

it.each(['session', 'sessions'])('shows one-session renewal details for a stored “1 %s used” notice', unit => {
  const notice = { ...message, kind: 'renewal', title: 'Renewal follow-up · Client',
    body: `1 / 1 ${unit} used\n0 sessions remaining\nExpiry · 14/11/2026` }
  render(<MessageInbox embedded category="renewals" user={{ id: 'owner', role: 'owner' }} messages={[notice]} />)
  expect(screen.getByText('0 sessions remaining')).toBeVisible()
  expect(screen.getByText('Expiry · 14/11/2026')).toBeVisible()
})

it('dashboard renewals are recipient-scoped, limited to a preview and use the shared retryable opening flow', async () => {
  const user = userEvent.setup()
  const trainer = { id: 'trainer-user', role: 'trainer', trainerId: 't1' }
  const markRead = vi.fn().mockRejectedValueOnce(new Error('Read state unavailable')).mockResolvedValue(undefined)
  const records = Array.from({ length: 5 }, (_, index) => ({ ...message, id: `r${index}`, kind: 'renewal', title: `Renewal ${index}`, recipientTrainerId: 't1' }))
  records[0].title = 'Renewal 0 · A full package renewal title with scheduling preferences and continued strength coaching goals'
  const { rerender } = render(<MessageInbox embedded category="renewals" user={trainer} messages={[...records, { ...message, kind: 'renewal', title: 'Another trainer', recipientTrainerId: 't2' }]} onMarkRead={markRead} />)
  const list = screen.getByLabelText('Renewal messages')
  expect(list.querySelectorAll('article')).toHaveLength(3)
  for (const row of list.querySelectorAll('article')) {
    expect(within(row).getAllByRole('button')).toHaveLength(1)
    expect(row.querySelector('.message-approval-status')).toBeNull()
    expect(row.querySelector('.reminder-date time')).toHaveAttribute('datetime')
  }
  expect(list.querySelector('.message-title-head')).toBeNull()
  expect(within(list).queryByText(message.body)).not.toBeInTheDocument()
  const openRenewal = within(list).getByRole('button', { name: `Open ${records[0].title}`, exact: true })
  expect(openRenewal).toHaveTextContent(records[0].title)
  expect(openRenewal).toHaveAttribute('title', records[0].title)
  expect(screen.getByRole('status', { name: 'Total renewal follow-ups' }).querySelector('.renewal-count')).toHaveTextContent(/^5$/)
  expect(screen.queryByText('Another trainer')).not.toBeInTheDocument()
  expect(screen.queryByRole('group', { name: 'Message categories' })).not.toBeInTheDocument()
  await user.click(openRenewal)
  expect(screen.getByRole('dialog')).toHaveTextContent(message.body)
  act(() => {
    history.replaceState({}, '', '/')
    window.dispatchEvent(new PopStateEvent('popstate'))
  })
  expect(await screen.findByRole('alert')).toHaveTextContent('Read state unavailable')
  openRenewal.focus()
  await user.keyboard('{Enter}')
  const dialog = await screen.findByRole('dialog', { name: records[0].title, exact: true })
  expect(dialog).toBeVisible()
  expect(within(dialog).getByRole('heading', { name: records[0].title })).toBeVisible()
  expect(within(dialog).getByText(message.body)).toBeVisible()
  expect(dialog.querySelector('.message-detail-meta')).toHaveTextContent('2026')
  expect(markRead).toHaveBeenCalledTimes(1)
  expect(history.state.fitfinityDepth).toBe(1)
  act(() => {
    history.replaceState({}, '', '/')
    window.dispatchEvent(new PopStateEvent('popstate'))
  })
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  await user.click(within(list).getByRole('button', { name: `Open ${records[0].title}`, exact: true }))
  expect(await screen.findByRole('dialog', { name: records[0].title, exact: true })).toBeVisible()
  expect(markRead).toHaveBeenCalledTimes(2)
  rerender(<MessageInbox embedded category="renewals" user={trainer} messages={records.map(item => ({ ...item, read: true }))} />)
  expect(within(list).getByRole('button', { name: `Open ${records[0].title}`, exact: true }).closest('article')).toHaveClass('read')
  expect(screen.getByRole('status', { name: 'Total renewal follow-ups' }).querySelector('.renewal-count')).toHaveTextContent(/^5$/)
  rerender(<MessageInbox embedded category="renewals" user={trainer} messages={[]} />)
  expect(screen.getByRole('status', { name: 'Total renewal follow-ups' }).querySelector('.renewal-count')).toHaveTextContent(/^0$/)
  expect(screen.getByText('No renewal messages.')).toBeVisible()
})

it('uses the shared styled dropdown for category filtering', async () => {
  render(<MessagesPage user={{ id: 'owner', role: 'owner' }} messages={[message, { ...message, id: 'renewal', kind: 'renewal', title: 'Client renewal' }]} />)
  fireEvent.click(screen.getByRole('button', { name: 'Message filters' }))
  const select = screen.getByLabelText('Message category')
  expect(select).toHaveValue('all')
  fireEvent.change(select, { target: { value: 'renewals' } })
  expect(select).toHaveValue('renewals')
  expect(screen.getByRole('button', { name: 'Open Client renewal' })).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Open Availability request' })).not.toBeInTheDocument()
})

const renewal = { id: 'renewal-cleanup', kind: 'renewal', clientId: 'c1', recipientRole: 'owner', recipientTrainerId: 't1',
  title: 'Renewal follow-up: Amanda Lim', body: 'Two sessions remaining.', createdAt: '2026-09-08T04:00:00Z', read: true, renewalStatus: 'active' }
const renewalClient = { id: 'c1', trainerId: 't1' }
function showRenewals(overrides = {}) {
  const props = { user: { id: 'u-owner', role: 'owner' }, messages: [renewal], clients: [renewalClient],
    category: 'renewals', onDismissRenewal: vi.fn().mockResolvedValue({ renewalStatus: 'removed' }), onMarkRead: vi.fn(), ...overrides }
  const view = render(<ActionConfirmationProvider><MessageInbox {...props} /></ActionConfirmationProvider>)
  return { ...view, props }
}
it('renewal cleanup filters completed follow-ups from the dashboard count and keeps them in All history', () => {
  const messages = [renewal, { ...renewal, id: 'renewed', title: 'Already renewed', renewalStatus: 'renewed' }, { ...renewal, id: 'removed', title: 'Previously removed', renewalStatus: 'removed' }]
  showRenewals({ embedded: true, messages })
  expect(screen.getByLabelText('Total renewal follow-ups')).toHaveTextContent('1')
  expect(screen.getByLabelText('Renewal messages').querySelectorAll('article')).toHaveLength(1)
  cleanup(); showRenewals({ category: 'all', messages })
  expect(screen.getByLabelText('Message list').querySelectorAll('article')).toHaveLength(3)
  expect(screen.getByText('Renewed', { exact: true })).toBeVisible()
  expect(screen.getByText('Removed from renewals', { exact: true })).toBeVisible()
})
it('renewal cleanup is popup-only and Cancel preserves the list', async () => {
  const { props } = showRenewals()
  expect(within(screen.getByLabelText('Message list')).queryByRole('button', { name: /Delete/ })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: `Open ${renewal.title}` }))
  await screen.findByRole('dialog', { name: renewal.title })
  fireEvent.click(screen.getByRole('button', { name: `Delete ${renewal.title} from renewals` }))
  const confirm = within(await screen.findByRole('dialog', { name: 'Delete renewal follow-up?' }))
  expect(screen.getByRole('dialog', { name: renewal.title })).toBeVisible()
  expect(props.onMarkRead).not.toHaveBeenCalled()
  fireEvent.click(confirm.getByRole('button', { name: 'Cancel', exact: true }))
  expect(props.onDismissRenewal).not.toHaveBeenCalled()
  expect(screen.getByRole('button', { name: `Open ${renewal.title}` })).toBeVisible()
})
it('renewal cleanup removes from the popup once and closes only its own history entry', async () => {
  let finish
  const onDismissRenewal = vi.fn(() => new Promise(resolve => { finish = resolve }))
  const { props } = showRenewals({ embedded: true, onDismissRenewal })
  const preview = within(screen.getByLabelText('Renewal messages'))
  expect(preview.getAllByRole('button')).toHaveLength(1)
  expect(preview.queryByRole('button', { name: `Delete ${renewal.title} from renewals` })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: `Open ${renewal.title}` }))
  const popup = within(await screen.findByRole('dialog', { name: renewal.title }))
  const back = vi.spyOn(history, 'back').mockImplementation(() => {})
  fireEvent.click(popup.getByRole('button', { name: `Delete ${renewal.title} from renewals` }))
  const confirm = within(await screen.findByRole('dialog', { name: 'Delete renewal follow-up?' }))
  await act(async () => fireEvent.click(confirm.getByRole('button', { name: 'Confirm', description: 'Delete', exact: true })))
  expect(popup.getByRole('button', { name: `Delete ${renewal.title} from renewals` })).toBeDisabled()
  await act(async () => finish({ renewalStatus: 'removed' }))
  expect(props.onDismissRenewal).toHaveBeenCalledExactlyOnceWith(renewal.id)
  expect(screen.queryByRole('dialog', { name: renewal.title })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: `Open ${renewal.title}` })).not.toBeInTheDocument()
  expect(back).toHaveBeenCalledTimes(1); back.mockRestore()
})
it.each(['Messages', 'Dashboard', 'failed read', 'reopened'])('settles the personal receipt before automatically closing a removed renewal (%s)', async mode => {
  const pending = Promise.withResolvers()
  const item = { ...renewal, read: false }
  const { props } = showRenewals({ embedded: mode === 'Dashboard', messages: [item], onMarkRead: vi.fn(() => pending.promise) })
  const click = name => act(async () => { fireEvent.click(screen.getByRole('button', { name, exact: true })) })
  await click('Open ' + item.title)
  await click('Delete ' + item.title + ' from renewals')
  const back = vi.spyOn(history, 'back').mockImplementation(() => {})
  try {
    await click('Confirm')
    expect(props.onDismissRenewal).toHaveBeenCalledExactlyOnceWith(item.id)
    expect(props.onMarkRead).toHaveBeenCalledExactlyOnceWith(item.id)
    expect(back).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog', { name: item.title })).toBeVisible()
    if (mode === 'reopened') history.replaceState({ ...history.state, fitfinityOverlayId: 'new-opening' }, '', location.href)
    await act(async () => {
      if (mode === 'failed read') pending.reject(new Error('Could not save read status.'))
      else pending.resolve()
    })
    expect(back).toHaveBeenCalledTimes(mode === 'reopened' ? 0 : 1)
    expect(props.onMarkRead).toHaveBeenCalledOnce()
    expect(props.onDismissRenewal).toHaveBeenCalledOnce()
    if (mode === 'failed read') expect(screen.getByRole('alert')).toHaveTextContent('Could not save read status.')
    if (mode === 'reopened') expect(screen.getByRole('dialog', { name: item.title })).toBeVisible()
    else expect(screen.queryByRole('dialog')).toBeNull()
  } finally { back.mockRestore() }
})
it('renewal cleanup keeps a failed removal retryable and hides only after confirmed success', async () => {
  const onDismissRenewal = vi.fn().mockRejectedValueOnce(new Error('Storage full')).mockResolvedValueOnce({ renewalStatus: 'removed' })
  showRenewals({ onDismissRenewal })
  fireEvent.click(screen.getByRole('button', { name: `Open ${renewal.title}` }))
  await screen.findByRole('dialog', { name: renewal.title })
  for (let attempt = 0; attempt < 2; attempt++) {
    fireEvent.click(screen.getByRole('button', { name: `Delete ${renewal.title} from renewals` }))
    const confirm = within(await screen.findByRole('dialog', { name: 'Delete renewal follow-up?' }))
    await act(async () => fireEvent.click(confirm.getByRole('button', { name: 'Confirm', description: 'Delete', exact: true })))
    if (attempt === 0) {
      expect(screen.getByRole('alert')).toHaveTextContent('Storage full')
      expect(screen.getByRole('button', { name: `Open ${renewal.title}` })).toBeVisible()
    }
  }
  expect(onDismissRenewal).toHaveBeenCalledTimes(2)
  expect(screen.queryByRole('button', { name: `Open ${renewal.title}` })).not.toBeInTheDocument()
})
it.each(['space', 'deadline', 'reason', 'expired', 'undone'])('message row hit area opens from Undo %s without invoking Undo', async target => {
  const now = Date.now(), onUndo = vi.fn()
  const item = { ...message, undo: { id: 'row-mutation', expiresAt: new Date(now + 86400000).toISOString(), count: 1,
    status: target === 'expired' ? 'expired' : target === 'undone' ? 'undone' : target === 'reason' ? 'blocked' : 'available',
    ...(target === 'reason' ? { reason: 'Later session change.' } : {}) } }
  const props = { user: { id: 'owner', role: 'owner' }, messages: [item], onMarkRead: vi.fn().mockResolvedValue(), onUndo }
  const { container } = render(<ActionConfirmationProvider><MessageInbox {...props} /></ActionConfirmationProvider>)
  const row = within(container.querySelector('article'))
  expect(row.queryByRole('button', { name: /^Undo / })).not.toBeInTheDocument()
  const area = container.querySelector('article')
  const node = target === 'expired' ? row.getByText('Undo expired') : target === 'undone' ? row.getByText('Undone') : area
  fireEvent.click(node)
  const detail = within(await screen.findByRole('dialog', { name: item.title, exact: true }))
  if (target === 'deadline') expect(detail.getByText(/^Until /)).toBeVisible()
  if (target === 'reason') expect(detail.getByText('Later session change.')).toBeVisible()
  expect(props.onMarkRead).not.toHaveBeenCalled()
  expect(onUndo).not.toHaveBeenCalled()
  expect(screen.queryByRole('dialog', { name: 'Undo session change?' })).not.toBeInTheDocument()
})
it('renewal actions stay in the popup for every category and failure feedback never opens another message', async () => {
  for (const category of ['all', 'renewals']) {
    const { props, container } = showRenewals({ category, messages: [{ ...renewal, read: false }], onDismissRenewal: vi.fn().mockRejectedValue(new Error('Removal unavailable')) })
    expect(container.querySelector('article .renewal-remove-action')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: `Open ${renewal.title}` }))
    const popup = within(await screen.findByRole('dialog', { name: renewal.title, exact: true }))
    fireEvent.click(popup.getByRole('button', { name: `Delete ${renewal.title} from renewals` }))
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Delete renewal follow-up?' })).getByRole('button', { name: 'Confirm', description: 'Delete', exact: true }))
    const error = await screen.findByRole('alert')
    fireEvent.click(error)
    expect(screen.getAllByRole('dialog', { name: renewal.title, exact: true })).toHaveLength(1)
    expect(props.onMarkRead).not.toHaveBeenCalled()
    expect(props.onDismissRenewal).toHaveBeenCalledTimes(1)
    expect(popup.getByRole('button', { name: `Delete ${renewal.title} from renewals` })).toBeEnabled()
    cleanup(); history.replaceState({}, '', '/')
  }
})
it('message row hit area keeps enabled and disabled Undo buttons separate from opening the message', async () => {
  for (const status of ['available', 'blocked']) {
    const onMarkRead = vi.fn(), onUndo = vi.fn()
    const item = { ...message, undo: { id: 'button-mutation', count: 1, status, expiresAt: new Date(Date.now() + 86400000).toISOString() } }
    render(<ActionConfirmationProvider><MessageInbox user={{ id: 'owner', role: 'owner' }} messages={[item]} onMarkRead={onMarkRead} onUndo={onUndo} /></ActionConfirmationProvider>)
    expect(screen.queryByRole('button', { name: `Undo ${item.title}`, exact: true })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: `Open ${item.title}` }))
    const detail = within(await screen.findByRole('dialog', { name: item.title, exact: true }))
    fireEvent.click(detail.getByRole('button', { name: `Undo ${item.title}`, exact: true }))
    expect(onMarkRead).not.toHaveBeenCalled(); expect(onUndo).not.toHaveBeenCalled()
    if (status === 'available') {
      const dialog = within(await screen.findByRole('dialog', { name: 'Undo session change?' }))
      fireEvent.click(dialog.getByRole('button', { name: 'Cancel', exact: true }))
    } else expect(detail.getByRole('button', { name: `Undo ${item.title}`, exact: true })).toBeDisabled()
    cleanup(); history.replaceState({}, '', '/')
  }
})
it('renewal cleanup hides Delete in the popup after trainer reassignment while preserving history', async () => {
  for (const identity of [{ purchaseId: 'p1' }, { renewal: { clientPackageId: 'p1' } }]) {
    const client = { ...renewalClient, trainerId: 't2', package: { id: 'p1', trainerId: 't1' } }
    const { rerender, props } = showRenewals({ user: { id: 'u-marcus', role: 'trainer', trainerId: 't1' }, messages: [{ ...renewal, ...identity }], clients: [client] })
    fireEvent.click(screen.getByRole('button', { name: `Open ${renewal.title}` }))
    const popup = within(await screen.findByRole('dialog', { name: renewal.title }))
    expect(popup.getByRole('button', { name: `Delete ${renewal.title} from renewals` })).toBeVisible()
    rerender(<ActionConfirmationProvider><MessageInbox {...props} clients={[{ ...client, trainerId: 't1', package: { ...client.package, trainerId: 't2' } }]} /></ActionConfirmationProvider>)
    expect(popup.queryByRole('button', { name: `Delete ${renewal.title} from renewals` })).not.toBeInTheDocument()
    cleanup(); history.replaceState({}, '', '/')
  }
})
it('renewal cleanup does not submit a confirmation after its initiating control unmounts', async () => {
  const onDismiss = vi.fn()
  const view = render(<ActionConfirmationProvider><RenewalDismissal message={renewal} onDismiss={onDismiss} /></ActionConfirmationProvider>)
  fireEvent.click(screen.getByRole('button', { name: `Delete ${renewal.title} from renewals` }))
  const confirm = within(await screen.findByRole('dialog', { name: 'Delete renewal follow-up?' }))
  view.rerender(<ActionConfirmationProvider>{null}</ActionConfirmationProvider>)
  await act(async () => fireEvent.click(confirm.getByRole('button', { name: 'Confirm', exact: true })))
  expect(onDismiss).not.toHaveBeenCalled()
})

it('keeps read actions inside the detail and filters the list without changing receipts', async () => {
  const onMarkRead = vi.fn()
  render(<MessagesPage messages={[message, { ...message, read: true, id: 'other', title: 'Old message' }]} user={{ id: 'owner', role: 'owner' }} onMarkRead={onMarkRead} />)
  expect(screen.queryByRole('checkbox')).toBeNull()
  expect(screen.queryByRole('button', { name: /Mark as/ })).toBeNull()
  for (const [tab, titles] of [['Unread', [message.title]], ['Read', ['Old message']], ['All', [message.title, 'Old message']]]) {
    fireEvent.click(screen.getByRole('tab', { name: tab }))
    expect(screen.getAllByRole('article').map(row => within(row).getByRole('button', { name: /^Open / }).querySelector('strong').textContent)).toEqual(titles)
  }
  expect(onMarkRead).not.toHaveBeenCalled()
})

it('keeps pins across visits for the same account only, without opening the message', () => {
  const inbox = id => <MessagesPage messages={[message, { ...message, createdAt: '2026-10-01T01:00:00Z', id: 'new', title: 'Latest' }]} user={{ id, role: 'owner' }} />
  const first = () => screen.getAllByRole('article')[0]
  render(inbox('pin-owner'))
  expect(first()).toHaveTextContent('Latest')
  fireEvent.click(screen.getByRole('button', { name: 'Pin ' + message.title }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(first()).toHaveTextContent(message.title)
  cleanup()
  render(inbox('other-owner'))
  expect(first()).toHaveTextContent('Latest')
  cleanup()
  render(inbox('pin-owner'))
  expect(first()).toHaveTextContent(message.title)
  fireEvent.click(screen.getByRole('button', { name: 'Unpin ' + message.title }))
  expect(first()).toHaveTextContent('Latest')
})

it('bounds legacy pins, explains the limit and allows another pin after one is removed', async () => {
  const key = 'fitfinity.messageFlags.pin-limit'
  const saved = Array.from({ length: 111 }, () => crypto.randomUUID())
  const items = [{ ...message, id: saved[0] }, { ...message, id: saved[110], title: 'Another notice' }]
  const readPage = vi.fn(async () => ({ items, currentPage: 1, pageCount: 1, total: items.length, unread: items.length, validatedAt: Date.now() }))
  localStorage.setItem(key, JSON.stringify(saved))
  try {
    render(<MessagesPage messages={[]} readPage={readPage} user={{ id: 'pin-limit', role: 'owner' }} />)
    const add = async () => fireEvent.click(await screen.findByRole('button', { name: 'Pin Another notice' }))
    await screen.findByRole('button', { name: 'Unpin ' + message.title })
    expect(readPage.mock.lastCall[0].pinned).toHaveLength(4069)
    expect(readPage.mock.lastCall[0].pinned).toBe(saved.slice(0, 110).join(','))
    await add()
    expect(await screen.findByRole('alert')).toHaveTextContent('You can pin up to 110 messages.')
    expect(readPage).toHaveBeenCalledOnce()
    expect(JSON.parse(localStorage.getItem(key))).toEqual(saved)
    fireEvent.click(screen.getByRole('button', { name: 'Unpin ' + message.title }))
    await add()
    const updated = [saved[110], ...saved.slice(1, 110)]
    expect(JSON.parse(localStorage.getItem(key))).toEqual(updated)
    expect(await screen.findByRole('button', { name: 'Unpin Another notice' })).toHaveAttribute('aria-pressed', 'true')
    expect(readPage.mock.lastCall[0].pinned).toBe(updated.join(','))
    expect(readPage.mock.calls.every(([query]) => query.pinned.length <= 4096)).toBe(true)
  } finally { localStorage.removeItem(key) }
})

it('delivers a Trainer verification notice on visible refresh and binds the popup to that request', async () => {
  history.replaceState({}, '', '/#/messages')
  const trainer = { id: 'trainer-user', role: 'trainer', email: 'current@example.test' }
  const notice = { id: 'verification', kind: 'trainer_email_verification', title: 'Email change requested', recipientUserId: trainer.id, createdAt: message.createdAt, read: false }
  let items = []
  const readPage = vi.fn(async () => ({ items, currentPage: 1, pageCount: 1, total: items.length, unread: items.length, validatedAt: Date.now() }))
  const auth = { pendingEmailChange: vi.fn(async () => ({ id: notice.id, email: 'new@example.test', state: 'requested' })), sendEmailCode: vi.fn() }
  const onMarkRead = vi.fn().mockResolvedValue(undefined)
  let hidden = false
  const visibility = vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden)
  vi.useFakeTimers()
  try {
    render(<MessagesPage messages={[]} user={trainer} readPage={readPage} onMarkRead={onMarkRead} emailVerification={{ auth }} />)
    await act(async () => {})
    expect(readPage).toHaveBeenCalledTimes(1)
    hidden = true
    items = [notice]
    await act(async () => vi.advanceTimersByTimeAsync(150000))
    expect(readPage).toHaveBeenCalledTimes(1)
    hidden = false
    await act(async () => vi.advanceTimersByTimeAsync(30000))
    expect(screen.getByRole('status', { name: 'Unread messages' })).toHaveTextContent('1 new')
    expect(auth.pendingEmailChange).not.toHaveBeenCalled()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Open Email change requested' })))
    expect(onMarkRead).not.toHaveBeenCalled()
    expect(auth.pendingEmailChange).not.toHaveBeenCalled()
    expect(screen.queryByRole('region', { name: 'Email verification' })).toBeNull()
    expect(screen.getByRole('dialog')).toHaveTextContent('Pending')
    expect(auth.sendEmailCode).not.toHaveBeenCalled()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Close message' })))
    expect(onMarkRead).toHaveBeenCalledWith(notice.id, notice)
  } finally {
    visibility.mockRestore()
    vi.useRealTimers()
    history.replaceState({}, '', '/')
  }
})

it('opens only the private transfer notice with no link or Undo even when previous records are loaded', async () => {
  const user = { id: 'original', role: 'trainer', trainerId: 'before' }
  const removed = { id: 'removed', recipientUserId: user.id, kind: 'session_reassigned',
    title: 'Session reassigned', body: '2026-10-05 · 10:00–11:00 is no longer assigned to you.',
    createdAt: message.createdAt, read: false }
  const saved = { ...message, recipientTrainerId: 'after', kind: 'session_update', title: 'Session details saved: Amanda Lim', sessionId: 's1' }
  const markRead = vi.fn().mockResolvedValue(undefined)
  render(<MessagesPage user={user} messages={[saved, removed]} onMarkRead={markRead}
    clients={[{ id: 'c1', name: 'Amanda Lim', trainerId: 'before' }]}
    sessions={[{ id: 's1', clientId: 'c1', trainerId: 'before' }]} onOpenRelated={vi.fn()} />)
  expect(screen.getByRole('status', { name: 'Unread messages' })).toHaveTextContent('1 new')
  const actor = userEvent.setup()
  await actor.click(screen.getByRole('button', { name: 'Open Session reassigned' }))
  const dialog = within(screen.getByRole('dialog', { name: removed.title }))
  expect(dialog.getByText(removed.body)).toBeVisible()
  expect(screen.queryByText(/Amanda Lim/)).toBeNull()
  expect(dialog.queryByRole('link')).toBeNull()
  expect(dialog.queryByRole('button', { name: /undo|session|client|trainer/i })).toBeNull()
  await actor.click(dialog.getByRole('button', { name: 'Close message' }))
  expect(markRead).toHaveBeenCalledExactlyOnceWith(removed.id)
})

it('explains the purchase in the inbox and once in the opened message, with validity underneath', async () => {
  const purchase = { ...message, kind: 'client_created', status: undefined, actorId: 'admin', actorName: 'Jamie Tan',
    title: 'New client and package · Amanda Lim',
    body: '12 sessions · 90 days\n21/12/2026 – 20/03/2027\nAdded by Jamie Tan (Admin)\nPackage Trainer · Marcus Tan' }
  render(<MessagesPage user={{ id: 'owner', role: 'owner' }} messages={[purchase]} onMarkRead={vi.fn()} />)
  const sentence = 'Jamie Tan added Amanda Lim and assigned the 12-session package to Marcus Tan.'
  const button = screen.getByRole('button', { name: 'Open ' + purchase.title })
  expect(button).toHaveAccessibleDescription(sentence)
  expect(within(button).getByText(sentence)).toBeVisible()
  fireEvent.click(button)
  const detail = screen.getByRole('dialog', { name: purchase.title })
  expect(within(detail).getByText(sentence)).toBeVisible()
  expect(detail).toHaveTextContent('Validity · 21/12/2026 – 20/03/2027')
  expect(detail).not.toHaveTextContent('Added by')
})

it('centres every saved comparison including reassignment, exercise values and corrections', () => {
  const receipts = [
    ['session_transfer', 'Session reassigned', '28/12/2026 · 14:00–15:00\nMarcus Tan → Daniel Lee\nOpen → 28/12/2026 · 14:00–15:00', ['Marcus Tan', 'Daniel Lee', 'Open', '28/12/2026']],
    ['client_assignment', 'Trainer reassigned', 'Marcus Tan → Daniel Lee', ['Marcus Tan', 'Daniel Lee']],
    ['session_plan', 'Exercise plan updated', '1 → 3 exercises\nSquat · reps · 5 → 10', ['1', '3', '5', '10']],
    ['session_corrected', 'Attendance corrected', '28/12/2026 · 14:00–15:00', ['Late / No-show', 'Completed']],
    ['availability_update', 'Availability updated', 'Monday → Tuesday', ['Monday', 'Tuesday']],
  ]
  for (const [kind, title, body, expected] of receipts) {
    const row = { ...message, kind, title: title + ' · Amanda Lim', body, status: undefined, read: true, actorName: 'Chau' }
    const view = render(<MessagesPage user={{id:'owner',role:'owner'}} messages={[row]} onOpenRelated={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Open ' + row.title }))
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getAllByText('Before')).toHaveLength(expected.length / 2)
    expect(within(dialog).getAllByText('After')).toHaveLength(expected.length / 2)
    if (kind === 'session_transfer') {
      expect(dialog).toHaveTextContent('Chau reassigned Amanda Lim’s session to Daniel Lee and scheduled it.')
      expect([...dialog.querySelectorAll('.message-change>strong')].map(el => el.textContent)).toEqual(['Trainer', 'Date & time'])
      expect(dialog.textContent.match(/28\/12\/2026/g)).toHaveLength(1)
    }
    const values = dialog.querySelectorAll('.message-comparison strong')
    expected.forEach((text, index) => expect(values[index]).toHaveTextContent(text))
    view.unmount()
    history.replaceState({}, '', '/')
  }
})

it('starts each read before leaving Messages even when the first close is still pending', async () => {
  const pending = Promise.withResolvers()
  const mark = vi.fn().mockReturnValueOnce(pending.promise).mockResolvedValue(undefined)
  const messages = [message, { ...message, id: 'two', title: 'Second' }]
  const view = render(<MessagesPage user={{ id: 'owner', role: 'owner' }} messages={messages} onMarkRead={mark} />)
  for (const row of messages) {
    fireEvent.click(screen.getByRole('button', { name: 'Open ' + row.title }))
    const closed = new Promise(resolve => window.addEventListener('popstate', resolve, { once: true }))
    fireEvent.click(screen.getByRole('button', { name: 'Mark as Read' }))
    await act(async () => { await closed })
  }
  view.unmount()
  await act(async () => pending.resolve())
  expect(mark.mock.calls).toEqual([[message.id], ['two']])
})

it.each(['Undo', 'Renewal', 'Unread'])('retires a rejected %s review without issuing a read receipt', async kind => {
  const write = vi.fn().mockRejectedValue(Object.assign(new Error('Stale.'), { status: 409, code: 'state_conflict' }))
  const refresh = vi.fn().mockResolvedValue(true)
  const markRead = vi.fn()
  const item = kind === 'Renewal' ? { ...renewal, read: false } : {
    ...message, read: kind === 'Unread', kind: 'saved_edit',
    ...(kind === 'Undo' && { undo: { id: 'undo', status: 'available', kind: 'package_deletion', count: 1, expiresAt: new Date(Date.now() + 300000).toISOString() } }),
  }
  function Inbox() {
    const { runAction } = useNotifications()
    const submit = () => runAction(() => submitReviewed(write, refresh, 'message'))
    return <MessageInbox user={{ id: 'u-owner', role: 'owner' }} messages={[item]} clients={[renewalClient]}
      onUndo={submit} onDismissRenewal={submit} onMarkUnread={submit} onMarkRead={markRead} />
  }
  render(<ActionConfirmationProvider><Inbox /></ActionConfirmationProvider>)
  const click = name => act(async () => { fireEvent.click(screen.getByRole('button', { name })) })
  await click('Open ' + item.title)
  const closed = new Promise(resolve => window.addEventListener('popstate', resolve, { once: true }))
  if (kind === 'Unread') await click('Mark as Unread')
  else {
    await click(kind === 'Undo' ? 'Undo ' + item.title : 'Delete ' + item.title + ' from renewals')
    await click('Confirm')
  }
  await act(async () => { await closed })
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByRole('alert')).toHaveTextContent('The message changed and your edits weren’t saved — review the latest details before trying again.')
  expect(write).toHaveBeenCalledTimes(1)
  expect(refresh).toHaveBeenCalledTimes(1)
  expect(markRead).not.toHaveBeenCalled()
})

it('keeps a newer popup when a previous Mark as Unread is rejected', async () => {
  const pending = Promise.withResolvers()
  const markRead = vi.fn()
  const first = { ...message, read: true }
  render(<MessagesPage user={{ id: 'owner', role: 'owner' }} messages={[first, { ...message, id: 'two', title: 'Second' }]}
    onMarkUnread={() => pending.promise} onMarkRead={markRead} />)
  const user = userEvent.setup()
  const click = name => user.click(screen.getByRole('button', { name, exact: true }))
  await click('Open ' + first.title)
  await click('Mark as Unread')
  await click('Close message')
  await click('Open Second')
  await act(async () => pending.reject(Object.assign(new Error('Stale.'), { status: 409, code: 'state_conflict' })))
  expect(screen.getByRole('dialog', { name: 'Second' })).toBeVisible()
  expect(markRead).not.toHaveBeenCalled()
})

it.each(['Undo', 'Renewal', 'Read'])('applies a newer %s receipt in the open popup during the normal list refresh', async kind => {
  vi.useFakeTimers()
  try {
    const undo = { id: 'undo', status: 'available', kind: 'package_deletion', count: 1, expiresAt: new Date(Date.now() + 300000).toISOString() }
    let item = { ...message, version: 1, read: kind !== 'Read', kind: kind === 'Renewal' ? 'renewal' : 'saved_edit',
      ...(kind === 'Undo' && { undo }), ...(kind === 'Renewal' && { clientId: 'c', renewalStatus: 'active' }) }
    const readPage = vi.fn(async query => ({
      items: [query.subject ? { ...item, canDismissRenewal: true, renewalClientVersion: 3, relatedLinks: [] } : item],
      currentPage: 1, pageCount: 1, total: 1, unread: item.read ? 0 : 1, observedAt: Date.now(),
    }))
    const write = vi.fn()
    render(<ActionConfirmationProvider><MessagesPage user={{ id: 'owner', role: 'owner' }} messages={[]}
      readPage={readPage} onUndo={write} onDismissRenewal={write} onMarkRead={write} /></ActionConfirmationProvider>)
    await act(async () => {})
    const click = name => act(async () => { fireEvent.click(screen.getByRole('button', { name })) })
    await click('Open ' + item.title)
    if (kind !== 'Read') {
      await click(kind === 'Undo' ? 'Undo ' + item.title : 'Delete ' + item.title + ' from renewals')
      expect(screen.getByRole('button', { name: 'Confirm' })).toBeEnabled()
    } else expect(screen.getByRole('button', { name: 'Mark as Read' })).toBeEnabled()
    item = { ...item, version: 2, read: true, ...(kind === 'Undo' && { undo: { ...undo, status: 'undone' } }),
      ...(kind === 'Renewal' && { renewalStatus: 'renewed' }) }
    await act(() => vi.advanceTimersByTimeAsync(120000))
    expect(readPage.mock.calls.map(([q]) => q.subject)).toEqual([undefined, item.id, undefined])
    expect(screen.queryByRole('button', { name: 'Confirm' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Mark as Unread' })).toBeEnabled()
    if (kind !== 'Read') expect(screen.getByRole('dialog')).toHaveTextContent(kind === 'Undo' ? 'Undone' : 'Renewed')
    expect(write).not.toHaveBeenCalled()
  } finally { vi.useRealTimers() }
})

it('marks a second message read on close while Mark as Unread is pending on the first', async () => {
  const unread = Promise.withResolvers()
  const markUnread = vi.fn(() => unread.promise)
  const markRead = vi.fn().mockResolvedValue(undefined)
  const first = { ...message, id: 'one', title: 'First', read: true }
  const other = { ...message, id: 'two', title: 'Second' }
  const user = userEvent.setup()
  render(<MessagesPage user={{ id: 'owner', role: 'owner' }} messages={[first, other]} onMarkUnread={markUnread} onMarkRead={markRead} />)
  const click = name => user.click(screen.getByRole('button', { name, exact: true }))
  await click('Open First')
  await click('Mark as Unread')
  expect(markUnread).toHaveBeenCalledExactlyOnceWith(first.id)
  await click('Close message')
  await click('Open Second')
  expect(screen.getByRole('dialog', { name: 'Second' })).toBeVisible()
  expect(screen.getByRole('button', { name: 'Mark as Read' })).toBeEnabled()
  await click('Close message')
  await act(async () => unread.resolve())
  expect(markRead).toHaveBeenCalledExactlyOnceWith(other.id)
})

it.each([false, true])('ties an interrupted renewal to its version when the client changes before retry is %s', async changed => {
  const submit = vi.fn().mockRejectedValueOnce(Object.assign(new Error('Response interrupted.'), { commandPending: true }))
    .mockResolvedValue({ renewalStatus: 'removed' })
  const { rerender, props } = showRenewals({ clients: [{ ...renewalClient, version: 2 }], onDismissRenewal: submit })
  fireEvent.click(screen.getByRole('button', { name: 'Open ' + renewal.title }))
  const remove = await screen.findByRole('button', { name: 'Delete ' + renewal.title + ' from renewals' })
  const confirm = async () => {
    fireEvent.click(remove)
    const dialog = await screen.findByRole('dialog', { name: 'Delete renewal follow-up?' })
    await act(async () => fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm' })))
  }
  await confirm()
  expect(screen.getByRole('alert')).toHaveTextContent('Response interrupted.')
  if (changed) rerender(<ActionConfirmationProvider><MessageInbox {...props} clients={[{ ...renewalClient, version: 3 }]} /></ActionConfirmationProvider>)
  await confirm()
  expect(submit.mock.calls[0]).toEqual([renewal.id])
  expect(submit.mock.calls[1]).toEqual(changed ? [renewal.id] : [renewal.id, expect.objectContaining({ id: renewal.id }), { retryOnly: true }])
})

it('withdraws the Undo confirmation after a refreshed message shows the batch was restored', async () => {
  const onUndo = vi.fn()
  const row = { ...message, kind: 'saved_edit', undo: { id: 'undo', status: 'available', kind: 'package_deletion', count: 1, expiresAt: new Date(Date.now() + 60000).toISOString() } }
  const showRow = item => <ActionConfirmationProvider><MessageInbox messages={[item]} user={{ id: 'owner', role: 'owner' }} onUndo={onUndo} /></ActionConfirmationProvider>
  const view = render(showRow(row))
  fireEvent.click(screen.getByRole('button', { name: 'Open ' + row.title }))
  fireEvent.click(await screen.findByRole('button', { name: 'Undo ' + row.title }))
  expect(await screen.findByRole('button', { name: 'Confirm' })).toBeVisible()
  view.rerender(showRow({ ...row, undo: { ...row.undo, status: 'undone' } }))
  expect(screen.queryByRole('button', { name: 'Confirm' })).toBeNull()
  expect(screen.getByRole('dialog', { name: row.title })).toHaveTextContent('Undone')
  expect(screen.getByRole('alert')).toHaveTextContent('This change has already been undone.')
  expect(onUndo).not.toHaveBeenCalled()
})

it('withdraws a renewal confirmation when the reviewed client version changes', async () => {
  const { props, rerender } = showRenewals({ clients: [{ ...renewalClient, version: 2 }] })
  fireEvent.click(screen.getByRole('button', { name: 'Open ' + renewal.title }))
  fireEvent.click(await screen.findByRole('button', { name: 'Delete ' + renewal.title + ' from renewals' }))
  expect(await screen.findByRole('button', { name: 'Confirm' })).toBeVisible()
  rerender(<ActionConfirmationProvider><MessageInbox {...props} clients={[{ ...renewalClient, version: 3 }]} /></ActionConfirmationProvider>)
  expect(screen.queryByRole('button', { name: 'Confirm' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Delete ' + renewal.title + ' from renewals' })).toBeEnabled()
  expect(screen.getByRole('alert')).toHaveTextContent('The renewal follow-up changed before you confirmed deletion.')
  expect(props.onDismissRenewal).not.toHaveBeenCalled()
})

it.each(['renewed', 'removed', 'denied'])('explains a withdrawn renewal decision only for an actual change (%s)', async reason => {
  const initial = { ...renewal, canDismissRenewal: true, renewalClientVersion: 3 }
  const { props, rerender } = showRenewals({ messages: [initial] })
  fireEvent.click(screen.getByRole('button', { name: 'Open ' + renewal.title }))
  const remove = 'Delete ' + renewal.title + ' from renewals'
  fireEvent.click(await screen.findByRole('button', { name: remove }))
  expect(screen.getByRole('button', { name: 'Confirm' })).toBeEnabled()
  const updated = { ...initial, canDismissRenewal: false, renewalClientVersion: null, renewalStatus: reason === 'denied' ? 'active' : reason }
  rerender(<ActionConfirmationProvider><MessageInbox {...props} messages={[updated]} /></ActionConfirmationProvider>)
  expect(screen.queryByRole('button', { name: 'Confirm' })).toBeNull()
  expect(screen.queryByRole('button', { name: remove })).toBeNull()
  if (reason === 'denied') expect(screen.queryByRole('alert')).toBeNull()
  else expect(screen.getByRole('alert')).toHaveTextContent('The renewal follow-up changed before you confirmed deletion.')
  expect(props.onDismissRenewal).not.toHaveBeenCalled()
})
