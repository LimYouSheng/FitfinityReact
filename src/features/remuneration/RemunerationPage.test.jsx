import { createApiPortalAdapter } from '../../services/apiPortalAdapter.js'
import { createPortalServices } from '../../services/portalService.js'
import { jsonResponse, sessionInfo } from '../../test/api.js'
import { directoryId } from '../../test/directory.js'
import { PortalData } from '../../hooks/usePortalData.js'
import ApiRemunerationRoute from './ApiRemunerationRoute.jsx'
import { render } from '../../test/renderWithNotifications.jsx'
import { cycleTrainers, remunerationCycles, payCycle } from '../../app/remuneration.js'
import { afterEach, expect, it, vi } from 'vitest'
import { act, cleanup, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ActionConfirmationProvider } from '../../components/ActionConfirmationProvider.jsx'
import { EditGuardProvider } from '../../components/EditGuardProvider.jsx'
import { useNotifications } from '../../components/NotificationProvider.jsx'
import RemunerationPage from './RemunerationPage.jsx'
import { payFixture } from '../../test/fixtures/remuneration.js'
const owner = {id:'owner',role:'owner'}
function NotifiedRemuneration(props) {
  const { runAction } = useNotifications()
  const data = props.data, policy = data.settings
  const views = props.views ?? remunerationCycles(data, props.user, props.now).map(key => ({ key, cycle: payCycle(key, policy.remuneration), trainers: cycleTrainers(data, key, props.user, props.now) }))
  return <RemunerationPage {...props} views={views} policy={policy} onApprove={(...args) => runAction(() => props.onApprove(...args), { message: 'Remuneration approved.' })} />
}
function pageFor(props) {
  return (<><ActionConfirmationProvider><EditGuardProvider><NotifiedRemuneration user={owner} data={payFixture()} cycleKey="2026-09" onNavigate={()=>{}} onOpenSession={()=>{}} {...props}/></EditGuardProvider></ActionConfirmationProvider></>)
}
function show(props) { return render(pageFor(props)) }
afterEach(cleanup)
it.each([false, true])('pauses only Confirm while rechecking the current pay decision (batch %s)', async batch => {
  const data = payFixture()
  data.sessions[0].date = '2020-08-20'
  const cycleKey = '2020-09'
  const cycle = payCycle(cycleKey, data.settings.remuneration)
  const record = cycleTrainers(data, cycleKey, owner).find(item => item.trainerId === 't1')
  const gate = Promise.withResolvers()
  const detail = vi.fn().mockResolvedValue(record)
  const approve = vi.fn()
  const services = {
    readPayDetail: async () => ({ items: [await detail()] }),
    readPayPage: async () => ({ cycle, items: [await detail()], currentPage: 1, pageCount: 1 }),
    remunerationService: { detail, approve, approveAll: approve },
  }
  const surface = serverAt => <ActionConfirmationProvider>
    <PortalData value={{ snapshot: { user: owner, serverAt, sessionGeneration: 1, policy: data.settings, capabilities: { readCaching: true } }, services }}>
      <ApiRemunerationRoute cycleKey={cycleKey} trainerId={batch ? undefined : record.trainerId} onNavigate={vi.fn()} onOpenSession={vi.fn()} />
    </PortalData>
  </ActionConfirmationProvider>
  const view = render(surface(0))
  await userEvent.click(await screen.findByRole('button', { name: 'Show remuneration amounts' }))
  await userEvent.click(screen.getByRole('button', { name: batch ? 'Approve All' : 'Approve Remuneration' }))
  const confirm = await screen.findByRole('button', { name: 'Confirm' })
  expect(confirm).toBeEnabled()
  detail.mockReturnValueOnce(gate.promise)
  await act(async () => view.rerender(surface(1)))
  expect(confirm).toBeVisible()
  expect(confirm).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Cancel' })).toBeEnabled()
  await act(async () => gate.resolve(record))
  expect(confirm).toBeEnabled()
  expect(approve).not.toHaveBeenCalled()
  expect(detail).toHaveBeenCalledTimes(batch ? 3 : 2)
})

it.each(['first', 'complete', 'both'])('resumes Approve All after reconnecting the failed %s cycle read', async failed => {
  const data = payFixture()
  data.sessions[0].date = '2020-08-20'
  const cycle = payCycle('2020-09', data.settings.remuneration)
  const pending = cycleTrainers(data, cycle.key, owner).find(item => item.trainerId === 't1')
  const approved = Array.from({ length: 10 }, (_, index) => ({
    ...pending, trainerId: directoryId(index + 1), trainerName: 'Trainer ' + (index + 1), status: 'Approved',
  }))
  let interrupted = false
  const readPayPage = vi.fn(async ({ complete }) => {
    if (interrupted && (failed === 'both' || failed === (complete ? 'complete' : 'first'))) {
      throw Object.assign(new Error('Temporarily unavailable'), { status: 503 })
    }
    return { cycle, items: complete ? [...approved, pending] : approved, currentPage: 1, pageCount: complete ? 1 : 2 }
  })
  const detail = vi.fn().mockResolvedValue(pending)
  const approveAll = vi.fn()
  const services = { readPayPage, remunerationService: { detail, approveAll } }
  const surface = serverAt => <ActionConfirmationProvider>
    <PortalData value={{ snapshot: { user: owner, serverAt, sessionGeneration: 1, policy: data.settings, capabilities: { readCaching: true } }, services }}>
      <ApiRemunerationRoute cycleKey={cycle.key} />
    </PortalData>
  </ActionConfirmationProvider>
  const view = render(surface(0))
  await userEvent.click(await screen.findByRole('button', { name: 'Show remuneration amounts' }))
  await userEvent.click(await screen.findByRole('button', { name: 'Approve All' }))
  const confirm = await screen.findByRole('button', { name: 'Confirm' })
  expect(confirm).toBeEnabled()
  interrupted = true
  await act(async () => view.rerender(surface(1)))
  expect(confirm).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Cancel' })).toBeEnabled()
  interrupted = false
  readPayPage.mockClear()
  await act(async () => { window.dispatchEvent(new Event('online')) })
  expect(confirm).toBeVisible()
  expect(confirm).toBeEnabled()
  const retried = readPayPage.mock.calls.map(([query]) => query.complete ? 'complete' : 'first')
  expect(retried.sort()).toEqual(failed === 'both' ? ['complete', 'first'] : [failed])
  expect(detail).toHaveBeenCalledOnce()
  expect(approveAll).not.toHaveBeenCalled()
})

