import { render } from '../../test/renderWithNotifications.jsx'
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
    expect(heading.nextElementSibling).toHaveTextContent('1 new')
    expect(heading.parentElement).toHaveClass('heading-with-status')
    if(target==='time')await user.click(container.querySelector('time'))
    if(target==='status')await user.click(screen.getByText('Pending',{exact:true}))
    if(target==='row')await user.click(container.querySelector('article'))
    if(target==='title'){
      screen.getByRole('button',{name:'Open Availability request',exact:true}).focus()
      await user.keyboard('{Enter}')
    }
    expect(await screen.findByRole('dialog',{name:message.title})).toBeVisible()
    expect(markRead).toHaveBeenCalledExactlyOnceWith(message.id)
    expect(history.state.fitfinityDepth).toBe(1)
    cleanup()
  }
})
it('coalesces repeated clicks while marking the message read into one dialog and history entry',async()=>{
  let finish
  const markRead=vi.fn(()=>new Promise(resolve=>{finish=resolve}))
  const {container}=show(markRead)
  fireEvent.click(container.querySelector('time'))
  expect(screen.getByRole('dialog',{name:message.title})).toHaveTextContent(message.body)
  expect(screen.getByRole('button',{name:'Mark as Unread'})).toBeDisabled()
  fireEvent.click(within(container.querySelector('article')).getByText('Pending',{exact:true}))
  expect(markRead).toHaveBeenCalledTimes(1)
  await act(async()=>finish())
  expect(screen.getAllByRole('dialog',{name:message.title})).toHaveLength(1)
  expect(history.state.fitfinityDepth).toBe(1)
})
it.each(['unmount', 'category'])('does not open a delayed message after a %s navigation', async change => {
  let finish
  const view = show(() => new Promise(resolve => { finish = resolve }))
  fireEvent.click(screen.getByRole('button', { name: 'Open Availability request', exact: true }))
  expect(screen.getByRole('dialog')).toBeVisible()
  if (change === 'unmount') view.unmount()
  history.pushState({ fitfinityDepth: 2 }, '', '/#/messages/renewals')
  act(() => window.dispatchEvent(new PopStateEvent('popstate')))
  await act(async () => finish())
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(history.state).toEqual({ fitfinityDepth: 2 })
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
  const back = vi.spyOn(history, 'back').mockImplementation(() => {})
  render(<MessagesPage user={{id:'owner',role:'owner'}} messages={[{...message,read:true}]} onMarkUnread={markUnread} />)
  fireEvent.click(screen.getByRole('button', {name:'Mark as Unread',exact:true}))
  fireEvent.click(screen.getByRole('button', {name:'Marking',exact:true}))
  expect(markUnread).toHaveBeenCalledExactlyOnceWith(message.id)
  expect(screen.getByRole('dialog')).toBeVisible()
  await act(async () => finish())
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(back).toHaveBeenCalledTimes(1)
  back.mockRestore()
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
  fireEvent.change(screen.getByLabelText('Message category'), { target: { value: 'renewals' } })
  expect(screen.getByLabelText('Message list').querySelectorAll('article')).toHaveLength(10)
  await user.click(screen.getByRole('button', { name: 'Next', exact: true }))
  expect(screen.getByLabelText('Message list').querySelectorAll('article')).toHaveLength(2)
  fireEvent.change(screen.getByLabelText('Message category'), { target: { value: 'sessions' } })
  expect(screen.getByRole('button', { name: 'Open Morning session' })).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Previous', exact: true })).not.toBeInTheDocument()
  await user.type(screen.getByLabelText('Search messages'), 'Renewal')
  expect(screen.getByText('No messages match these filters.')).toBeVisible()
  fireEvent.change(screen.getByLabelText('Message category'), { target: { value: 'renewals' } })
  expect(screen.getByLabelText('Message list').querySelectorAll('article')).toHaveLength(10)
  expect(markRead).not.toHaveBeenCalled()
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
    expect(row.querySelector('time, .message-approval-status')).toBeNull()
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
  expect(await screen.findByRole('alert')).toHaveTextContent('Read state unavailable')
  expect(screen.getByRole('dialog')).toHaveTextContent(message.body)
  act(() => {
    history.replaceState({}, '', '/')
    window.dispatchEvent(new PopStateEvent('popstate'))
  })
  openRenewal.focus()
  await user.keyboard('{Enter}')
  const dialog = await screen.findByRole('dialog', { name: records[0].title, exact: true })
  expect(dialog).toBeVisible()
  expect(within(dialog).getByRole('heading', { name: records[0].title })).toBeVisible()
  expect(within(dialog).getByText(message.body)).toBeVisible()
  expect(dialog.querySelector('.message-detail-meta')).toHaveTextContent('2026')
  expect(markRead).toHaveBeenCalledTimes(2)
  expect(history.state.fitfinityDepth).toBe(1)
  act(() => {
    history.replaceState({}, '', '/')
    window.dispatchEvent(new PopStateEvent('popstate'))
  })
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  await user.click(within(list).getByRole('button', { name: `Open ${records[0].title}`, exact: true }))
  expect(await screen.findByRole('dialog', { name: records[0].title, exact: true })).toBeVisible()
  expect(markRead).toHaveBeenCalledTimes(3)
  rerender(<MessageInbox embedded category="renewals" user={trainer} messages={records.map(item => ({ ...item, read: true }))} />)
  expect(within(list).getByRole('button', { name: `Open ${records[0].title}`, exact: true }).closest('article')).toHaveClass('read')
  expect(screen.getByRole('status', { name: 'Total renewal follow-ups' }).querySelector('.renewal-count')).toHaveTextContent(/^5$/)
  rerender(<MessageInbox embedded category="renewals" user={trainer} messages={[]} />)
  expect(screen.getByRole('status', { name: 'Total renewal follow-ups' }).querySelector('.renewal-count')).toHaveTextContent(/^0$/)
  expect(screen.getByText('No renewal messages.')).toBeVisible()
})

