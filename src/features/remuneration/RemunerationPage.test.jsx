import { PortalData } from '../../hooks/usePortalData.js'
import ApiRemunerationRoute from './ApiRemunerationRoute.jsx'
import { render } from '../../test/renderWithNotifications.jsx'
import { cycleTrainers, remunerationCycles, payCycle } from '../../app/remuneration.js'
import { afterEach, expect, it, vi } from 'vitest'
import { act, cleanup, screen, within } from '@testing-library/react'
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
it('uses the bounded cycle page and global totals without loading historical breakdowns', async () => {
  const data = payFixture()
  const records = cycleTrainers(data, '2026-09', owner)
  const readPayPage = vi.fn().mockResolvedValue({
    cycle: payCycle('2026-09', data.settings.remuneration), isCurrent: false,
    items: records.slice(0, 1), currentPage: 1, pageCount: 2,
    totals: { sessions: 42, minutes: 2520, amountCents: 123400, anyReview: false },
  })
  const list = vi.fn()
  const services = { readPayPage, remunerationService: { list } }
  render(<PortalData value={{ snapshot: { user: owner, policy: data.settings, sessionGeneration: 0, capabilities: { readCaching: true } }, services }}><ApiRemunerationRoute cycleKey="2026-09" onNavigate={vi.fn()} onOpenSession={vi.fn()} /></PortalData>)
  expect(await screen.findByRole('table', { name: 'Trainer remuneration' })).toBeVisible()
  expect(readPayPage).toHaveBeenCalledExactlyOnceWith({ cycle: '2026-09', page: 1 })
  expect(list).not.toHaveBeenCalled()
  expect(document.querySelector('.remuneration-totals')).toHaveTextContent('42')
  expect(screen.getByText('Page 1 of 2')).toBeVisible()
  await userEvent.click(screen.getByRole('button', { name: 'Show remuneration amounts' }))
  expect(document.querySelector('.remuneration-totals')).toHaveTextContent('1,234.00')
  vi.useFakeTimers()
  try {
    await act(async () => { await vi.advanceTimersByTimeAsync(11 * 60 * 1000) })
    expect(readPayPage).toHaveBeenCalledTimes(1)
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
  expect(approve).not.toHaveBeenCalled()
  await userEvent.click(within(dialog).getByRole('button',{name:'Approve Remuneration',exact:true}))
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
  await userEvent.click(within(dialog).getByRole('button',{name:'Approve Remuneration',exact:true}))
  expect(approve).toHaveBeenCalledTimes(1)
  expect(await screen.findByRole('status')).toHaveTextContent('Remuneration approved.')
  expect(screen.getByRole('status').closest('.notification-success')).not.toBeNull()
  expect(document.querySelector('.remuneration-page [role="status"]')).toBeNull()
})
it('opens the paginated pay-cycle list before the owner trainer list and fixed trainer breakdown', async () => {
  const navigate = vi.fn()
  show({ cycleKey: undefined, onNavigate: navigate })
  expect(screen.getByLabelText('Pay cycles')).toBeVisible()
  expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
  expect(screen.queryByRole('table', { name: 'Trainer remuneration' })).not.toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'View pay cycle 2026-09' }))
  expect(navigate).toHaveBeenCalledExactlyOnceWith('remuneration/2026-09')
  cleanup()
  show({ onNavigate: navigate })
  expect(screen.getByRole('table', { name: 'Trainer remuneration' })).toBeVisible()
  await userEvent.click(screen.getByRole('button', { name: 'View remuneration for Marcus' }))
  expect(navigate).toHaveBeenLastCalledWith('remuneration/2026-09/t1')
  cleanup()
  show({ trainerId: 't1' })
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
    await userEvent.click(within(list).getAllByRole('button')[0])
    expect(navigate).toHaveBeenCalledExactlyOnceWith(`remuneration/${keys[10]}`)
    cleanup()
    show({ views, user, cycleKey: '2026-09' })
    expect(document.querySelector('.remuneration-totals')).toHaveTextContent('Completed sessions1')
    expect(Boolean(document.querySelector('.remuneration-session'))).toBe(user.role === 'trainer')
    cleanup()
    show({ views, user, cycleKey: '2027-01' })
    expect(screen.getByText('This remuneration record is unavailable for your account.')).toBeVisible()
    cleanup()
  }
})
it('shows only the client, date, amount and View Session in each compact row and opens that session', async () => {
  const open = vi.fn()
  const {container} = show({trainerId:'t1',onOpenSession:open})
  const row = container.querySelector('.remuneration-session')
  expect(row).toHaveTextContent('Amanda')
  expect(row.querySelector('time')).toHaveTextContent('20/08/2026')
  expect(row.querySelector('dl')).toBeNull()
  expect(within(row).queryByRole('combobox')).not.toBeInTheDocument()
  expect(row).not.toHaveTextContent(/Client type|Duration|Acknowledgement|18:00|Rate band/)
  expect(row.querySelector('.remuneration-session-rate')).toHaveTextContent('••••')
  await userEvent.click(screen.getByRole('button',{name:'Show remuneration amounts'}))
  expect(row.querySelector('.remuneration-session-rate')).toHaveTextContent('80.00')
  await userEvent.click(within(row).getByRole('button',{name:/View Session/}))
  expect(open).toHaveBeenCalledExactlyOnceWith('pay1')
})
it('shows In progress before cycle close and Pending review until every session is acknowledged', () => {
  const db = payFixture()
  db.sessions.push({ ...db.sessions[0], id: 'missed-session', status: 'planned', acknowledgement: null })
  for (const user of [owner, { id: 'trainer', role: 'trainer', trainerId: 't1' }]) {
    show({ data: db, user, trainerId: 't1', now: new Date('2026-09-15T15:59:59Z') })
    expect(document.querySelector('.remuneration-section-head')).toHaveTextContent('In progress')
    expect(screen.queryByText(/Approval opens after/)).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(document.querySelectorAll('.remuneration-session')).toHaveLength(2)
    if (user.role === 'owner') expect(screen.getByRole('button', { name: 'Approve Remuneration', exact: true })).toBeDisabled()
    cleanup()
    show({ data: db, user, trainerId: 't1', now: new Date('2026-09-15T16:00:00Z') })
    expect(document.querySelector('.remuneration-section-head')).toHaveTextContent('Pending review')
    expect(screen.getByRole('alert')).toHaveTextContent('1 session(s) need attention')
    if (user.role === 'owner') expect(screen.getByRole('button', { name: 'Approve Remuneration', exact: true })).toBeDisabled()
    else expect(screen.queryByRole('button', { name: 'Approve Remuneration', exact: true })).not.toBeInTheDocument()
    cleanup()
  }
  Object.assign(db.sessions[1], { status: 'completed', acknowledgement: { method: 'late_no_show', recordedAt: '2026-09-15T15:59:59Z' } })
  delete db.sessions[0].outcome
  delete db.sessions[1].outcome
  show({ data: db, trainerId: 't1', now: new Date('2026-09-15T16:00:00Z') })
  expect(document.querySelector('.remuneration-section-head')).toHaveTextContent('Pending approval')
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
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Approve Remuneration', exact: true }))
  await screen.findByRole('button', { name: 'Check original remuneration approval', exact: true })
  const views = remunerationCycles(db, owner).map(key => ({ key, cycle: payCycle(key, db.settings.remuneration), trainers: cycleTrainers(db, key, owner).map(row => row.trainerId === 't1' ? { ...row, status: 'Approved', approvedAt: '2020-09-16T00:00:00Z' } : row) }))
  rendered.rerender(pageFor({ ...props, views }))
  await userEvent.click(await screen.findByRole('button', { name: 'Check original remuneration approval', exact: true }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(approve).toHaveBeenCalledTimes(2)
  expect(approve.mock.calls[1]).toEqual(approve.mock.calls[0])
})

it('keeps a confirmed approval disabled while its canonical refresh is unavailable', async () => {
  const db = payFixture(); db.sessions[0].date = '2020-08-20'
  const approve = vi.fn().mockResolvedValue(undefined)
  show({ data: db, cycleKey: '2020-09', trainerId: 't1', onApprove: approve, apiApprovalRecovery: true })
  await userEvent.click(screen.getByRole('button', { name: 'Show remuneration amounts' }))
  await userEvent.click(screen.getByRole('button', { name: 'Approve Remuneration', exact: true }))
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Approve Remuneration', exact: true }))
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
  expect(screen.getByText('Loading client…')).toBeInTheDocument()
  expect(readPayDetail).toHaveBeenCalledTimes(1)
  expect(readPayPage).not.toHaveBeenCalled()
})