it('uses the bounded cycle page and global totals without loading historical breakdowns', async () => {
  const data = payFixture()
  const records = cycleTrainers(data, '2026-09', owner)
  const readPayPage = vi.fn().mockImplementation(async query => ({
    cycle: payCycle('2026-09', data.settings.remuneration), isCurrent: false,
    items: query.complete ? records : records.slice(0, 1), currentPage: 1, pageCount: query.complete ? 1 : 2,
    totals: { sessions: 42, minutes: 2520, amountCents: 123400, anyReview: false },
  }))
  const list = vi.fn()
  const services = { readPayPage, remunerationService: { list } }
  render(<ActionConfirmationProvider><PortalData value={{ snapshot: { user: owner, policy: data.settings, sessionGeneration: 0, capabilities: { readCaching: true } }, services }}><ApiRemunerationRoute cycleKey="2026-09" onNavigate={vi.fn()} onOpenSession={vi.fn()} /></PortalData></ActionConfirmationProvider>)
  await userEvent.click(await screen.findByRole('button', { name: 'Ready 1 / 1' }))
  expect(screen.getByRole('table', { name: 'Trainer remuneration' })).toBeVisible()
  expect(readPayPage).toHaveBeenNthCalledWith(1, { cycle: '2026-09', page: 1 })
  expect(readPayPage).toHaveBeenNthCalledWith(2, { cycle: '2026-09', page: 1, complete: true })
  expect(list).not.toHaveBeenCalled()
  expect(document.querySelector('.remuneration-totals')).toHaveTextContent('42')
  expect(screen.queryByText(/Page 1 of/)).not.toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Show remuneration amounts' }))
  expect(document.querySelector('.remuneration-totals')).toHaveTextContent('1,234.00')
  vi.useFakeTimers()
  try {
    await act(async () => { await vi.advanceTimersByTimeAsync(11 * 60 * 1000) })
    expect(readPayPage).toHaveBeenCalledTimes(2)
  } finally { vi.useRealTimers() }
})
it.each([undefined, '2026-09'])('keeps the financial scaffold on a cold operational read failure (%s)', async cycleKey => {
  const readPayPage = vi.fn().mockRejectedValue(Object.assign(new Error('Temporarily unavailable'), { status: 503 }))
  render(<PortalData value={{ snapshot: { user: owner, policy: payFixture().settings, sessionGeneration: 0, capabilities: { readCaching: true } }, services: { readPayPage } }}><ApiRemunerationRoute cycleKey={cycleKey} onNavigate={vi.fn()} onOpenSession={vi.fn()} /></PortalData>)
  await act(async () => {})
  expect(screen.queryByText('No pay cycles available.')).not.toBeInTheDocument()
  expect(screen.queryByText('This remuneration record is unavailable for your account.')).not.toBeInTheDocument()
  expect(screen.getByText(cycleKey ? 'Loading pay cycle dates…' : 'Loading pay cycle…')).toBeInTheDocument()
})
it('hides amounts until requested and scopes trainer rows and deep links to the signed-in trainer', async () => {
  const initial = show({user:{id:'trainer',role:'trainer',trainerId:'t1'}, views: [], loading: true, cycleKey: undefined})
  expect(screen.getByRole('heading', { name: 'Remuneration', exact: true })).toBeVisible()
  expect(screen.getByText('Pay cycle', { exact: true })).toBeVisible()
  expect(screen.getByText('Loading pay cycle…')).toBeInTheDocument()
  expect(screen.queryByText('No pay cycles available.')).not.toBeInTheDocument()
  initial.rerender(pageFor({user:{id:'trainer',role:'trainer',trainerId:'t1'}}))
  expect(screen.queryByRole('button',{name:'View remuneration for Marcus'})).not.toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Completed 1 / 1' }))
  expect(screen.getByLabelText('Cycle session breakdown')).toHaveTextContent('Amanda')
  expect(screen.queryByRole('table',{name:'Trainer remuneration'})).not.toBeInTheDocument()
  expect(document.querySelector('.page-head p')).toBeNull()
  expect(screen.getByRole('button',{name:'Show remuneration amounts'})).toHaveClass('remuneration-money-toggle')
  expect(screen.queryByRole('button',{name:'View remuneration for Rachel'})).not.toBeInTheDocument()
  expect(screen.queryByText(/80\.00/)).not.toBeInTheDocument()
  await userEvent.click(screen.getByRole('button',{name:'Show remuneration amounts'}))
  expect(screen.getAllByText(/80\.00/).length).toBeGreaterThan(0)
  cleanup()
  show({user:{id:'trainer',role:'trainer',trainerId:'t1'},trainerId:'t2'})
  expect(screen.getByText('This remuneration record is unavailable for your account.')).toBeVisible()
  expect(screen.queryByText('Rachel')).not.toBeInTheDocument()
})
it('shows a retryable error if the automatic total changes before approval', async () => {
  const approve = vi.fn().mockRejectedValue(new Error('Rates changed. Refresh and review.'))
  const db = payFixture(); db.sessions[0].date = '2020-08-20'
  show({data:db,cycleKey:'2020-09',trainerId:'t1',onApprove:approve})
  await userEvent.click(screen.getByRole('button',{name:'Show remuneration amounts'}))
  await userEvent.click(screen.getByRole('button',{name:'Approve Remuneration',exact:true}))
  const dialog = screen.getByRole('dialog',{name:'Approve trainer remuneration?'})
  expect(dialog).toHaveTextContent('Approve 1 completed session for')
  expect(approve).not.toHaveBeenCalled()
  await userEvent.click(within(dialog).getByRole('button',{name:'Confirm', description: 'Approve Remuneration',exact:true}))
  expect(await screen.findAllByRole('alert')).toHaveLength(1)
  expect(document.querySelector('.notification-error')).toHaveTextContent('Rates changed.')
  expect(screen.getByRole('button',{name:'Approve Remuneration',exact:true})).toBeEnabled()
})
it('requires visible amounts and confirmation before approving a closed reviewed cycle', async () => {
  // A historical fixture keeps this test independent of the machine date.
  const db = payFixture()
  db.sessions[0].date = '2020-08-20'
  const approve = vi.fn().mockResolvedValue(undefined)
  show({data:db,cycleKey:'2020-09',trainerId:'t1',onApprove:approve})
  await userEvent.click(screen.getByRole('button',{name:'Approve Remuneration',exact:true}))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(approve).not.toHaveBeenCalled()
  expect(screen.getByRole('status')).toHaveTextContent('Show amounts to review the total before approving.')
  expect(screen.getByRole('status').closest('.notification-info')).not.toBeNull()
  expect(document.querySelector('.remuneration-page')).not.toHaveTextContent('Show amounts to review the total before approving.')
  await userEvent.click(screen.getByRole('button',{name:'Show remuneration amounts'}))
  await userEvent.click(screen.getByRole('button',{name:'Approve Remuneration',exact:true}))
  const dialog = screen.getByRole('dialog',{name:'Approve trainer remuneration?'})
  expect(dialog).toHaveTextContent(/80\.00/)
  expect(approve).not.toHaveBeenCalled()
  await userEvent.click(within(dialog).getByRole('button',{name:'Confirm', description: 'Approve Remuneration',exact:true}))
  expect(approve).toHaveBeenCalledTimes(1)
  expect(await screen.findByRole('status')).toHaveTextContent('Remuneration approved.')
  expect(screen.getByRole('status').closest('.notification-success')).not.toBeNull()
  expect(document.querySelector('.remuneration-page [role="status"]')).toBeNull()
})
it('opens the paginated pay-cycle list before the owner trainer list and fixed trainer breakdown', async () => {
  const navigate = vi.fn()
  const data = payFixture()
  Object.assign(data.trainers[0], { status: 'active', awaitingFirstSignIn: true })
  show({ data, cycleKey: undefined, onNavigate: navigate })
  expect(screen.getByLabelText('Pay cycles')).toBeVisible()
  expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
  expect(screen.queryByRole('table', { name: 'Trainer remuneration' })).not.toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'View pay cycle 2026-09' }))
  expect(navigate).toHaveBeenCalledExactlyOnceWith('remuneration/2026-09')
  cleanup()
  show({ data, onNavigate: navigate })
  await userEvent.click(screen.getByRole('button', { name: 'Ready 1 / 1' }))
  const trainers = screen.getByRole('table', { name: 'Trainer remuneration' })
  expect(trainers).toBeVisible()
  expect(within(trainers).getByText('Ready')).toBeVisible()
  expect(within(trainers).queryByText('Pending')).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: 'View remuneration for Marcus' }))
  expect(navigate).toHaveBeenLastCalledWith('remuneration/2026-09/t1')
  cleanup()
  show({ data, trainerId: 't1' })
  expect(screen.queryByText('Pending')).toBeNull()
  expect(document.querySelector('.remuneration-section-head')).toHaveTextContent('Ready')
  expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
  expect(screen.getByText('16/08/2026 – 15/09/2026')).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Back to Pay Cycle' })).not.toBeInTheDocument()
})