it('uses the shared styled dropdown for category filtering', async () => {
  render(<MessagesPage user={{ id: 'owner', role: 'owner' }} messages={[message, { ...message, id: 'renewal', kind: 'renewal', title: 'Client renewal' }]} />)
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
  await act(async () => fireEvent.click(confirm.getByRole('button', { name: 'Delete', exact: true })))
  expect(popup.getByRole('button', { name: `Delete ${renewal.title} from renewals` })).toBeDisabled()
  await act(async () => finish({ renewalStatus: 'removed' }))
  expect(props.onDismissRenewal).toHaveBeenCalledExactlyOnceWith(renewal.id)
  expect(screen.queryByRole('dialog', { name: renewal.title })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: `Open ${renewal.title}` })).not.toBeInTheDocument()
  expect(back).toHaveBeenCalledTimes(1); back.mockRestore()
})
it('renewal cleanup keeps a failed removal retryable and hides only after confirmed success', async () => {
  const onDismissRenewal = vi.fn().mockRejectedValueOnce(new Error('Storage full')).mockResolvedValueOnce({ renewalStatus: 'removed' })
  showRenewals({ onDismissRenewal })
  fireEvent.click(screen.getByRole('button', { name: `Open ${renewal.title}` }))
  await screen.findByRole('dialog', { name: renewal.title })
  for (let attempt = 0; attempt < 2; attempt++) {
    fireEvent.click(screen.getByRole('button', { name: `Delete ${renewal.title} from renewals` }))
    const confirm = within(await screen.findByRole('dialog', { name: 'Delete renewal follow-up?' }))
    await act(async () => fireEvent.click(confirm.getByRole('button', { name: 'Delete', exact: true })))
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
  expect(props.onMarkRead).toHaveBeenCalledExactlyOnceWith(item.id)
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
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Delete renewal follow-up?' })).getByRole('button', { name: 'Delete', exact: true }))
    const error = await screen.findByRole('alert')
    fireEvent.click(error)
    expect(screen.getAllByRole('dialog', { name: renewal.title, exact: true })).toHaveLength(1)
    expect(props.onMarkRead).toHaveBeenCalledExactlyOnceWith(renewal.id)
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
    expect(onMarkRead).toHaveBeenCalledExactlyOnceWith(item.id); expect(onUndo).not.toHaveBeenCalled()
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
  await act(async () => fireEvent.click(confirm.getByRole('button', { name: 'Delete', exact: true })))
  expect(onDismiss).not.toHaveBeenCalled()
})

it('marks only checked messages and leaves newly surfaced rows unchecked', async () => {
  const markRead = vi.fn().mockResolvedValue(undefined)
  const records = Array.from({ length: 12 }, (_, index) => ({ ...message, id: `bulk-${index}`, title: `Bulk ${index}` }))
  const props = { user: { id: 'owner', role: 'owner' }, messages: records, onMarkRead: markRead }
  const { rerender } = render(<MessagesPage {...props} />)
  const selected = screen.getAllByRole('checkbox').slice(1, 3)
  const titles = selected.map(input => input.getAttribute('aria-label').slice('Select '.length))
  for (const input of selected) await userEvent.click(input)
  expect(markRead).not.toHaveBeenCalled()
  await userEvent.click(screen.getByRole('button', { name: 'Mark selected as read' }))
  expect(markRead.mock.calls.map(([id]) => id).sort()).toEqual(records.filter(row => titles.includes(row.title)).map(row => row.id).sort())
  rerender(<MessagesPage {...props} messages={records.map(row => ({ ...row, read: titles.includes(row.title) }))} />)
  for (const checkbox of screen.getAllByRole('checkbox')) expect(checkbox).not.toBeChecked()
  expect(screen.getByRole('button', { name: 'Mark selected as read' })).toBeDisabled()
})

it('stops on a failed bulk write and retains only unfinished selections for retry', async () => {
  const markRead = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('Read status unavailable'))
  render(<MessagesPage user={{ id: 'owner', role: 'owner' }} messages={[message, { ...message, id: 'second', title: 'Second message' }, { ...message, id: 'third', title: 'Third message' }]} onMarkRead={markRead} />)
  await userEvent.click(screen.getByRole('checkbox', { name: 'Select all messages on this page' }))
  await userEvent.click(screen.getByRole('button', { name: 'Mark selected as read' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('1 of 3 messages updated. Read status unavailable')
  expect(markRead).toHaveBeenCalledTimes(2)
  expect(screen.getAllByRole('checkbox').filter(input => input.checked)).toHaveLength(2)
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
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
    expect(screen.getByText('1 new')).toBeVisible()
    expect(auth.pendingEmailChange).not.toHaveBeenCalled()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Open Email change requested' })))
    expect(onMarkRead).toHaveBeenCalledWith(notice.id, notice)
    expect(auth.pendingEmailChange).not.toHaveBeenCalled()
    expect(screen.queryByRole('region', { name: 'Email verification' })).toBeNull()
    expect(screen.getByRole('dialog')).toHaveTextContent('Pending')
    expect(auth.sendEmailCode).not.toHaveBeenCalled()
  } finally {
    visibility.mockRestore()
    vi.useRealTimers()
    history.replaceState({}, '', '/')
  }
})