it('lists the current cycle first, paginates history and excludes future bookings for both roles', async () => {
  const data = payFixture(), now = new Date('2026-09-09T04:00:00Z')
  data.sessions.push({ ...data.sessions[0], id: 'future', date: '2026-12-20', status: 'planned', acknowledgement: null })
  data.sessions.push(...Array.from({ length: 12 }, (_, index) => ({ ...data.sessions[0], id: `older-${index}`, date: new Date(Date.UTC(2026, 7 - index, 1)).toISOString().slice(0, 10) })))
  const keys = remunerationCycles(data, owner, now)
  for (const user of [owner, { id: 'trainer', role: 'trainer', trainerId: 't1' }]) {
    const views = keys.map((key, index) => ({ key, isCurrent: index === 0, cycle: payCycle(key, data.settings.remuneration), trainers: cycleTrainers(data, key, user, now) }))
    const navigate = vi.fn()
    show({ views, user, cycleKey: undefined, onNavigate: navigate })
    const list = screen.getByLabelText('Pay cycles')
    expect(list.querySelectorAll('article')).toHaveLength(10)
    expect(list.querySelector('article')).toHaveAttribute('data-cycle-key', '2026-09')
    expect(list.querySelector('article')).toHaveTextContent('Current')
    expect(within(list).getByText('Current').nextElementSibling).toBe(within(list).getByRole('button', { name: 'View pay cycle 2026-09' }))
    expect(screen.queryByRole('button', { name: 'View pay cycle 2027-01' })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Next', exact: true }))
    expect(list.querySelectorAll('article')).toHaveLength(3)
    expect(screen.queryByRole('button', { name: 'Show remuneration amounts' })).toBeNull()
    expect(list).not.toHaveTextContent(/Completed|Remuneration|••••|\$/)
    await userEvent.click(within(list).getAllByRole('button')[0])
    expect(navigate).toHaveBeenCalledExactlyOnceWith(`remuneration/${keys[10]}`)
    const filters = screen.getByRole('button', { name: 'List filters' })
    await userEvent.click(filters)
    const pick = (name, value) => userEvent.selectOptions(screen.getByLabelText(name), value)
    await pick('Year', '2025')
    expect(list.querySelectorAll('article')).toHaveLength(4)
    await pick('Month', 'September')
    await pick('Cycle status', 'Closed')
    expect(list.querySelectorAll('article')).toHaveLength(1)
    expect(list).toHaveTextContent('16/08/2025 – 15/09/2025')
    await userEvent.click(filters)
    expect(filters).toHaveTextContent('3 filters')
    await userEvent.click(filters)
    await pick('Cycle status', 'Current')
    expect(list).toHaveTextContent('No matching pay cycles.')
    await pick('Year', 'All years')
    expect(list).toHaveTextContent('16/08/2026 – 15/09/2026')
    cleanup()
    show({ views, user, cycleKey: '2026-09' })
    expect(document.querySelector('.remuneration-totals')).toHaveTextContent('Completed1 / 1Hours1.0')
    await userEvent.click(screen.getByRole('button', { name: user.role === 'trainer' ? 'Completed 1 / 1' : 'Ready 1 / 1' }))
    expect(Boolean(document.querySelector('.remuneration-session'))).toBe(user.role === 'trainer')
    cleanup()
    show({ views, user, cycleKey: '2027-01' })
    expect(screen.getByText('This remuneration record is unavailable for your account.')).toBeVisible()
    cleanup()
  }
})
it('shows the client, date, completion, amount and View Session in each compact row and opens that session', async () => {
  const open = vi.fn()
  const {container} = show({trainerId:'t1',onOpenSession:open})
  await userEvent.click(screen.getByRole('button', { name: 'Completed 1 / 1' }))
  const row = container.querySelector('.remuneration-session')
  expect(row).toHaveTextContent('Completed')
  expect(row).toHaveTextContent('Amanda')
  expect(row.querySelector('time')).toHaveTextContent('20/08/2026')
  expect(row.querySelector('dl')).toBeNull()
  expect(within(row).queryByRole('combobox')).not.toBeInTheDocument()
  expect(row).not.toHaveTextContent(/Client type|Duration|Acknowledgement|Rate band/)
  expect(row.querySelector('time')).toHaveTextContent('18:00')
  expect(within(row).getByRole('button', { name: /View Session .*18:00/ })).toBeVisible()
  expect(row.querySelector('.remuneration-session-rate')).toHaveTextContent('••••')
  await userEvent.click(screen.getByRole('button',{name:'Show remuneration amounts'}))
  expect(row.querySelector('.remuneration-session-rate')).toHaveTextContent('80.00')
  await userEvent.click(within(row).getByRole('button',{name:/View Session/}))
  expect(open).toHaveBeenCalledExactlyOnceWith('pay1')
})
it('keeps unfinished sessions first and enables immediate approval on completion', async () => {
  const db = payFixture()
  db.sessions.push({ ...db.sessions[0], id: 'missed-session', status: 'planned', acknowledgement: null })
  for (const user of [owner, { id: 'trainer', role: 'trainer', trainerId: 't1' }]) {
    show({ data: db, user, trainerId: 't1', now: new Date('2026-09-15T15:59:59Z') })
    expect(document.querySelector('.remuneration-section-head')).toHaveTextContent('Not ready')
    expect(screen.queryByText(/Approval opens after/)).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(document.querySelectorAll('.remuneration-session')).toHaveLength(0)
    await userEvent.click(screen.getByRole('button', { name: 'Not completed 1 / 2' }))
    await userEvent.click(screen.getByRole('button', { name: 'Completed 1 / 2' }))
    expect([...document.querySelectorAll('.remuneration-session')].map(row => row.dataset.sessionId)).toEqual(['missed-session', 'pay1'])
    if (user.role === 'owner') expect(screen.getByRole('button', { name: 'Approve Remuneration', exact: true })).toBeDisabled()
    cleanup()
    show({ data: db, user, trainerId: 't1', now: new Date('2026-09-15T16:00:00Z') })
    expect(document.querySelector('.remuneration-section-head')).toHaveTextContent('Not ready')
    expect(screen.getByRole('alert')).toHaveTextContent('1 session needs attention')
    if (user.role === 'owner') expect(screen.getByRole('button', { name: 'Approve Remuneration', exact: true })).toBeDisabled()
    else expect(screen.queryByRole('button', { name: 'Approve Remuneration', exact: true })).not.toBeInTheDocument()
    cleanup()
  }
  Object.assign(db.sessions[1], { status: 'completed', acknowledgement: { method: 'late_no_show', recordedAt: '2026-09-15T15:59:59Z' } })
  delete db.sessions[0].outcome
  delete db.sessions[1].outcome
  show({ data: db, trainerId: 't1', now: new Date('2026-09-15T15:59:59Z') })
  expect(document.querySelector('.remuneration-section-head')).toHaveTextContent('Ready')
  expect(document.querySelector('.remuneration-section-head .status-badge')).toHaveClass('remuneration-status')
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Approve Remuneration', exact: true })).toBeEnabled()
})
it('checks uncertain API approval with the original review without a second confirmation', async () => {
  const db = payFixture(); db.sessions[0].date = '2020-08-20'
  const approve = vi.fn().mockRejectedValueOnce(new Error('Lost response')).mockResolvedValueOnce(undefined)
  const props = { data: db, cycleKey: '2020-09', trainerId: 't1', onApprove: approve, apiApprovalRecovery: true }
  const rendered = show(props)
  await userEvent.click(screen.getByRole('button', { name: 'Show remuneration amounts' }))
  await userEvent.click(screen.getByRole('button', { name: 'Approve Remuneration', exact: true }))
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirm', description: 'Approve Remuneration', exact: true }))
  await screen.findByText('Lost response')
  expect(screen.queryByRole('button', { name: /Check|Retry|Resume/ })).toBeNull()
  const views = remunerationCycles(db, owner).map(key => ({ key, cycle: payCycle(key, db.settings.remuneration), trainers: cycleTrainers(db, key, owner).map(row => row.trainerId === 't1' ? { ...row, status: 'Approved', approvedAt: '2020-09-16T00:00:00Z' } : row) }))
  rendered.rerender(pageFor({ ...props, views }))
  await userEvent.click(await screen.findByRole('button', { name: 'Approve Remuneration', exact: true }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(approve).toHaveBeenCalledTimes(2)
  expect(approve.mock.calls[1]).toEqual([...approve.mock.calls[0], true])
})

it('keeps a confirmed approval disabled while its canonical refresh is unavailable', async () => {
  const db = payFixture(); db.sessions[0].date = '2020-08-20'
  const approve = vi.fn().mockResolvedValue(undefined)
  show({ data: db, cycleKey: '2020-09', trainerId: 't1', onApprove: approve, apiApprovalRecovery: true })
  await userEvent.click(screen.getByRole('button', { name: 'Show remuneration amounts' }))
  await userEvent.click(screen.getByRole('button', { name: 'Approve Remuneration', exact: true }))
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirm', description: 'Approve Remuneration', exact: true }))
  expect(approve).toHaveBeenCalledTimes(1)
  expect(document.querySelector('.remuneration-section-head')).toHaveTextContent('Approved')
  expect(screen.queryByRole('button', { name: 'Approve Remuneration', exact: true })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Check original remuneration approval' })).not.toBeInTheDocument()
})

it('retains pay values during transient refresh but clears denied or changed account scope', async () => {
  const data = payFixture()
  const row = { key: '2026-09', cycle: payCycle('2026-09', data.settings.remuneration), trainers: cycleTrainers(data, '2026-09', owner) }
  const list = vi.fn().mockResolvedValue([row])
  const services = { remunerationService: { list } }
  const node = (serverAt, sessionGeneration = 0) => <PortalData value={{ snapshot: { user: owner, policy: data.settings, serverAt, sessionGeneration }, services, refresh: vi.fn() }}><ApiRemunerationRoute onNavigate={vi.fn()} onOpenSession={vi.fn()} /></PortalData>
  const view = render(node('first'))
  const cycle = () => screen.queryByRole('button', { name: 'View pay cycle 2026-09' })
  expect(await screen.findByRole('button', { name: 'View pay cycle 2026-09' })).toBeVisible()
  let rejectRefresh
  list.mockImplementationOnce(() => new Promise((resolve, reject) => { rejectRefresh = reject }))
  view.rerender(node('refresh'))
  expect(cycle()).toBeVisible()
  await act(async () => rejectRefresh(new TypeError('Network unavailable')))
  expect(cycle()).toBeVisible()
  expect(screen.queryByText('Loading pay cycles…')).not.toBeInTheDocument()
  list.mockRejectedValueOnce(Object.assign(new Error('Access denied'), { status: 403 }))
  await act(async () => view.rerender(node('denied')))
  expect(cycle()).not.toBeInTheDocument()
  expect(screen.getByText('Loading pay cycle…')).toBeInTheDocument()
  await act(async () => view.rerender(node('restored')))
  expect(cycle()).toBeVisible()
  list.mockImplementationOnce(() => new Promise(() => {}))
  view.rerender(node('other-session', 1))
  expect(cycle()).not.toBeInTheDocument()
  expect(screen.getByRole('heading', { name: 'Remuneration', exact: true })).toBeVisible()
})

it('uses a warmed self summary for actual totals while its independently authorized lines load', async () => {
  const data = payFixture(), trainerId = data.trainers[0].id
  const readPayDetail = vi.fn(() => new Promise(() => {})), readPayPage = vi.fn()
  const observeRead = vi.fn(async ({ key, onChange }) => {
    if (key.startsWith('remuneration/')) onChange({ serverTime: Date.parse('2026-09-10T00:00:00Z'), retained: { validatedAt: Date.now(), value: { businessDate: '2026-09-10', cycle: { key: '2026-09' }, items: [{ trainerId }], totals: { sessions: 17, minutes: 1020, amountCents: 123400, anyReview: false } } } })
    return () => {}
  })
  const services = { readPayDetail, readPayPage, observeRead, remunerationService: {} }
  render(<PortalData value={{ snapshot: { user: { id: 'self', role: 'trainer', trainerId }, policy: data.settings, sessionGeneration: 0, capabilities: { readCaching: true } }, services }}><ApiRemunerationRoute cycleKey="2026-09" onNavigate={vi.fn()} onOpenSession={vi.fn()} /></PortalData>)
  expect(await screen.findByText('17.0')).toBeVisible()
  expect(document.querySelector('.remuneration-totals')).toHaveTextContent('17')
  expect(screen.getByRole('button', { name: 'Completed …' })).toBeDisabled()
  expect(readPayDetail).toHaveBeenCalledTimes(1)
  expect(readPayPage).not.toHaveBeenCalled()
})

it('reviews every ready trainer once and sends one confirmed batch with both revisions', async () => {
  const data = payFixture()
  data.sessions.push({ ...data.sessions[0], trainerId: 't2', id: 'pay2' })
  const onApproveAll = vi.fn().mockResolvedValue([])
  show({ data, onApproveAll, now: new Date('2026-09-10T00:00:00Z') })
  expect(screen.getByRole('button', { name: 'Ready 2 / 2' })).toHaveAttribute('aria-expanded', 'false')
  expect(screen.getByRole('button', { name: 'Not ready 0 / 2' })).toHaveAttribute('aria-expanded', 'false')
  await userEvent.click(screen.getByRole('button', { name: 'Show remuneration amounts' }))
  await userEvent.click(screen.getByRole('button', { name: 'Approve All' }))
  const dialog = screen.getByRole('dialog')
  expect(dialog).toHaveTextContent('Marcus')
  expect(dialog).toHaveTextContent('Rachel')
  expect(dialog).toHaveTextContent('160.00')
  expect(onApproveAll).not.toHaveBeenCalled()
  await userEvent.click(within(dialog).getByRole('button', { name: 'Confirm', description: 'Approve All' }))
  expect(onApproveAll).toHaveBeenCalledExactlyOnceWith({ cycle: '2026-09', reviews: { t1: { revision: expect.any(String) }, t2: { revision: expect.any(String) } } })
})

it('separates changed sessions from approved evidence without allowing a second approval', async () => {
  const data = payFixture()
  const [record] = cycleTrainers(data, '2026-09', owner, new Date('2026-09-16'))
  const current = { ...record, rows: [{ ...record.rows[0], clientName: 'Revised name' }] }
  const approved = { ...record, current, changed: true, status: 'Approved' }
  show({ trainerId: 't1', views: [{ key: record.cycle.key, cycle: record.cycle, trainers: [approved] }] })
  expect(screen.getByRole('alert')).toHaveTextContent('approved total stays fixed')
  const groups = screen.getAllByRole('button', { name: 'Completed 1 / 1' })
  await userEvent.click(groups[0])
  expect(screen.getByLabelText('Cycle session breakdown')).toHaveTextContent('Amanda')
  expect(screen.queryByText('Revised name')).toBeNull()
  await userEvent.click(groups[1])
  expect(screen.getByLabelText('Current session breakdown')).toHaveTextContent('Revised name')
  expect(screen.queryByRole('button', { name: 'Approve Remuneration' })).toBeNull()
})

it('holds the Trainer cycle list across foreground revalidation and retires it on denial', async () => {
  const data = payFixture()
  const row = { key: '2026-09', cycle: payCycle('2026-09', data.settings.remuneration), trainers: cycleTrainers(data, '2026-09', owner) }
  const refresh = Promise.withResolvers()
  const readPayPage = vi.fn().mockResolvedValueOnce({ items: [row], currentPage: 1, total: 1, pageCount: 1 }).mockReturnValueOnce(refresh.promise)
  const user = { id: 'trainer', role: 'trainer', trainerId: 't1' }
  const node = serverAt => <PortalData value={{ snapshot: { user, policy: data.settings, serverAt, sessionGeneration: 0, capabilities: { readCaching: true } }, services: { readPayPage } }}><ApiRemunerationRoute onNavigate={vi.fn()} onOpenSession={vi.fn()} /></PortalData>
  const view = render(node('opened'))
  const cycle = await screen.findByRole('button', { name: 'View pay cycle 2026-09' })
  view.rerender(node('resumed'))
  expect(readPayPage).toHaveBeenCalledTimes(2)
  expect(cycle).toBeVisible()
  expect(document.querySelector('.resource-loading-bar')).toBeNull()
  await act(async () => refresh.reject(Object.assign(new Error('Access denied'), { resourceDenied: true, status: 403 })))
  expect(cycle).not.toBeInTheDocument()
})

it('withholds a warm Current row during a Closed query and ignores late results', async () => {
  const data = payFixture()
  const row = { key: '2026-09', isCurrent: true, cycle: payCycle('2026-09', data.settings.remuneration) }
  const history = Promise.withResolvers(), closed = Promise.withResolvers()
  const readPayPage = vi.fn(query => query.status === 'closed' ? closed.promise : history.promise)
  const snapshot = { user: owner, policy: data.settings, sessionGeneration: 0, capabilities: { readCaching: true }, currentPayCycle: row.key, businessDate: '2026-09-01' }
  const peekRead = ({ key }) => key.includes('cycle=2026-09') ? { value: { ...row, businessDate: snapshot.businessDate }, validatedAt: Date.now() } : null
  render(<PortalData value={{ snapshot, services: { readPayPage, peekRead } }}><ApiRemunerationRoute /></PortalData>)
  const current = screen.getByRole('button', { name: 'View pay cycle 2026-09' })
  await userEvent.click(screen.getByRole('button', { name: 'List filters' }))
  await userEvent.selectOptions(screen.getByLabelText('Cycle status'), 'closed')
  expect(current).not.toBeInTheDocument()
  expect(screen.getByText('Loading pay cycle…')).toBeInTheDocument()
  await act(async () => closed.resolve({ items: [], years: ['2026'], total: 0, currentPage: 1, pageCount: 1 }))
  await act(async () => history.resolve({ items: [row], years: ['2026'], total: 1, currentPage: 1, pageCount: 1 }))
  expect(screen.getByText('No matching pay cycles.')).toBeVisible()
  expect(screen.queryByRole('button', { name: /View pay cycle/ })).toBeNull()
})

it('rechecks the cycle without approving when the reviewed amount changed', async () => {
  const data = payFixture()
  const cycle = payCycle('2026-09', data.settings.remuneration)
  const records = cycleTrainers(data, '2026-09', owner, new Date('2026-09-10T00:00:00Z'))
  const row = records.find(record => record.totalSessions > 0)
  const onApproveAll = vi.fn(), revalidatePage = vi.fn()
  const readDetail = vi.fn().mockResolvedValue({ ...row, amountCents: row.amountCents + 500 })
  show({ views: [{ key: '2026-09', cycle, trainers: [{ ...row, revision: undefined }] }], onApproveAll, readDetail, remote: { revalidatePage } })
  await userEvent.click(screen.getByRole('button', { name: 'Show remuneration amounts' }))
  await userEvent.click(screen.getByRole('button', { name: 'Approve All' }))
  expect(readDetail).toHaveBeenCalledOnce()
  expect(revalidatePage).toHaveBeenCalledOnce()
  expect(onApproveAll).not.toHaveBeenCalled()
  expect(screen.queryByRole('dialog')).toBeNull()
})

function payOverview() {
  const data = payFixture()
  const [record] = cycleTrainers(data, '2026-09', owner, new Date('2026-09-10T00:00:00Z'))
  const row = { ...record, revision: undefined }
  return { record, row, view: { cycle: record.cycle, key: '2026-09', trainers: [row] } }
}

it('opens the standard decision immediately, isolates the page, and ignores a cancelled late pay read after Hide', async () => {
  const { record, view } = payOverview()
  const held = Promise.withResolvers()
  const readDetail = vi.fn(() => held.promise), onApproveAll = vi.fn()
  show({ views: [view], readDetail, onApproveAll })
  await userEvent.click(screen.getByRole('button', { name: 'Show remuneration amounts' }))
  await userEvent.click(screen.getByRole('button', { name: 'Approve All' }))
  const dialog = screen.getByRole('dialog', { name: 'Approve all remuneration?' })
  const confirm = within(dialog).getByRole('button', { name: 'Confirm' })
  expect(confirm).toBeDisabled()
  expect(confirm.querySelector('.saving-spinner')).toBeVisible()
  expect(document.querySelectorAll('.saving-spinner')).toHaveLength(1)
  const hide = screen.getByRole('button', { name: 'Hide remuneration amounts' })
  expect(hide.closest('[inert]')).not.toBeNull()
  await userEvent.click(confirm)
  expect(onApproveAll).not.toHaveBeenCalled()
  await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
  await userEvent.click(hide)
  await act(async () => held.resolve(record))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(document.body).not.toHaveTextContent(/80\.00/)
  expect(onApproveAll).not.toHaveBeenCalled()
})

it('invalidates a changed review, verifies again and enables the next eligible batch on the same page', async () => {
  const { record, view, row } = payOverview()
  const revised = { ...row, amountCents: row.amountCents + 100 }
  const detail = { ...revised, revision: 'new-revision' }
  const readDetail = vi.fn().mockResolvedValueOnce(record).mockResolvedValueOnce(detail)
  const held = Promise.withResolvers()
  const onApproveAll = vi.fn(() => held.promise)
  const node = trainers => pageFor({ views: [{ ...view, trainers }], onApproveAll, readDetail })
  const screenView = render(node([row]))
  await userEvent.click(screen.getByRole('button', { name: 'Show remuneration amounts' }))
  await userEvent.click(screen.getByRole('button', { name: 'Approve All' }))
  expect(screen.getByRole('button', { name: 'Confirm' })).toBeEnabled()
  screenView.rerender(node([revised]))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByRole('alert')).toHaveTextContent('Review the updated pay details before approving.')
  expect(onApproveAll).not.toHaveBeenCalled()
  await userEvent.click(screen.getByRole('button', { name: 'Approve All' }))
  const confirm = screen.getByRole('button', { name: 'Confirm' })
  expect(screen.getByRole('dialog')).toHaveTextContent('81.00')
  expect(readDetail).toHaveBeenLastCalledWith({ cycle: view.key, trainerId: row.trainerId, fresh: true })
  await userEvent.click(confirm)
  expect(confirm).toBeDisabled()
  expect(confirm.querySelector('.saving-spinner')).toBeVisible()
  expect(document.querySelectorAll('.saving-spinner')).toHaveLength(1)
  expect(onApproveAll).toHaveBeenCalledExactlyOnceWith({ cycle: view.key, reviews: { [row.trainerId]: { revision: detail.revision } } })
  await act(async () => held.resolve([]))
  expect(screen.queryByRole('button', { name: 'Approve All' })).toBeNull()
  const approved = { ...revised, status: 'Approved' }
  screenView.rerender(node([approved]))
  screenView.rerender(node([approved, { ...row, trainerId: 't2', trainerName: 'Rachel' }]))
  expect(screen.getByRole('button', { name: 'Approve All' })).toBeEnabled()
})

it('closes failed pay preparation with one banner and lets the next tap check current amounts', async () => {
  const { record, view } = payOverview()
  const readDetail = vi.fn().mockRejectedValueOnce(new Error('Pay details are unavailable.')).mockResolvedValueOnce(record)
  const onApproveAll = vi.fn()
  show({ views: [view], readDetail, onApproveAll })
  await userEvent.click(screen.getByRole('button', { name: 'Show remuneration amounts' }))
  await userEvent.click(screen.getByRole('button', { name: 'Approve All' }))
  expect(screen.getByRole('alert')).toHaveTextContent('Pay details are unavailable.')
  expect(screen.queryByRole('dialog')).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: 'Approve All' }))
  expect(screen.getByRole('button', { name: 'Confirm' })).toBeEnabled()
  expect(onApproveAll).not.toHaveBeenCalled()
})

it('checks a reopened individual approval with the submitted revision until a background receipt retires it', async () => {
  const { record, view } = payOverview()
  const onApprove = vi.fn()
  const original = { cycle: view.key, trainerId: record.trainerId, revision: 'original-revision' }
  const node = recovery => pageFor({ views: [{ ...view, trainers: [{ ...record, status: 'Approved' }] }], trainerId: record.trainerId, recovery, apiApprovalRecovery: true, onApprove })
  const rendered = render(node(original))
  const approve = screen.getByRole('button', { name: 'Approve Remuneration' })
  expect(onApprove).not.toHaveBeenCalled()
  rendered.rerender(node(null))
  expect(approve).not.toBeInTheDocument()
  expect(onApprove).not.toHaveBeenCalled()
  rendered.unmount()
  render(node(original))
  await userEvent.click(screen.getByRole('button', { name: 'Approve Remuneration' }))
  expect(onApprove).toHaveBeenCalledExactlyOnceWith(view.key, record.trainerId, original.revision, true)
})

it('closes a refused individual approval before the fresh breakdown arrives', async () => {
  const { record, view } = payOverview()
  const next = Promise.withResolvers()
  const approve = vi.fn().mockRejectedValue({ status: 409, code: 'state_conflict', message: 'Review the new amount.' })
  const readPayDetail = vi.fn().mockResolvedValueOnce({ items: [record] }).mockReturnValueOnce(next.promise)
  const services = { readPayDetail, remunerationService: { approve } }
  const snapshot = { user: owner, policy: payFixture().settings, sessionGeneration: 0, capabilities: { readCaching: true } }
  render(<ActionConfirmationProvider><PortalData value={{ snapshot, services }}>
    <ApiRemunerationRoute cycleKey={view.key} trainerId={record.trainerId} />
  </PortalData></ActionConfirmationProvider>)
  await userEvent.click(await screen.findByRole('button', { name: 'Show remuneration amounts' }))
  const action = () => screen.getByRole('button', { name: 'Approve Remuneration' })
  await userEvent.click(action())
  await userEvent.click(screen.getByRole('button', { name: 'Confirm' }))
  expect(readPayDetail).toHaveBeenLastCalledWith({ cycle: view.key, trainerId: record.trainerId, revalidate: true })
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(document.querySelector('.saving-spinner')).toBeNull()
  expect(action()).toBeDisabled()
  expect(screen.getAllByRole('alert')).toHaveLength(1)
  await act(async () => next.resolve({ items: [{ ...record, revision: 'updated' }] }))
  expect(action()).toBeEnabled()
  expect(approve).toHaveBeenCalledOnce()
})

it.each([true, false])('keeps a fresh individual approval available after a stale recovered approval is rejected (cached %s)', async cached => {
  const { record, view } = payOverview()
  const stale = { cycle: view.key, trainerId: record.trainerId, revision: 'stale-revision' }
  const current = { ...record, revision: 'newer-revision' }
  const readPayDetail = vi.fn().mockResolvedValue({ items: [current] })
  const detail = vi.fn().mockResolvedValue(current)
  const approve = vi.fn().mockRejectedValueOnce({ status: 409, code: 'state_conflict', message: 'Review the new amount.' }).mockResolvedValue({})
  const services = { readPayDetail, peekRecovery: () => stale, remunerationService: { detail, approve } }
  const snapshot = { user: owner, policy: payFixture().settings, sessionGeneration: 0, capabilities: { readCaching: cached } }
  render(<ActionConfirmationProvider><PortalData value={{ snapshot, services, refresh: vi.fn().mockResolvedValue(snapshot) }}>
    <ApiRemunerationRoute cycleKey={view.key} trainerId={record.trainerId} />
  </PortalData></ActionConfirmationProvider>)
  await userEvent.click(await screen.findByRole('button', { name: 'Approve Remuneration' }))
  expect(approve).toHaveBeenCalledExactlyOnceWith({ ...stale, retryOnly: true })
  expect(screen.getByRole('button', { name: 'Approve Remuneration' })).toBeEnabled()
  const fresh = { cycle: view.key, trainerId: record.trainerId }
  if (cached) expect(readPayDetail).toHaveBeenLastCalledWith({ ...fresh, revalidate: true })
  else expect(detail).toHaveBeenLastCalledWith({ ...fresh, fresh: true })
  await userEvent.click(screen.getByRole('button', { name: 'Show remuneration amounts' }))
  await userEvent.click(screen.getByRole('button', { name: 'Approve Remuneration' }))
  expect(approve).toHaveBeenCalledOnce()
  await userEvent.click(screen.getByRole('button', { name: 'Confirm' }))
  expect(approve).toHaveBeenLastCalledWith({ ...fresh, revision: current.revision })
})

it('requires a fresh confirmation for a newly eligible batch after a reopened batch settles', async () => {
  const { record, row, view } = payOverview()
  const original = { cycle: view.key, reviews: { t2: { revision: 'original-revision' } } }
  const onApproveAll = vi.fn(), readDetail = vi.fn().mockResolvedValue(record)
  const node = recovery => pageFor({ recovery, views: [{ ...view, trainers: [{ ...row, trainerId: 't2', status: 'Approved' }, row] }], onApproveAll, readDetail })
  const rendered = render(node(original))
  expect(onApproveAll).not.toHaveBeenCalled()
  rendered.rerender(node(null))
  await userEvent.click(screen.getByRole('button', { name: 'Show remuneration amounts' }))
  await userEvent.click(screen.getByRole('button', { name: 'Approve All' }))
  expect(onApproveAll).not.toHaveBeenCalled()
  expect(screen.getByRole('button', { name: 'Confirm' })).toBeEnabled()
  rendered.unmount()
  render(node(original))
  await userEvent.click(screen.getByRole('button', { name: 'Approve All' }))
  expect(onApproveAll).toHaveBeenCalledExactlyOnceWith({ ...original, retryOnly: true })
})

it('retires an open individual confirmation when the visible revision changes before Confirm', async () => {
  const { record, view } = payOverview()
  const onApprove = vi.fn()
  const node = row => pageFor({ views: [{ ...view, trainers: [row] }], trainerId: row.trainerId, onApprove })
  const rendered = render(node(record))
  await userEvent.click(screen.getByRole('button', { name: 'Show remuneration amounts' }))
  await userEvent.click(screen.getByRole('button', { name: 'Approve Remuneration' }))
  expect(screen.getByRole('dialog')).toBeVisible()
  const latest = { ...record, revision: 'updated', amountCents: record.amountCents + 500 }
  rendered.rerender(node(latest))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByRole('alert')).toHaveTextContent('Review the updated pay details before approving.')
  expect(onApprove).not.toHaveBeenCalled()
  await userEvent.click(screen.getByRole('button', { name: 'Hide remuneration amounts' }))
  await userEvent.click(screen.getByRole('button', { name: 'Approve Remuneration' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: 'Show remuneration amounts' }))
  await userEvent.click(screen.getByRole('button', { name: 'Approve Remuneration' }))
  await userEvent.click(screen.getByRole('button', { name: 'Confirm' }))
  expect(onApprove).toHaveBeenCalledExactlyOnceWith(view.key, record.trainerId, latest.revision)
})

it('refreshes the uncached batch when a fresh breakdown disagrees, then requires another explicit decision', async () => {
  const { record, view } = payOverview()
  const updated = { ...record, revision: 'newer-revision', amountCents: record.amountCents + 500 }
  const list = vi.fn().mockResolvedValueOnce([{ ...view, trainers: [record] }]).mockResolvedValue([{ ...view, trainers: [updated] }])
  const detail = vi.fn().mockResolvedValue(updated)
  const approveAll = vi.fn().mockResolvedValue([])
  const services = { remunerationService: { list, detail, approveAll } }
  const snapshot = { user: owner, policy: payFixture().settings, sessionGeneration: 0, capabilities: { readCaching: false } }
  render(<ActionConfirmationProvider><PortalData value={{ snapshot, services, refresh: vi.fn().mockResolvedValue(snapshot) }}>
    <ApiRemunerationRoute cycleKey={view.key} />
  </PortalData></ActionConfirmationProvider>)
  await screen.findByRole('button', { name: 'Approve All' })
  await userEvent.click(screen.getByRole('button', { name: 'Show remuneration amounts' }))
  await userEvent.click(screen.getByRole('button', { name: 'Approve All' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(approveAll).not.toHaveBeenCalled()
  expect(list).toHaveBeenCalledTimes(2)
  await userEvent.click(screen.getByRole('button', { name: 'Approve All' }))
  await userEvent.click(screen.getByRole('button', { name: 'Confirm' }))
  expect(approveAll).toHaveBeenCalledExactlyOnceWith({ cycle: view.key, reviews: { [updated.trainerId]: { revision: updated.revision } } })
})

it('reopens Approve All before the cancelled response returns and uses only the newer reviewed revision', async () => {
  const { record, view } = payOverview()
  const trainerId = directoryId(80)
  const report = revision => jsonResponse({ ...record, trainerId, revision: revision.repeat(64), changed: false,
    current: null, approvedBy: null, approvedAt: null,
    rows: [{ ...record.rows[0], sessionId: directoryId(82), clientId: directoryId(83), source: revision.repeat(64) }] })
  const held = Promise.withResolvers()
  const detail = vi.fn().mockReturnValueOnce(held.promise).mockResolvedValueOnce(report('b'))
  const fetchImpl = vi.fn(async url => {
    if (url.endsWith('/me')) return jsonResponse(sessionInfo())
    if (url.endsWith(`/api/remuneration/${view.key}/${trainerId}`)) return detail()
    throw new Error('Unexpected request')
  })
  const { remunerationService } = createPortalServices(createApiPortalAdapter({ fetchImpl }))
  const onApproveAll = vi.fn()
  show({ views: [{ ...view, trainers: [{ ...view.trainers[0], trainerId }] }], readDetail: remunerationService.detail, onApproveAll })
  const button = name => screen.getByRole('button', { name })
  await userEvent.click(button('Show remuneration amounts'))
  await userEvent.click(button('Approve All'))
  await waitFor(() => expect(detail).toHaveBeenCalledOnce())
  expect(button('Confirm')).toBeDisabled()
  await userEvent.click(button('Cancel'))
  await userEvent.click(button('Approve All'))
  await waitFor(() => expect(button('Confirm')).toBeEnabled())
  expect(detail).toHaveBeenCalledTimes(2)
  await act(async () => held.resolve(report('a')))
  expect(onApproveAll).not.toHaveBeenCalled()
  await userEvent.click(button('Confirm'))
  expect(onApproveAll).toHaveBeenCalledExactlyOnceWith({ cycle: view.key, reviews: { [trainerId]: { revision: 'b'.repeat(64) } } })
})
