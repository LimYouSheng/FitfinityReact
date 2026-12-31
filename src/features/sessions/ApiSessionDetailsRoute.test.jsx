import { PORTAL_FAILURE_REPORTED } from '../../components/NotificationProvider.jsx'
import { render } from '../../test/renderWithNotifications.jsx'
import { afterEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { PortalData } from '../../hooks/usePortalData.js'
import { ActionConfirmationProvider } from '../../components/ActionConfirmationProvider.jsx'
import { EditGuardProvider } from '../../components/EditGuardProvider.jsx'
import { jsonResponse, sessionInfo, staff } from '../../test/api.js'
import { createConfiguredPortalServices } from '../../services/defaultPortalServices.js'
import { drawSignature } from '../../test/drawSignature.js'
import { sessionDetailData } from '../../test/sessionReads.js'
import { directoryId } from '../../test/directory.js'
import { sessionAcknowledgementCommands } from '../../services/apiSessionAcknowledgements.js'
import { sessionDetail } from '../../services/apiSessionReads.js'
import ApiSessionDetailsRoute from './ApiSessionDetailsRoute.jsx'
import ApiSessionEntry from './ApiSessionEntry.jsx'
import * as recording from './liveRecording.js'
import * as exerciseVideo from './exerciseVideo.js'
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks() })
function show(services, patch = {}, onChangeSaved) {
  const snapshot = { user: staff, policy: { timeZone: 'Asia/Singapore' }, sessionGeneration: 0, serverAt: '2026-10-13T06:00:00Z', data: { clients: [], trainers: [], messages: [] }, ...patch }
  const node = selectedSession => <PortalData.Provider value={{ snapshot, services, refresh: services.refresh ?? (async () => snapshot), today: '2026-10-13' }}><ActionConfirmationProvider><EditGuardProvider>{patch.conditional ? <ApiSessionEntry id={selectedSession.id} onChangeSaved={onChangeSaved} navigate={services.navigate ?? vi.fn()} openClient={services.openClient ?? vi.fn()} /> : <ApiSessionDetailsRoute onChangeSaved={onChangeSaved} selectedSession={selectedSession} navigate={vi.fn()} openClient={services.openClient ?? vi.fn()} />}</EditGuardProvider></ActionConfirmationProvider></PortalData.Provider>
  let selected = { id: directoryId(30), version: 1, ...patch.selectedSession }
  const rendered = render(node(selected))
  const select = next => { selected = next; rendered.rerender(node(selected)) }
  return { ...rendered, select, update: id => select({ id, version: 1 }), refresh: () => { snapshot.serverAt = new Date(Date.parse(snapshot.serverAt) + 1000).toISOString(); rendered.rerender(node(selected)) } }
}
it('shows stored plan/outcome evidence and keeps every unavailable mutation disabled', async () => {
  const services = { readSessionDetails: vi.fn().mockResolvedValue(sessionDetail(sessionDetailData(), directoryId(30), staff)) }
  show(services)
  expect(await screen.findByText('Stored instruction')).toBeVisible()
  expect(screen.getByText('Stored outcome')).toBeVisible()
  expect(screen.getByText('Stored client summary')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Postpone', exact: true })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Export Summary', exact: true })).toBeDisabled()
  for (const button of screen.queryAllByRole('button', { name: 'Edit', exact: true })) expect(button).toBeDisabled()
  expect(screen.queryByRole('button', { name: 'Client Sign', exact: true })).toBeNull()
})
it('opens the current cover profile directly and disables it on completion', async () => {
  const value = sessionDetail(sessionDetailData(), directoryId(30), staff)
  const services = { readSessionDetails: vi.fn().mockResolvedValue(value), openClient: vi.fn() }
  const user = { ...staff, role: 'trainer', trainerId: value.session.trainerId }
  const view = show(services, { user })
  await waitFor(() => expect(screen.getByRole('button', { name: 'View Client' })).toBeEnabled())
  fireEvent.click(screen.getByRole('button', { name: 'View Client' }))
  expect(services.openClient).toHaveBeenCalledWith(value.client.id)
  expect(screen.queryByRole('dialog', { name: 'Session Client' })).toBeNull()
  cleanup()
  services.readSessionDetails.mockResolvedValue({ ...value, session: { ...value.session, status: 'completed' } })
  show(services, { user })
  await screen.findByText('Stored instruction')
  expect(screen.getByRole('button', { name: 'View Client' })).toBeDisabled()
  expect(services.openClient).toHaveBeenCalledTimes(1)
  view.unmount()
})
it('ignores a late response for the previous session after navigation', async () => {
  let complete
  const first = new Promise(resolve => { complete = resolve })
  const next = sessionDetail(sessionDetailData(), directoryId(30), staff); next.session = { ...next.session, id: directoryId(31), clientSummary: 'Next session summary' }
  const services = { readSessionDetails: vi.fn().mockReturnValueOnce(first).mockResolvedValue(next) }
  const view = show(services); view.update(directoryId(31))
  expect(await screen.findByText('Next session summary')).toBeVisible()
  await act(async () => complete(sessionDetail(sessionDetailData(), directoryId(30), staff)))
  expect(screen.getByText('Next session summary')).toBeVisible()
  expect(screen.queryByText('Stored client summary')).toBeNull()
})

it('keeps the reviewed postponement dialog mounted through a background detail refresh', async () => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-10-13T06:00:00Z'))
  let complete
  const value = sessionDetail(sessionDetailData(), directoryId(30), staff)
  value.session = { ...value.session, date: '2026-10-20', status: 'scheduled' }
  const services = { readSessionDetails: vi.fn().mockResolvedValueOnce(value).mockImplementation(() => new Promise(resolve => { complete = resolve })),
    sessionService: { previewPostponement: vi.fn().mockResolvedValue({ expected: 'original-review', changes: [{ sessionId: value.session.id, before: { date: value.session.date, from: '10:00', to: '11:00' }, next: { scheduleState: 'open' } }] }) } }
  const view = show(services, { capabilities: { sessionPostponementWrites: true } })
  await waitFor(() => expect(screen.getByRole('button', { name: 'Postpone', exact: true })).toBeEnabled())
  fireEvent.click(screen.getByRole('button', { name: 'Postpone', exact: true }))
  const dialog = await screen.findByRole('dialog', { name: 'Postpone this session?', exact: true })
  view.refresh()
  expect(dialog).toBeInTheDocument()
  await act(async () => complete(value))
  expect(screen.getByRole('dialog', { name: 'Postpone this session?', exact: true })).toBe(dialog)
  expect(services.sessionService.previewPostponement).toHaveBeenCalledTimes(1)
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel', exact: true }))
  fireEvent.click(screen.getByRole('button', { name: 'Postpone', exact: true }))
  await screen.findByRole('dialog', { name: 'Postpone this session?', exact: true })
  expect(services.readSessionDetails).toHaveBeenCalledTimes(2)
})


it.each(['details', 'postpone', 'plan', 'previous', 'outcome', 'summary'])(
  'withdraws only an obsolete %s confirmation on return and retains any inline draft',
  async kind => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-10-13T06:00:00Z'))
    const data = sessionDetail(sessionDetailData(), directoryId(30), staff)
    data.session = { ...data.session, date: '2026-10-20', status: 'scheduled' }
    let live = data
    const write = vi.fn()
    const sessionService = {
      previousPlanFor: async () => ({ target: { version: live.session.version }, source: { date: '2026-01-01', items: data.session.exercisePlan } }),
      previewPostponement: async () => ({
        reviewed: { version: data.session.version }, expected: 'review',
        changes: [{ sessionId: data.session.id, before: data.session, next: { scheduleState: 'open' } }],
      }),
      saveExercisePlan: write, copyPreviousPlan: write, postpone: write, saveClientSummary: write, saveOutcome: write, updateDetails: write,
    }
    const readPortalView = vi.fn(async () => ({ data: live, scope: conditionalScope }))
    const view = show({ readPortalView, sessionService }, { conditional: true, capabilities: {
      sessionPlanWrites: true, sessionOutcomeWrites: true, sessionBookingWrites: true,
      sessionSummaryWrites: true, sessionPostponementWrites: true,
    } })
    await screen.findByText('Stored instruction')
    const click = name => fireEvent.click(screen.getByRole('button', { name }))
    const proposal = kind === 'details' ? '14:00' : 'My unsaved draft'
    let field
    if (kind === 'postpone') click('Postpone')
    else {
      const panel = { details: '.session-overview-panel', outcome: '.session-outcome-panel', summary: '.client-summary-panel' }[kind]
      if (panel) fireEvent.click(within(document.querySelector(panel)).getByRole('button', { name: 'Edit' }))
      else click('Edit exercise plan')
      const label = { details: 'Session start time', outcome: 'Personal notes', summary: 'Client-facing summary' }[kind]
      field = screen.getByLabelText(label ?? 'Exercise 1 weight')
      fireEvent.change(field, { target: { value: proposal } })
      if (kind === 'details') fireEvent.change(screen.getByLabelText('Session end time'), { target: { value: '15:00' } })
      click(kind === 'previous' ? 'Previous Plan' : 'Save')
    }
    let popup = await screen.findByRole('dialog')
    if (kind === 'previous') {
      fireEvent.click(within(popup).getByRole('button', { name: 'Cancel' }))
      expect(field).toHaveValue(proposal)
      await act(async () => click('Previous Plan'))
      popup = await screen.findByRole('dialog')
    }
    // An unchanged revision may resume. Renumbering on a newer revision
    // cannot silently authorise an edit against that later version.
    live = structuredClone(data)
    await act(async () => view.refresh())
    expect(screen.getByRole('dialog')).toBe(popup)
    expect(screen.queryByRole('alert')).toBeNull()
    live = structuredClone(live)
    live.session.version++
    live.session.sessionNumber = 7
    if (kind === 'outcome') live.session.outcome.trainerComments = 'Different notes'
    else if (kind === 'summary') live.session.clientSummary = 'New summary'
    else if (kind === 'details' || kind === 'postpone') live.session.to = '11:30'
    else live.session.exercisePlan[0].weight = '60'
    await act(async () => view.refresh())
    expect(screen.queryByRole('dialog')).toBeNull()
    const explanation = kind === 'postpone' ? 'The booking changed' : 'cancel your edit to see the latest details'
    expect(screen.getByRole('alert')).toHaveTextContent(explanation)
    if (field) expect(field).toHaveValue(proposal)
    if (kind === 'previous') {
      // Opening the preview again must not rebase the unsaved weight onto
      // the new version, even if the user never copies the previous plan.
      await act(async () => click('Previous Plan'))
      expect(screen.queryByRole('dialog')).toBeNull()
      click('Save')
      expect(screen.queryByRole('dialog')).toBeNull()
      expect(field).toHaveValue(proposal)
      expect(screen.getByRole('alert')).toHaveTextContent(explanation)
    }
    if (kind === 'postpone') expect(document.querySelector('.session-overview-panel')).toHaveTextContent('11:30')
    if (kind === 'summary') {
      click('Save')
      expect(screen.getByRole('alert')).toHaveTextContent('cancel your edit to see the latest details')
      expect(field).toHaveValue(proposal)
      // Dismiss the earlier conflict so a fresh warning from Cancel cannot
      // be mistaken for that same notification awaiting its normal timeout.
      click('Dismiss notification')
      await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
      await act(async () => click('Cancel'))
      expect(screen.getByText('New summary')).toBeVisible()
      expect(screen.queryByRole('alert')).toBeNull()
    }
    expect(write).not.toHaveBeenCalled()
  },
)

it('keeps one rejection banner when the latest booked time replaces a stale Postpone review', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-10-13T06:00:00Z'))
  const data = sessionDetail(sessionDetailData(), directoryId(30), staff)
  data.session = { ...data.session, date: '2026-10-20', from: '10:00', to: '11:00', status: 'scheduled' }
  const changed = { ...data, session: { ...data.session, version: data.session.version + 1, to: '11:30' } }
  const preview = value => ({ expected: 'review-' + value.session.version, changes: [{ sessionId: value.session.id, before: value.session, next: { scheduleState: 'open' } }] })
  const sessionService = {
    previewPostponement: vi.fn().mockResolvedValueOnce(preview(data)).mockResolvedValue(preview(changed)),
    postpone: vi.fn().mockRejectedValue(Object.assign(new Error('Booking changed.'), { status: 409, code: 'state_conflict' })),
  }
  const readPortalView = vi.fn().mockResolvedValueOnce({ data, scope: conditionalScope }).mockResolvedValue({ data: changed, scope: conditionalScope })
  show({ readPortalView, sessionService }, { conditional: true, capabilities: { sessionPostponementWrites: true } })
  const open = async () => {
    await waitFor(() => expect(screen.getByRole('button', { name: 'Postpone', exact: true })).toBeEnabled())
    fireEvent.click(screen.getByRole('button', { name: 'Postpone', exact: true }))
    return within(await screen.findByRole('dialog', { name: 'Postpone this session?' }))
  }
  const first = await open()
  await waitFor(() => expect(first.getByRole('button', { name: 'Confirm' })).toBeEnabled())
  await act(async () => fireEvent.click(first.getByRole('button', { name: 'Confirm' })))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(document.querySelector('.session-overview-panel')).toHaveTextContent('11:30')
  expect(screen.getByRole('alert')).toHaveTextContent('The session changed and your edits weren’t saved')
  expect((await open()).getByRole('table')).toHaveTextContent('11:30')
  expect(sessionService.postpone).toHaveBeenCalledTimes(1)
  expect(readPortalView).toHaveBeenCalledTimes(2)
})

async function beginTrainerChange(kind, setup, conditional = false) {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-10-13T06:00:00Z'))
  const value = sessionDetail(sessionDetailData(), directoryId(30), staff)
  value.session = { ...value.session, date: '2026-10-20', status: 'scheduled' }
  const replacement = { id: directoryId(99), name: 'Replacement', version: 1 }
  const services = setup(value, replacement)
  show(services, { conditional, user: { ...staff, role: 'trainer', trainerId: value.session.trainerId }, capabilities: { sessionChangeWrites: true } })
  const edit = () => within(document.querySelector('.session-overview-panel')).getByRole('button', { name: 'Edit', exact: true })
  await waitFor(() => expect(edit()).toBeEnabled())
  fireEvent.click(edit())
  const panel = within(document.querySelector('.session-overview-panel'))
  expect(panel.getByLabelText('Requested replacement trainer')).toBeEnabled()
  expect(panel.getByRole('button', { name: 'Save' })).toBeDisabled()
  if (kind === 'time') {
    fireEvent.change(panel.getByLabelText('Requested start time'), { target: { value: '12:00' } })
    fireEvent.change(panel.getByLabelText('Requested end time'), { target: { value: '13:00' } })
  }
  expect(services.reviewSessionChange).not.toHaveBeenCalled()
  if (kind === 'trainer') {
    fireEvent.keyDown(panel.getByLabelText('Requested replacement trainer'), { key: 'ArrowDown' })
    fireEvent.click(await within(screen.getByRole('listbox')).findByRole('option', { name: replacement.name }))
    expect(services.reviewSessionChange.mock.calls[0][0].kind).toBe('trainer')
  }
  fireEvent.click(panel.getByRole('button', { name: 'Save' }))
  const confirmation = await screen.findByRole('dialog', { name: kind === 'time' ? 'Change session time?' : 'Change session trainer?', exact: true })
  return { panel, services, confirmation }
}

it('refreshes the manager booking review after the selected trainer was rejected', async () => {
  const value = sessionDetail(sessionDetailData(), directoryId(30), staff)
  value.session = { ...value.session, date: '2026-10-20', status: 'scheduled' }
  const replacement = { id: directoryId(99), name: 'Replacement', version: 1 }
  const updateDetails = vi.fn().mockRejectedValueOnce(Object.assign(new Error('Booking changed.'), { status: 409, code: 'state_conflict' }))
    .mockResolvedValue({})
  let version = 0
  const services = {
    readSessionDetails: vi.fn().mockResolvedValue(value),
    reviewSessionBooking: vi.fn(async () => ({ reviewed: { trainers: [replacement], expected: ++version } })),
    sessionService: { updateDetails },
  }
  show(services, { capabilities: { sessionBookingWrites: true } })
  await screen.findByText('Stored client summary')
  const panel = within(document.querySelector('.session-overview-panel'))
  fireEvent.click(panel.getByRole('button', { name: 'Edit' }))
  fireEvent.keyDown(panel.getByLabelText('Session trainer'), { key: 'ArrowDown' })
  fireEvent.click(await within(screen.getByRole('listbox')).findByRole('option', { name: replacement.name }))
  const submit = async () => {
    fireEvent.click(panel.getByRole('button', { name: 'Save' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm' }))
  }
  await submit()
  expect(await screen.findByRole('alert')).toHaveTextContent('The session changed and your edits weren’t saved')
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(updateDetails).toHaveBeenCalledOnce()
  await submit()
  await waitFor(() => expect(updateDetails).toHaveBeenCalledTimes(2))
  expect(updateDetails.mock.calls.map(([input]) => [input.reviewed.expected, input.patch.trainerId])).toEqual([[1, replacement.id], [2, replacement.id]])
})

it('keeps the chosen trainer but takes a new review after definitive rejection', async () => {
  let version = 0
  const save = vi.fn().mockRejectedValueOnce(Object.assign(new Error('Booking changed.'), { status: 409, code: 'state_conflict' }))
    .mockResolvedValue({ outcome: 'applied' })
  const { panel, services, confirmation } = await beginTrainerChange('trainer', (value, replacement) => ({
    readSessionDetails: vi.fn().mockResolvedValue(value),
    reviewSessionChange: vi.fn(async ({ kind }) => ({ reviewed: { kind, expected: ++version, trainers: [replacement] } })),
    sessionService: { requestTrainerChange: save },
  }))
  fireEvent.click(within(confirmation).getByRole('button', { name: 'Confirm' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('The session changed and your edits weren’t saved')
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(save).toHaveBeenCalledOnce()
  expect(services.readSessionDetails).toHaveBeenLastCalledWith({ id: directoryId(30), revalidate: true })
  fireEvent.click(panel.getByRole('button', { name: 'Save' }))
  const second = await screen.findByRole('dialog', { name: 'Change session trainer?' })
  fireEvent.click(within(second).getByRole('button', { name: 'Confirm' }))
  await screen.findByText('Session updated.')
  expect(save.mock.calls.map(([input]) => [input.reviewed.expected, input.replacementTrainerId])).toEqual([[1, directoryId(99)], [2, directoryId(99)]])
})

it.each(['time', 'trainer'])('revalidates the booked time on Cancel after the assigned Trainer’s rejected %s change', async kind => {
  const save = vi.fn().mockRejectedValue(Object.assign(new Error('Booking changed.'), { status: 409, code: 'state_conflict' }))
  const { panel, services, confirmation } = await beginTrainerChange(kind, (value, replacement) => {
    const moved = { ...value, session: { ...value.session, version: value.session.version + 1, to: '11:30' } }
    return {
      readPortalView: vi.fn().mockResolvedValueOnce({ data: value, scope: conditionalScope })
        .mockResolvedValue({ data: moved, scope: conditionalScope }),
      reviewSessionChange: vi.fn().mockResolvedValue({ reviewed: { kind, trainers: [replacement] } }),
      sessionService: { requestTimeChange: save, requestTrainerChange: save },
    }
  }, true)
  fireEvent.click(within(confirmation).getByRole('button', { name: 'Confirm' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('The session changed and your edits weren’t saved')
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(services.readPortalView).toHaveBeenCalledTimes(2)
  await act(async () => fireEvent.click(panel.getByRole('button', { name: 'Cancel' })))
  expect(services.readPortalView).toHaveBeenCalledTimes(3)
  expect(services.readPortalView).toHaveBeenLastCalledWith({ view: 'session', subject: directoryId(30), revalidate: true })
  expect(document.querySelector('.session-overview-panel')).toHaveTextContent('11:30')
  expect(save).toHaveBeenCalledOnce()
})

it.each(['time', 'trainer'])('keeps the reviewed %s intent frozen after an uncertain response', async kind => {
  const save = vi.fn().mockRejectedValueOnce(new Error('Lost committed response')).mockResolvedValue({ outcome: 'applied' })
  const { panel, services, confirmation } = await beginTrainerChange(kind, (value, replacement) => ({
    readSessionDetails: vi.fn().mockResolvedValue(value),
    reviewSessionChange: vi.fn(async input => ({ reviewed: { kind: input.kind, trainers: [replacement] }, uncertain: false })),
    sessionService: { requestTimeChange: save, requestTrainerChange: save },
  }))
  fireEvent.click(within(confirmation).getByRole('button', { name: 'Confirm', description: 'Save Changes', exact: true }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Lost committed response')
  expect(panel.getByLabelText(kind === 'time' ? 'Requested start time' : 'Requested replacement trainer')).toBeDisabled()
  fireEvent.click(panel.getByRole('button', { name: 'Cancel' }))
  fireEvent.click(panel.getByRole('button', { name: 'Edit' }))
  expect(panel.getByLabelText(kind === 'time' ? 'Requested start time' : 'Requested replacement trainer')).toBeDisabled()
  expect(save).toHaveBeenCalledOnce()
  // Receipt recovery must remain possible even after the originally reviewed start passes.
  vi.setSystemTime(new Date('2026-10-21T06:00:00Z'))
  fireEvent.click(panel.getByRole('button', { name: 'Save', exact: true }))
  await screen.findByText('Session updated.')
  expect(save).toHaveBeenCalledTimes(2)
  expect(save.mock.calls[0]).toEqual(save.mock.calls[1])
  expect(save.mock.calls[0][0].reviewed.kind).toBe(kind)
  expect(services.reviewSessionChange).toHaveBeenCalledTimes(1)
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByRole('button', { name: 'Export Summary', exact: true })).toBeDisabled()
})

it.each(['time', 'trainer'])('keeps the %s change editable and asks again when the account check fails before any POST', async kind => {
  let offline = false
  const writes = []
  const { panel, services, confirmation } = await beginTrainerChange(kind, (value, replacement) => {
    const { id, version, date, trainerId } = value.session
    const review = { id, version, kind, outcome: 'applied', expected: 'a'.repeat(64),
      session: { id, version, date, trainerId, sessionNumber: 1, scheduleState: 'booked', startsAt: '10:00', endsAt: '11:00', slotId: directoryId(3) },
      clientId: directoryId(7), clientVersion: 1, purchaseId: directoryId(4), purchaseVersion: 1,
      trainers: [{ id: trainerId, version: 1, name: 'Trainer' }, replacement] }
    const fetchImpl = async (url, { method }) => {
      const path = new URL(url).pathname
      if (path === '/me') return offline
        ? jsonResponse({ error: { code: 'service_unavailable', message: 'Account unavailable.', requestId: 'test' } }, 503)
        : jsonResponse({ ...sessionInfo(), user: { ...staff, role: 'trainer', trainerId } })
      if (path.endsWith('/change-review')) return jsonResponse(review)
      if (method === 'POST') writes.push(path)
      throw new Error('Unexpected ' + path)
    }
    const api = createConfiguredPortalServices({ mode: 'api', fetchImpl }).forSession(0)
    return { ...api, readSessionDetails: vi.fn().mockResolvedValue(value), reviewSessionChange: vi.fn(api.reviewSessionChange) }
  })
  offline = true
  fireEvent.click(within(confirmation).getByRole('button', { name: 'Confirm' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Account unavailable.')
  expect(services.peekRecovery({ resource: 'update' })).toBe(false)
  expect(panel.getByLabelText(kind === 'time' ? 'Requested start time' : 'Requested replacement trainer')).toBeEnabled()
  offline = false
  fireEvent.click(panel.getByRole('button', { name: 'Save' }))
  expect(await screen.findByRole('dialog', { name: kind === 'time' ? 'Change session time?' : 'Change session trainer?' })).toBeVisible()
  expect(writes).toHaveLength(0)
})

it.each(['completed', 'cancelled'])('Trainer request and plan capabilities never unlock a %s session', async status => {
  const value = sessionDetail(sessionDetailData(), directoryId(30), staff)
  value.session = { ...value.session, status }
  const services = { readSessionDetails: vi.fn().mockResolvedValue(value) }
  show(services, { user: { ...staff, role: 'trainer', trainerId: value.session.trainerId }, capabilities: { sessionChangeWrites: true, sessionPlanWrites: true } })
  await screen.findByText('Session Overview')
  expect(within(document.querySelector('.session-overview-panel')).getByRole('button', { name: 'Edit', exact: true })).toBeDisabled()
  expect(screen.queryByRole('button', { name: 'Edit exercise plan', exact: true })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Change Date & Time', exact: true })).toBeNull()
})

it('offers every active exercise from the API snapshot when editing the plan', async () => {
  const value = sessionDetail(sessionDetailData(), directoryId(30), staff)
  const services = { readSessionDetails: vi.fn().mockResolvedValue(value),
    reviewSessionPlan: vi.fn().mockResolvedValue({ reviewed: {}, draft: value.session.exercisePlan, uncertain: false }) }
  const exerciseLibrary = [
    { id: 'one', name: 'Coach row', category: 'Upper Body', status: 'active' },
    { id: 'two', name: 'Retired carry', category: 'Full Body', status: 'inactive' },
    { id: 'three', name: 'Loaded march', category: 'Full Body', status: 'active' },
  ]
  show(services, { capabilities: { sessionPlanWrites: true }, data: { clients: [], trainers: [], exerciseLibrary } })
  fireEvent.click(await screen.findByRole('button', { name: 'Edit exercise plan' }))
  const picker = await screen.findByRole('combobox', { name: 'Exercise 1 name' })
  fireEvent.click(picker)
  const choices = within(screen.getByLabelText('Exercise 1 choices'))
  expect(choices.getAllByRole('button').map(button => button.textContent)).toEqual(['Custom Exercise', 'Coach row', 'Loaded march'])
  fireEvent.click(choices.getByRole('button', { name: 'Loaded march' }))
  expect(picker).toHaveTextContent('Loaded march')
})

it('plan-only capability freezes an uncertain save and keeps media/outcome/acknowledgement unavailable', async () => {
  const value = sessionDetail(sessionDetailData(), directoryId(30), staff)
  const reviewed = { sessionId: value.session.id, version: value.session.version, expected: 'a'.repeat(64), items: value.session.exercisePlan }
  const save = vi.fn().mockRejectedValueOnce(new Error('Lost plan response')).mockResolvedValue({})
  const services = { readSessionDetails: vi.fn().mockResolvedValue(value), reviewSessionPlan: vi.fn().mockResolvedValue({ reviewed, draft: reviewed.items, uncertain: false }), sessionService: { saveExercisePlan: save } }
  show(services, { capabilities: { sessionPlanWrites: true } })
  fireEvent.click(await screen.findByRole('button', { name: 'Edit exercise plan', exact: true }))
  const weight = await screen.findByLabelText('Exercise 1 weight', { exact: true })
  fireEvent.change(weight, { target: { value: '20 kg' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save', exact: true }))
  const dialog = await screen.findByRole('dialog', { name: 'Save exercise plan?', exact: true })
  expect(dialog).not.toHaveTextContent('Videos can be filmed')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm', description: 'Save Plan', exact: true }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Lost plan response')
  expect(weight).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  fireEvent.click(screen.getByRole('button', { name: 'Edit exercise plan' }))
  expect(screen.getByLabelText('Exercise 1 weight')).toHaveValue('20 kg')
  expect(screen.getByLabelText('Exercise 1 weight')).toBeDisabled()
  expect(save).toHaveBeenCalledOnce()
  expect(screen.getByRole('button', { name: 'Add Exercise', exact: true })).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: 'Save', exact: true }))
  await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(2))
  expect(save.mock.calls[0][0]).not.toHaveProperty('retryOnly')
  expect(save.mock.calls[1]).toEqual([{ ...save.mock.calls[0][0], retryOnly: true }])
  expect(services.reviewSessionPlan).toHaveBeenCalledTimes(1)
  await screen.findByText('Stored instruction')
  expect(screen.queryByRole('button', { name: /Manage video/ })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Client Sign', exact: true })).toBeNull()
  expect(screen.getByRole('button', { name: 'Export Summary', exact: true })).toBeDisabled()
})

it('recovers an uncertain outcome with its original review and the same Save button', async () => {
  const value = sessionDetail(sessionDetailData(), directoryId(30), staff)
  const draft = { trainerComments: 'Measured', exerciseResults: [{ id: 'unmeasured', name: 'Unmeasured squat', loadKg: 20, reps: 8, sets: 3 }] }
  const reviewed = { expected: 'original-outcome', rows: [{ id: 'unmeasured', name: 'Unmeasured squat', loadKg: null, reps: null, sets: null }] }
  const save = vi.fn().mockRejectedValueOnce(new Error('Lost outcome response')).mockResolvedValue({})
  const notice = vi.fn()
  const services = { readSessionDetails: vi.fn().mockResolvedValue(value), reviewSessionOutcome: vi.fn().mockResolvedValue({ reviewed, draft, uncertain: false }), sessionService: { saveOutcome: save } }
  show(services, { capabilities: { sessionOutcomeWrites: true } }, notice)
  await screen.findByText('Stored outcome')
  const panel = document.querySelector('.session-outcome-panel')
  fireEvent.click(within(panel).getByRole('button', { name: 'Edit', exact: true }))
  expect(services.reviewSessionOutcome).not.toHaveBeenCalled()
  fireEvent.change(screen.getByDisplayValue('Stored outcome'), { target: { value: 'Measured' } })
  fireEvent.click(within(panel).getByRole('button', { name: 'Save', exact: true }))
  const confirmation = await screen.findByRole('dialog', { name: 'Save personal notes?', exact: true })
  fireEvent.click(within(confirmation).getByRole('button', { name: 'Confirm', description: 'Save Notes', exact: true }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Lost outcome response')
  expect(within(panel).getByLabelText('Personal notes', { exact: true })).toBeDisabled()
  fireEvent.click(within(panel).getByRole('button', { name: 'Cancel' }))
  fireEvent.click(within(panel).getByRole('button', { name: 'Edit' }))
  expect(within(panel).getByLabelText('Personal notes')).toHaveValue('Measured')
  expect(save).toHaveBeenCalledOnce()
  fireEvent.click(within(panel).getByRole('button', { name: 'Save', exact: true }))
  await vi.waitFor(() => expect(notice).toHaveBeenCalledWith('Original personal notes confirmed.'))
  expect(save.mock.calls[0][0]).not.toHaveProperty('retryOnly')
  expect(save.mock.calls[1]).toEqual([{ ...save.mock.calls[0][0], retryOnly: true }])
  expect(save.mock.calls[0][0].outcome.exerciseResults).toEqual([])
  expect(services.reviewSessionOutcome).toHaveBeenCalledTimes(1)
})

it.each(['completed', 'cancelled'])('outcome capability keeps terminal %s cover evidence read-only', async status => {
  const value = sessionDetail(sessionDetailData(), directoryId(30), staff)
  value.session = { ...value.session, status }
  value.client.package.trainerId = directoryId(98)
  const services = { readSessionDetails: vi.fn().mockResolvedValue(value) }
  show(services, { data: { clients: [{ ...value.client, trainerId: value.session.trainerId }], trainers: [], messages: [] }, user: { ...staff, role: 'trainer', trainerId: value.session.trainerId }, capabilities: { sessionOutcomeWrites: true } })
  await screen.findByText('Stored outcome')
  expect(within(document.querySelector('.session-outcome-panel')).queryByRole('button', { name: 'Edit', exact: true })).toBeNull()
})

it('keeps a summary editable when verification failed before any write', async () => {
  const value = sessionDetail(sessionDetailData(), directoryId(30), staff)
  const unavailable = Object.assign(new Error('Verification unavailable.'), { status: 503, commandPending: false })
  const save = vi.fn().mockRejectedValueOnce(unavailable).mockResolvedValue({})
  const reviewSessionSummary = vi.fn().mockResolvedValue({ reviewed: { expected: 'first' }, uncertain: false })
  const notice = vi.fn()
  show({ readSessionDetails: async () => value, reviewSessionSummary, sessionService: { saveClientSummary: save } },
    { capabilities: { sessionSummaryWrites: true } }, notice)
  await screen.findByText('Stored client summary')
  const panel = within(document.querySelector('.client-summary-panel'))
  fireEvent.click(panel.getByRole('button', { name: 'Edit' }))
  const field = panel.getByLabelText('Client-facing summary')
  const submit = async text => {
    fireEvent.change(field, { target: { value: text } })
    fireEvent.click(panel.getByRole('button', { name: 'Save' }))
    const dialog = await screen.findByRole('dialog', { name: 'Save client-facing summary?' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm' }))
  }
  await submit('My unsent summary')
  expect(await screen.findByRole('alert')).toHaveTextContent('Verification unavailable.')
  expect(field).toHaveValue('My unsent summary')
  expect(field).toBeEnabled()
  await submit('Edited before sending')
  await waitFor(() => expect(notice).toHaveBeenCalledWith('Client-facing summary saved.'))
  expect(reviewSessionSummary).toHaveBeenCalledTimes(2)
  expect(save.mock.calls[1][0]).toMatchObject({ summary: 'Edited before sending' })
  expect(save.mock.calls[1][0]).not.toHaveProperty('retryOnly')
})

it('recovers an uncertain summary with its original review and the same Save button', async () => {
  const value = sessionDetail(sessionDetailData(), directoryId(30), staff)
  const draft = 'Reviewed client summary'
  const reviewed = { expected: 'original-summary' }
  const save = vi.fn().mockRejectedValueOnce(new Error('Lost summary response')).mockResolvedValue({})
  const notice = vi.fn()
  const services = { readSessionDetails: vi.fn().mockResolvedValue(value), reviewSessionSummary: vi.fn().mockResolvedValue({ reviewed, draft, uncertain: false }), sessionService: { saveClientSummary: save } }
  show(services, { capabilities: { sessionSummaryWrites: true } }, notice)
  await screen.findByText('Stored outcome')
  const panel = document.querySelector('.client-summary-panel')
  fireEvent.click(within(panel).getByRole('button', { name: 'Edit', exact: true }))
  expect(services.reviewSessionSummary).not.toHaveBeenCalled()
  fireEvent.change(screen.getByDisplayValue('Stored client summary'), { target: { value: 'Reviewed client summary' } })
  fireEvent.click(within(panel).getByRole('button', { name: 'Save', exact: true }))
  const confirmation = await screen.findByRole('dialog', { name: 'Save client-facing summary?', exact: true })
  fireEvent.click(within(confirmation).getByRole('button', { name: 'Confirm', description: 'Save Summary', exact: true }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Lost summary response')
  expect(within(panel).getByLabelText('Client-facing summary', { exact: true })).toBeDisabled()
  fireEvent.click(within(panel).getByRole('button', { name: 'Cancel' }))
  fireEvent.click(within(panel).getByRole('button', { name: 'Edit' }))
  expect(within(panel).getByLabelText('Client-facing summary')).toHaveValue('Reviewed client summary')
  expect(save).toHaveBeenCalledOnce()
  fireEvent.click(within(panel).getByRole('button', { name: 'Save', exact: true }))
  await vi.waitFor(() => expect(notice).toHaveBeenCalledWith('Original client summary confirmed.'))
  expect(save.mock.calls[0][0]).not.toHaveProperty('retryOnly')
  expect(save.mock.calls[1]).toEqual([{ ...save.mock.calls[0][0], retryOnly: true }])
  expect(services.reviewSessionSummary).toHaveBeenCalledTimes(1)
})

it.each(['completed', 'cancelled'])('summary capability keeps terminal %s cover evidence read-only', async status => {
  const value = sessionDetail(sessionDetailData(), directoryId(30), staff)
  value.session = { ...value.session, status }
  value.client.package.trainerId = directoryId(98)
  const services = { readSessionDetails: vi.fn().mockResolvedValue(value) }
  show(services, { data: { clients: [{ ...value.client, trainerId: value.session.trainerId }], trainers: [], messages: [] }, user: { ...staff, role: 'trainer', trainerId: value.session.trainerId }, capabilities: { sessionSummaryWrites: true } })
  await screen.findByText('Stored outcome')
  expect(within(document.querySelector('.client-summary-panel')).queryByRole('button', { name: 'Edit', exact: true })).toBeNull()
})

async function signWhenReady(name) {
  // The pad is already mounted while the server checks the current signoffs.
  const pad = () => screen.getByRole('img', { name })
  await waitFor(() => expect(pad()).toHaveAttribute('aria-disabled', 'false'))
  drawSignature(pad())
  expect(screen.getByRole('button', { name: 'Clear Signature' })).toBeEnabled()
}

it('restores the frozen signature after timeout and dismissal without repeating completion', async () => {
  const value = sessionDetail(sessionDetailData(), directoryId(30), staff)
  value.session.date = '2026-01-01'
  const reviewed = { sessionId: value.session.id, version: value.session.version, expected: 'a'.repeat(64), signoffs: [{ kind: 'trainer', signerName: 'Trainer' }] }
  const save = vi.fn().mockRejectedValueOnce(new Error('Lost completion response')).mockResolvedValue({})
  const notice = vi.fn()
  const signature = vi.fn(async ({ signoff }) => signoff)
  const refresh = vi.fn()
  const services = { refresh, readSessionDetails: vi.fn().mockResolvedValue(value), reviewSessionAcknowledgement: vi.fn().mockResolvedValue({ reviewed }), sessionService: { acknowledge: save, signoff: signature } }
  show(services, { user: { ...staff, role: 'trainer', trainerId: value.session.trainerId }, capabilities: { sessionAcknowledgementWrites: true } }, notice)
  await waitFor(() => expect(screen.getByRole('button', { name: 'Client Sign', exact: true })).toBeEnabled())
  fireEvent.click(screen.getByRole('button', { name: 'Client Sign', exact: true }))
  await signWhenReady('Draw client signature')
  fireEvent.click(screen.getByRole('button', { name: 'Save Signature' }))
  await vi.waitFor(() => expect(signature).toHaveBeenCalledOnce())
  await vi.waitFor(() => expect(services.readSessionDetails).toHaveBeenCalledTimes(3))
  expect(refresh).not.toHaveBeenCalled()
  fireEvent.click(await screen.findByRole('button', { name: 'Trainer Sign', exact: true }))
  await signWhenReady('Draw trainer signature')
  fireEvent.click(await screen.findByRole('checkbox', { name: 'Record late / no-show instead' }))
  fireEvent.change(screen.getByLabelText('Acknowledgement note'), { target: { value: 'Absent' } })
  const confirmation = await screen.findByRole('dialog', { name: 'Trainer signature' })
  expect(services.readSessionDetails).toHaveBeenCalledTimes(4)
  const complete = within(confirmation).getByRole('button', { name: 'Complete Session', exact: true })
  expect(complete).toBeEnabled()
  fireEvent.click(complete)
  expect(await screen.findByRole('alert')).toHaveTextContent('Lost completion response')
  expect(screen.getByLabelText('Acknowledgement note')).toBeDisabled()
  services.reviewSessionAcknowledgement.mockResolvedValue({ reviewed, draft: save.mock.calls[0][0].acknowledgement, uncertain: true })
  for (const name of ['Cancel', 'Close dialog']) {
    const close = within(screen.getByRole('dialog', { name: 'Trainer signature' })).getByRole('button', { name, exact: true })
    expect(close).toBeEnabled()
    fireEvent.click(close)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Trainer Sign', exact: true }))
    const note = await screen.findByLabelText('Acknowledgement note')
    expect(note).toBeDisabled()
    expect(note).toHaveValue('Absent')
    expect(screen.getByRole('checkbox', { name: 'Record late / no-show instead' })).toBeChecked()
    expect(save).toHaveBeenCalledOnce()
  }
  fireEvent.click(screen.getByRole('button', { name: 'Complete Session', exact: true }))
  await vi.waitFor(() => expect(notice).toHaveBeenCalledWith('Original session acknowledgement confirmed.'))
  expect(save.mock.calls[0]).toEqual(save.mock.calls[1])
  expect(services.reviewSessionAcknowledgement).toHaveBeenCalledTimes(4)
  expect(refresh).toHaveBeenCalledOnce()
})

it.each(['completed', 'cancelled'])('acknowledgement capability cannot mutate terminal %s cover evidence', async status => {
  const value = sessionDetail(sessionDetailData(), directoryId(30), staff)
  value.session = { ...value.session, status }
  value.client.package.trainerId = directoryId(98)
  show({ readSessionDetails: vi.fn().mockResolvedValue(value) }, { user: { ...staff, role: 'trainer', trainerId: value.session.trainerId }, capabilities: { sessionAcknowledgementWrites: true } })
  await screen.findByText('Stored outcome')
  expect(screen.queryByRole('button', { name: /Client Sign/ })).toBeNull()
})


it('enables persisted summary PDF export without enabling unrelated mutations', async () => {
  const value = sessionDetail(sessionDetailData(), directoryId(30), staff)
  value.session = { ...value.session, date: '2026-10-12' }
  const services = { readSessionDetails: vi.fn().mockResolvedValue(value) }
  show(services, { capabilities: { sessionSummaryWrites: true } })
  await screen.findByText('Stored client summary')
  expect(screen.getByRole('button', { name: 'Export Summary', exact: true })).toBeEnabled()
  expect(screen.getByRole('button', { name: 'Postpone', exact: true })).toBeDisabled()
  expect(screen.queryByRole('button', { name: /WhatsApp/ })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Client Sign', exact: true })).toBeNull()
  cleanup()
  services.readSessionDetails.mockResolvedValue({ ...value, client: { ...value.client, status: 'inactive' } })
  show(services, { capabilities: { sessionSummaryWrites: true } })
  await screen.findByText('Stored client summary')
  expect(screen.getByRole('button', { name: 'Export Summary', exact: true })).toBeDisabled()
  cleanup()
  services.readSessionDetails.mockResolvedValue({ ...value, session: { ...value.session, date: '2026-10-20' } })
  show(services, { capabilities: { sessionSummaryWrites: true } })
  await screen.findByText('Stored client summary')
  expect(screen.getByRole('button', { name: 'Export Summary', exact: true })).toBeDisabled()
})

it.each(['close', 'cached return'])('keeps an open saved clip playable at expiry and rechecks after %s', async exit => {
  vi.useFakeTimers({ toFake: ['Date'] })
  const expiresAt = '2026-10-20T00:00:00Z'
  vi.setSystemTime(new Date(Date.parse(expiresAt) - 1000))
  const data = sessionDetail(sessionDetailData(), directoryId(30), staff)
  const item = data.session.exercisePlan[0]
  item.videoAttached = true
  const value = { data, scope: conditionalScope }
  const reviewSessionMedia = vi.fn(async () => ({
    reviewed: { media: Date.now() < Date.parse(expiresAt) ? { id: directoryId(998), expiresAt } : null },
  }))
  const loadVideo = vi.fn(async () => new Blob(['clip'], { type: 'video/mp4' }))
  const services = { peekRead: () => ({ value }), readPortalView: async () => value, reviewSessionMedia, sessionService: { loadVideo } }
  const options = { conditional: true, capabilities: { sessionMediaWorkflows: true } }
  const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined)
  const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:recording')
  const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
  const open = async () => {
    const button = await screen.findByRole('button', { name: `Manage video for ${item.name}` })
    await act(async () => fireEvent.click(button))
  }
  const view = show(services, options)
  await open()
  await screen.findByRole('button', { name: 'Play video' })
  vi.setSystemTime(new Date(expiresAt))
  fireEvent(document, new Event('visibilitychange'))
  fireEvent.click(screen.getByRole('button', { name: 'Play video' }))
  expect(play).toHaveBeenCalledTimes(1)
  expect(revoke).not.toHaveBeenCalled()
  if (exit === 'close') fireEvent.click(screen.getByRole('button', { name: 'Close dialog' }))
  else { view.unmount(); show(services, options) }
  expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:recording')
  await open()
  expect(reviewSessionMedia).toHaveBeenCalledTimes(2)
  expect(loadVideo).toHaveBeenCalledTimes(1)
  expect(create).toHaveBeenCalledTimes(1)
  expect(screen.queryByRole('button', { name: 'Play video' })).toBeNull()
  expect(document.querySelector('video[src]')).toBeNull()
})

it('offers historical Trainer recording playback without replacement or removal controls', async () => {
  const value = sessionDetail(sessionDetailData(), directoryId(30), staff)
  const trainer = { ...staff, role: 'trainer', trainerId: directoryId(999) }
  value.session = { ...value.session, status: 'completed', readableByTrainerId: trainer.trainerId }
  value.session.exercisePlan[0].videoAttached = true
  const item = value.session.exercisePlan[0]
  const current = structuredClone(value)
  current.session.version++
  const services = {
    readSessionDetails: vi.fn().mockResolvedValueOnce(value).mockResolvedValue(current),
    reviewSessionMedia: vi.fn().mockRejectedValueOnce({ code: 'VERSION_CONFLICT', status: 409 })
      .mockResolvedValue({ reviewed: { media: { id: directoryId(998), expiresAt: '2026-10-20T00:00:00Z' } } }),
    sessionService: { loadVideo: vi.fn().mockResolvedValue(null), saveVideo: vi.fn(), removeVideo: vi.fn() },
  }
  show(services, { user: trainer, capabilities: { sessionMediaWorkflows: true } })
  fireEvent.click(await screen.findByRole('button', { name: `View video for ${item.name}`, exact: true }))
  const dialog = await screen.findByRole('dialog', { name: item.name, exact: true })
  expect(within(dialog).queryByText('Remove saved video')).toBeNull()
  expect(within(dialog).queryByRole('button', { name: 'Save Video', exact: true })).toBeNull()
  expect(within(dialog).queryByLabelText(`Attach video for ${item.name}`)).toBeNull()
  expect(await screen.findByText('Waiting for content…')).toBeVisible()
  expect(screen.queryByRole('alert')).toBeNull()
  expect(services.readSessionDetails).toHaveBeenCalledWith({ id: value.session.id, revalidate: true })
  expect(services.reviewSessionMedia.mock.calls.map(([input]) => input.expectedVersion)).toEqual([value.session.version, current.session.version])
  expect(services.sessionService.loadVideo).toHaveBeenCalledWith({ sessionId: value.session.id, exerciseId: item.id })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Close dialog' }))
  const removed = structuredClone(current)
  removed.session.version++
  removed.session.exercisePlan[0].videoAttached = false
  services.readSessionDetails.mockResolvedValue(removed)
  services.reviewSessionMedia.mockRejectedValueOnce({ code: 'VERSION_CONFLICT', status: 409 })
    .mockResolvedValueOnce({ reviewed: { media: null } })
  fireEvent.click(await screen.findByRole('button', { name: 'View video for ' + item.name, exact: true }))
  await waitFor(() => expect(services.reviewSessionMedia).toHaveBeenCalledTimes(4))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(services.sessionService.loadVideo).toHaveBeenCalledTimes(1)
  expect(services.sessionService.saveVideo).not.toHaveBeenCalled()
  expect(services.sessionService.removeVideo).not.toHaveBeenCalled()
})

it('keeps saved session controls guarded until fresh details arrive and retries only reads after a refresh failure', async () => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-10-13T06:00:00Z'))
  const value = sessionDetail(sessionDetailData(), directoryId(30), staff)
  value.session = { ...value.session, date: '2026-10-20', status: 'scheduled' }
  let finishRead
  const read = vi.fn().mockResolvedValueOnce(value).mockRejectedValueOnce(new Error('Read failed')).mockImplementation(() => new Promise(resolve => { finishRead = resolve }))
  const save = vi.fn().mockResolvedValue({ outcome: 'applied' })
  const services = { readSessionDetails: read, sessionService: {
    previewPostponement: vi.fn().mockResolvedValue({ reviewed: {}, expected: 'review', changes: [{ sessionId: value.session.id, before: { date: value.session.date, from: '10:00', to: '11:00' }, next: { scheduleState: 'open' } }] }), postpone: save,
  } }
  show(services, { capabilities: { sessionPostponementWrites: true } })
  await waitFor(() => expect(screen.getByRole('button', { name: 'Postpone', exact: true })).toBeEnabled())
  fireEvent.click(screen.getByRole('button', { name: 'Postpone', exact: true }))
  // The first failed read recovers silently. No navigation or second write.
  const reported = vi.fn()
  window.addEventListener(PORTAL_FAILURE_REPORTED, reported, { once: true })
  fireEvent.click(await screen.findByRole('button', { name: 'Confirm', exact: true }))
  await waitFor(() => expect(read).toHaveBeenCalledTimes(3))
  expect(read).toHaveBeenLastCalledWith({ id: value.session.id, revalidate: true })
  expect(reported).not.toHaveBeenCalled()
  window.removeEventListener(PORTAL_FAILURE_REPORTED, reported)
  expect(screen.queryByRole('button', { name: /Retry/ })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Postpone', exact: true })).toBeDisabled()
  await act(async () => finishRead({ ...value, session: { ...value.session, scheduleState: 'open', date: null, from: null, to: null, sessionNo: null } }))
  expect(await screen.findByText('Date/time not set')).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Retry refreshing', exact: true })).toBeNull()
  expect(save).toHaveBeenCalledTimes(1)
})

it.each(['plan', 'outcome', 'summary'])('retains an unsaved %s through a transient background read failure and retry', async kind => {
  const value = sessionDetail(sessionDetailData(), directoryId(30), staff)
  const services = { readSessionDetails: vi.fn().mockResolvedValue(value),
    reviewSessionPlan: vi.fn().mockResolvedValue({ reviewed: {}, draft: value.session.exercisePlan }),
    reviewSessionOutcome: vi.fn().mockResolvedValue({ reviewed: { rows: [] }, draft: { trainerComments: '', exerciseResults: [] } }),
    reviewSessionSummary: vi.fn().mockResolvedValue({ reviewed: {}, draft: 'Original summary' }) }
  const review = { plan: services.reviewSessionPlan, outcome: services.reviewSessionOutcome, summary: services.reviewSessionSummary }[kind]
  const view = show(services, { capabilities: { sessionPlanWrites: true, sessionOutcomeWrites: true, sessionSummaryWrites: true } })
  await screen.findByText('Stored instruction')
  if (kind === 'plan') fireEvent.click(screen.getByRole('button', { name: 'Edit exercise plan', exact: true }))
  else fireEvent.click(within(document.querySelector(kind === 'outcome' ? '.session-outcome-panel' : '.client-summary-panel')).getByRole('button', { name: 'Edit', exact: true }))
  const field = screen.getByLabelText(kind === 'plan' ? 'Exercise 1 weight' : kind === 'outcome' ? 'Personal notes' : 'Client-facing summary', { exact: true })
  expect(field).toBeEnabled()
  expect(screen.getByRole('button', { name: 'Save', exact: true })).toBeEnabled()
  fireEvent.change(field, { target: { value: 'Unsaved independent draft' } })
  expect(review).not.toHaveBeenCalled()
  expect(field).toHaveValue('Unsaved independent draft')
  expect(screen.getByRole('button', { name: 'Save', exact: true })).toBeEnabled()
  services.readSessionDetails.mockRejectedValueOnce(Object.assign(new Error('Temporary detail outage'), { status: 503 }))
  view.refresh()
  await vi.waitFor(() => expect(services.readSessionDetails).toHaveBeenCalledTimes(2))
  expect(field).toBeInTheDocument()
  expect(field).toHaveValue('Unsaved independent draft')
  window.dispatchEvent(new CustomEvent('fitfinity:navigation', { detail: { path: location.hash } }))
  await vi.waitFor(() => expect(screen.queryByText('Temporary detail outage')).toBeNull())
  expect(field).toBeInTheDocument()
  expect(field).toHaveValue('Unsaved independent draft')
})

it.each([401, 403, 404])('retires private session details after a definitive %s background denial', async status => {
  const value = sessionDetail(sessionDetailData(), directoryId(30), staff)
  const services = { readSessionDetails: vi.fn().mockResolvedValue(value) }
  const view = show(services)
  await screen.findByText('Stored instruction')
  services.readSessionDetails.mockRejectedValueOnce(Object.assign(new Error('Access retired'), { status }))
  view.refresh()
  await screen.findByLabelText('Waiting for content…')
  expect(screen.queryByText('Stored instruction')).toBeNull()
  expect(screen.queryByText('Stored client summary')).toBeNull()
})

it.each(['assignment', 'completion'])('retires the active plan editor when a background read changes %s authority', async change => {
  const value = sessionDetail(sessionDetailData(), directoryId(30), staff)
  const services = { readSessionDetails: vi.fn().mockResolvedValue(value), reviewSessionPlan: vi.fn().mockResolvedValue({ reviewed: {}, draft: value.session.exercisePlan }) }
  const view = show(services, { user: { ...staff, role: 'trainer', trainerId: value.session.trainerId }, capabilities: { sessionPlanWrites: true } })
  fireEvent.click(await screen.findByRole('button', { name: 'Edit exercise plan', exact: true }))
  const field = await screen.findByLabelText('Exercise 1 weight', { exact: true })
  fireEvent.change(field, { target: { value: 'Unsaved old authority' } })
  services.readSessionDetails.mockResolvedValue({ ...value, session: { ...value.session, version: 2, ...(change === 'assignment' ? { trainerId: directoryId(99) } : { status: 'completed' }) } })
  view.refresh()
  await vi.waitFor(() => expect(screen.queryByLabelText('Exercise 1 weight', { exact: true })).toBeNull())
  expect(screen.queryByRole('button', { name: 'Edit exercise plan', exact: true })).toBeNull()
})

it('keeps reviewed booking times through an ordinary refresh, then loads the latest after Cancel', async () => {
  for (const conditional of [false, true]) {
  const value = sessionDetail(sessionDetailData(), directoryId(30), staff)
  const services = { readPortalView: vi.fn().mockResolvedValue({ data: value, scope: conditionalScope }), readSessionDetails: vi.fn().mockResolvedValue(value), reviewSessionBooking: vi.fn().mockResolvedValue({ reviewed: { trainers: [] }, draft: { date: value.session.date, from: '10:00', to: '11:00', trainerId: value.session.trainerId } }) }
  const view = show(services, { conditional, capabilities: { sessionBookingWrites: true } })
  await screen.findByText('Stored instruction')
  const panel = document.querySelector('.session-overview-panel')
  fireEvent.click(within(panel).getByRole('button', { name: 'Edit', exact: true }))
  const field = screen.getByLabelText('Session start time', { exact: true })
  expect(field).toBeEnabled()
  expect(within(panel).getByRole('button', { name: 'Save' })).toBeEnabled()
  fireEvent.change(field, { target: { value: '14:00' } })
  expect(services.reviewSessionBooking).not.toHaveBeenCalled()
  expect(within(panel).getByRole('button', { name: 'Save' })).toBeEnabled()
  expect(field).toHaveValue('14:00')
  const updated = { ...value, session: { ...value.session, version: 2, from: '16:00', to: '17:00' } }
  services.readSessionDetails.mockResolvedValue(updated)
  services.readPortalView.mockResolvedValue({ data: updated, scope: conditionalScope })
  await act(async () => view.refresh())
  expect(field).toHaveValue('14:00')
  fireEvent.click(within(panel).getByRole('button', { name: 'Cancel', exact: true }))
  await vi.waitFor(() => expect(panel).toHaveTextContent('16:00–17:00'))
  if (conditional) expect(services.readSessionDetails).not.toHaveBeenCalled()
  cleanup()
  }
})

it.each(['assignment', 'completion'])('a calendar %s change hides the old editor even when its detail read fails', async change => {
  const value = sessionDetail(sessionDetailData(), directoryId(30), staff)
  const services = { readSessionDetails: vi.fn().mockResolvedValue(value), reviewSessionPlan: vi.fn().mockResolvedValue({ reviewed: {}, draft: value.session.exercisePlan }) }
  const view = show(services, { capabilities: { sessionPlanWrites: true } })
  fireEvent.click(await screen.findByRole('button', { name: 'Edit exercise plan', exact: true }))
  await screen.findByLabelText('Exercise 1 weight', { exact: true })
  services.readSessionDetails.mockRejectedValue(Object.assign(new Error('Temporary detail outage'), { status: 503 }))
  view.select({ id: value.session.id, version: 2, ...(change === 'assignment' ? { trainerId: directoryId(99) } : { status: 'completed' }) })
  expect(screen.queryByLabelText('Exercise 1 weight', { exact: true })).toBeNull()
  await vi.waitFor(() => expect(services.readSessionDetails).toHaveBeenCalledTimes(2))
  expect(screen.queryByText('Stored client summary')).toBeNull()
})

it('retires a completed-session summary editor when the booking purchase is reassigned', async () => {
  const value = sessionDetail(sessionDetailData(), directoryId(30), staff)
  value.session.status = 'completed'
  const data = { clients: [{ id: value.client.id, trainerId: value.session.trainerId, status: 'active' }], trainers: [], messages: [] }
  const services = { readSessionDetails: vi.fn().mockResolvedValue(value), reviewSessionSummary: vi.fn().mockResolvedValue({ reviewed: {}, draft: 'Private draft' }) }
  const view = show(services, { selectedSession: value.session, data, user: { ...staff, role: 'trainer', trainerId: value.session.trainerId }, capabilities: { sessionSummaryWrites: true } })
  await screen.findByText('Stored client summary')
  fireEvent.click(within(document.querySelector('.client-summary-panel')).getByRole('button', { name: 'Edit', exact: true }))
  fireEvent.change(screen.getByDisplayValue('Stored client summary'), { target: { value: 'Private draft' } })
  expect(screen.getByDisplayValue('Private draft')).toBeVisible()
  const reassigned = structuredClone(value)
  reassigned.client.package.trainerId = directoryId(98)
  services.readSessionDetails.mockResolvedValue(reassigned)
  view.refresh()
  await waitFor(() => expect(screen.queryByDisplayValue('Private draft')).toBeNull())
  await screen.findByText('Stored client summary')
  expect(within(document.querySelector('.client-summary-panel')).queryByRole('button', { name: 'Edit', exact: true })).toBeNull()
})

it('keeps committed-save refresh recovery reachable after the calendar changes scope', async () => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-10-13T06:00:00Z'))
  const value = sessionDetail(sessionDetailData(), directoryId(30), staff)
  value.session.date = '2026-10-20'
  const changed = { ...value, session: { ...value.session, version: 2, scheduleState: 'open', date: null, from: null, to: null, sessionNumber: null } }
  let finishRefresh
  const save = vi.fn().mockResolvedValue({ outcome: 'applied', messageId: directoryId(89) })
  const services = {
    refresh: vi.fn(() => new Promise(resolve => { finishRefresh = resolve })),
    readSessionDetails: vi.fn().mockResolvedValueOnce(value).mockRejectedValueOnce(new Error('Refresh failed')).mockResolvedValue(changed),
    sessionService: { previewPostponement: vi.fn().mockResolvedValue({ reviewed: {}, expected: 'review', changes: [{ sessionId: value.session.id, before: { date: value.session.date, from: '10:00', to: '11:00' }, next: { scheduleState: 'open' } }] }), postpone: save },
  }
  const onChangeSaved = vi.fn()
  const view = show(services, { selectedSession: value.session, capabilities: { sessionPostponementWrites: true } }, onChangeSaved)
  await waitFor(() => expect(screen.getByRole('button', { name: 'Postpone', exact: true })).toBeEnabled())
  fireEvent.click(screen.getByRole('button', { name: 'Postpone', exact: true }))
  fireEvent.click(await screen.findByRole('button', { name: 'Confirm', exact: true }))
  await vi.waitFor(() => expect(services.refresh).toHaveBeenCalledTimes(1))
  expect(onChangeSaved).toHaveBeenCalledExactlyOnceWith('Session postponed.', directoryId(89))
  await act(async () => { view.select(changed.session); finishRefresh() })
  services.refresh.mockResolvedValue(undefined)
  window.dispatchEvent(new CustomEvent('fitfinity:navigation', { detail: { path: location.hash } }))
  await screen.findByText('Date/time not set')
  expect(screen.queryByText('Saved. Updating details…')).toBeNull()
  expect(save).toHaveBeenCalledTimes(1)
})


const conditionalScope = { authority: 'a'.repeat(64), clientProfile: true, trainerProfile: true, limitedClient: false, outcomeCorrection: true }
it('uses direct conditional detail without a calendar member or duplicate legacy fetch', async () => {
  const data = sessionDetail(sessionDetailData(), directoryId(30), staff)
  const services = { readPortalView: vi.fn().mockResolvedValue({ data, scope: conditionalScope }), readSessionDetails: vi.fn() }
  show(services, { conditional: true })
  expect(await screen.findByText('Stored client summary')).toBeVisible()
  expect(services.readPortalView).toHaveBeenCalledTimes(1)
  expect(services.readPortalView).toHaveBeenCalledWith({ view: 'session', subject: directoryId(30) })
  expect(services.readSessionDetails).not.toHaveBeenCalled()
})

it('keeps a conditional summary draft through a transient read but retires it on a changed grant', async () => {
  const data = sessionDetail(sessionDetailData(), directoryId(30), staff)
  const services = { readPortalView: vi.fn().mockResolvedValue({ data, scope: conditionalScope }), readSessionDetails: vi.fn(), reviewSessionSummary: vi.fn().mockResolvedValue({ reviewed: {}, draft: 'Original summary' }) }
  const view = show(services, { conditional: true, capabilities: { sessionSummaryWrites: true } })
  await screen.findByText('Stored client summary')
  const panel = within(document.querySelector('.client-summary-panel'))
  fireEvent.click(panel.getByRole('button', { name: 'Edit', exact: true }))
  fireEvent.click(panel.getByRole('button', { name: 'Cancel' }))
  await waitFor(() => expect(services.readPortalView).toHaveBeenCalledTimes(2))
  services.readPortalView.mockClear()
  services.reviewSessionSummary.mockRejectedValueOnce(new Error('Review unavailable'))
  fireEvent.click(panel.getByRole('button', { name: 'Edit', exact: true }))
  const field = panel.getByLabelText('Client-facing summary', { exact: true })
  fireEvent.change(field, { target: { value: 'Unsaved independent draft' } })
  expect(services.reviewSessionSummary).not.toHaveBeenCalled()
  fireEvent.click(panel.getByRole('button', { name: 'Save' }))
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirm', description: 'Save Summary' }))
  await screen.findByText('Review unavailable')
  expect(panel.getByRole('button', { name: 'Save' })).toBeEnabled()
  expect(services.reviewSessionSummary).toHaveBeenCalledTimes(1)
  expect(field).toHaveValue('Unsaved independent draft')
  expect(field).toBeEnabled()
  const reported = vi.fn()
  window.addEventListener(PORTAL_FAILURE_REPORTED, reported, { once: true })
  services.readPortalView.mockRejectedValueOnce(Object.assign(new Error('Temporary detail outage'), { code: 'NETWORK_ERROR' }))
  view.refresh()
  await waitFor(() => expect(reported).toHaveBeenCalledOnce())
  expect(services.readPortalView).toHaveBeenCalledTimes(1)
  expect(field).toHaveValue('Unsaved independent draft')
  const updated = { ...data, session: { ...data.session, clientSummary: 'Newer cached summary' } }
  services.readPortalView.mockResolvedValue({ data: updated, scope: conditionalScope })
  // A verified retry can reuse the portal context with the same server timestamp.
  await act(async () => window.dispatchEvent(new CustomEvent('fitfinity:navigation', { detail: { path: location.hash } })))
  expect(services.readPortalView).toHaveBeenCalledTimes(2)
  expect(services.readPortalView).toHaveBeenLastCalledWith({ view: 'session', subject: directoryId(30), revalidate: true })
  expect(services.reviewSessionSummary).toHaveBeenCalledTimes(1)
  expect(field).toHaveValue('Unsaved independent draft')
  fireEvent.click(within(document.querySelector('.client-summary-panel')).getByRole('button', { name: 'Cancel', exact: true }))
  expect(await screen.findByText('Newer cached summary')).toBeVisible()
  fireEvent.click(within(document.querySelector('.client-summary-panel')).getByRole('button', { name: 'Edit', exact: true }))
  fireEvent.change(await screen.findByLabelText('Client-facing summary', { exact: true }), { target: { value: 'Unsaved independent draft' } })
  services.readPortalView.mockResolvedValue({ data, scope: { ...conditionalScope, authority: 'b'.repeat(64), outcomeCorrection: false } })
  view.refresh()
  await waitFor(() => expect(screen.queryByDisplayValue('Unsaved independent draft')).toBeNull())
  expect(services.readSessionDetails).not.toHaveBeenCalled()
})

it('updates the parent conditional detail after a signature save without a stale reversion', async () => {
  const data = sessionDetail(sessionDetailData(), directoryId(30), staff)
  data.session.date = '2026-01-01'
  const updated = { ...data, session: { ...data.session, clientSummary: 'Updated after signature' } }
  const services = { readPortalView: vi.fn().mockResolvedValueOnce({ data, scope: conditionalScope }).mockResolvedValueOnce({ data, scope: conditionalScope }).mockResolvedValue({ data: updated, scope: conditionalScope }), readSessionDetails: vi.fn(), reviewSessionAcknowledgement: vi.fn().mockResolvedValue({ reviewed: { sessionId: data.session.id, version: data.session.version, expected: 'a'.repeat(64), signoffs: [] } }), sessionService: { signoff: vi.fn(async ({ signoff }) => signoff) } }
  const view = show(services, { conditional: true, user: { ...staff, role: 'trainer', trainerId: data.session.trainerId }, capabilities: { sessionAcknowledgementWrites: true } })
  await waitFor(() => expect(screen.getByRole('button', { name: 'Client Sign', exact: true })).toBeEnabled())
  fireEvent.click(screen.getByRole('button', { name: 'Client Sign', exact: true }))
  await signWhenReady('Draw client signature')
  fireEvent.click(screen.getByRole('button', { name: 'Save Signature' }))
  await screen.findByText('Updated after signature')
  expect(services.readPortalView).toHaveBeenCalledTimes(3)
  view.refresh()
  await waitFor(() => expect(services.readPortalView).toHaveBeenCalledTimes(4))
  expect(screen.getByText('Updated after signature')).toBeVisible()
  expect(services.readSessionDetails).not.toHaveBeenCalled()
})

it.each(['timer', 'return'])('restores signing on a successful %s read after both post-save reads failed while online', async source => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  const data = sessionDetail(sessionDetailData(), directoryId(30), staff)
  data.session.date = '2026-01-01'
  const signed = structuredClone(data)
  const busy = Object.assign(new Error('Service busy'), { status: 503, code: 'read_busy' })
  const readPortalView = vi.fn()
    .mockResolvedValueOnce({ data, scope: conditionalScope })
    .mockResolvedValueOnce({ data, scope: conditionalScope })
    .mockRejectedValueOnce(busy).mockRejectedValueOnce(busy)
    .mockResolvedValue({ data: signed, scope: conditionalScope })
  const signoff = vi.fn(async ({ signoff: entry }) => {
    signed.session.signoffHistory = [{ ...entry, id: directoryId(71), kind: 'client', signerName: data.client.name, recordedAt: '2026-10-13T06:00:00Z' }]
    return entry
  })
  const reviewed = { sessionId: data.session.id, version: data.session.version, expected: 'a'.repeat(64), signoffs: [] }
  const view = show({ readPortalView, reviewSessionAcknowledgement: async () => ({ reviewed }), sessionService: { signoff } }, {
    conditional: true, user: { ...staff, role: 'trainer', trainerId: data.session.trainerId }, capabilities: { sessionAcknowledgementWrites: true },
  })
  await waitFor(() => expect(screen.getByRole('button', { name: 'Client Sign' })).toBeEnabled())
  fireEvent.click(screen.getByRole('button', { name: 'Client Sign' }))
  await signWhenReady('Draw client signature')
  fireEvent.click(screen.getByRole('button', { name: 'Save Signature' }))
  await screen.findByText(/Your changes were saved, but the latest session details are unavailable/)
  expect(screen.queryByRole('button', { name: 'Trainer Sign' })).toBeNull()
  expect(readPortalView).toHaveBeenCalledTimes(4)
  if (source === 'timer') await act(async () => { await vi.advanceTimersByTimeAsync(120000) })
  else view.refresh()
  expect(await screen.findByRole('button', { name: 'View Client Signature' })).toBeVisible()
  expect(screen.getByRole('button', { name: 'Trainer Sign' })).toBeEnabled()
  await waitFor(() => expect(screen.queryByText(/latest session details are unavailable/)).toBeNull())
  expect(readPortalView).toHaveBeenCalledTimes(5)
  expect(signoff).toHaveBeenCalledTimes(1)
})

it.each(['loaded', 'failed'])('holds Save Plan through the write and detail refresh (%s)', async outcome => {
  const value = sessionDetail(sessionDetailData(), directoryId(30), staff)
  const write = Promise.withResolvers()
  const read = Promise.withResolvers()
  const saveExercisePlan = vi.fn(() => write.promise)
  const services = {
    readSessionDetails: vi.fn().mockResolvedValueOnce(value).mockReturnValue(read.promise),
    reviewSessionPlan: vi.fn().mockResolvedValue({ reviewed: {}, draft: value.session.exercisePlan }),
    sessionService: { saveExercisePlan },
  }
  show(services, { capabilities: { sessionPlanWrites: true } })
  fireEvent.click(await screen.findByRole('button', { name: 'Edit exercise plan' }))
  fireEvent.change(await screen.findByLabelText('Exercise 1 weight'), { target: { value: '20 kg' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  const dialog = await screen.findByRole('dialog', { name: 'Save exercise plan?' })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm', description: 'Save Plan' }))
  await waitFor(() => expect(saveExercisePlan).toHaveBeenCalledTimes(1))
  expect(dialog).toBeInTheDocument()
  const save = within(dialog).getByRole('button', { name: 'Confirm', description: 'Save Plan' })
  for (const button of within(dialog).getAllByRole('button')) expect(button).toBeDisabled()
  expect(save.querySelector('.saving-spinner')).toBeVisible()
  expect(document.querySelectorAll('.saving-spinner')).toHaveLength(1)
  fireEvent.click(save)
  await act(async () => write.resolve({}))
  await waitFor(() => expect(services.readSessionDetails).toHaveBeenCalledTimes(2))
  expect(save.querySelector('.saving-spinner')).toBeVisible()
  if (outcome === 'loaded') {
    const updated = structuredClone(value)
    updated.session.exercisePlan[0].weight = '20 kg'
    await act(async () => read.resolve(updated))
    expect(await screen.findByText('20 kg')).toBeVisible()
  } else {
    await act(async () => read.reject(new Error('Offline')))
    expect(await screen.findByText(/Your changes were saved, but the latest session details are unavailable/)).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Edit exercise plan' })).toBeNull()
    expect(services.readSessionDetails).toHaveBeenCalledTimes(3)
    services.readSessionDetails.mockResolvedValue(value)
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull()
    fireEvent(window, new Event('online'))
    expect(await screen.findByRole('button', { name: 'Edit exercise plan' })).toBeEnabled()
    expect(services.readSessionDetails).toHaveBeenCalledTimes(4)
  }
  expect(dialog).not.toBeInTheDocument()
  expect(saveExercisePlan).toHaveBeenCalledTimes(1)
})

it('rechecks one visible session without polling hidden tabs, overlapping reads or replacing active drafts', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  const data = sessionDetail(sessionDetailData(), directoryId(30), staff)
  const next = { ...data, session: { ...data.session, version: data.session.version + 1, clientSummary: 'Owner changed this session' } }
  let finish
  const readPortalView = vi.fn().mockResolvedValueOnce({ data, scope: conditionalScope })
    .mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  const view = show({ readPortalView }, { conditional: true, capabilities: { sessionSummaryWrites: true } })
  await screen.findByText('Stored client summary')
  const tick = () => act(async () => { await vi.advanceTimersByTimeAsync(120000) })
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
  try {
    await tick()
    expect(readPortalView).toHaveBeenCalledTimes(1)
    hidden.mockReturnValue(false)
    await tick()
    expect(readPortalView).toHaveBeenLastCalledWith({ view: 'session', subject: directoryId(30), revalidate: true })
    await tick()
    expect(readPortalView).toHaveBeenCalledTimes(2)
    await act(async () => finish({ data: next, scope: conditionalScope }))
    expect(screen.getByText('Owner changed this session')).toBeVisible()
    const panel = within(document.querySelector('.client-summary-panel'))
    fireEvent.click(panel.getByRole('button', { name: 'Edit' }))
    const field = panel.getByLabelText('Client-facing summary')
    fireEvent.change(field, { target: { value: 'Trainer draft' } })
    await tick()
    expect(field).toHaveValue('Trainer draft')
    view.unmount()
    await tick()
    expect(readPortalView).toHaveBeenCalledTimes(2)
  } finally { hidden.mockRestore() }
})

it.each(['removed', 'replaced', 'expired', 'submitted'])('checks an open recording removal against refreshed evidence (%s)', async change => {
  const data = sessionDetail(sessionDetailData(), directoryId(30), staff)
  const item = data.session.exercisePlan[0]
  item.videoAttached = true
  const reviewed = { version: data.session.version, exerciseId: item.id, media: { id: directoryId(44) } }
  const check = Promise.withResolvers()
  const sessionService = { loadVideo: vi.fn().mockResolvedValue(null), removeVideo: vi.fn(() => new Promise(() => {})) }
  const readPortalView = vi.fn().mockResolvedValueOnce({ data, scope: conditionalScope }).mockReturnValueOnce(check.promise)
  const view = show({ readPortalView, sessionService, reviewSessionMedia: async () => ({ reviewed }) },
    { conditional: true, capabilities: { sessionMediaWorkflows: true } })
  fireEvent.click(await screen.findByRole('button', { name: 'Manage video for ' + item.name }))
  const remove = () => screen.getByRole('button', { name: 'Remove saved video' })
  await waitFor(() => expect(remove()).toBeEnabled())
  if (change !== 'expired') fireEvent.click(remove())
  const confirm = change !== 'expired' && screen.getByRole('button', { name: 'Remove Video' })
  if (change === 'submitted') fireEvent.click(confirm)
  await act(async () => view.refresh())
  if (change !== 'expired') {
    expect(confirm).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Cancel' }).disabled).toBe(change === 'submitted')
  }
  const latest = structuredClone(data)
  if (change !== 'expired') latest.session.version++
  if (change === 'removed') latest.session.exercisePlan = []
  if (change === 'expired') latest.session.exercisePlan[0].videoAttached = false
  await act(async () => check.resolve({ data: latest, scope: conditionalScope }))
  if (change === 'submitted') {
    expect(confirm).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Removing' })).toBe(confirm)
    expect(sessionService.removeVideo).toHaveBeenCalledOnce()
    expect(screen.queryByRole('alert')).toBeNull()
    return
  }
  if (change === 'expired') {
    expect(remove()).toBeEnabled()
    expect(screen.queryByRole('alert')).toBeNull()
    fireEvent.click(remove())
  }
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByRole('alert')).toHaveTextContent('The session changed and your edits weren’t saved')
  expect(readPortalView).toHaveBeenCalledTimes(2)
  expect(sessionService.removeVideo).not.toHaveBeenCalled()
})

it.each([true, false])('retains a withdrawn upload only for the same exercise caption (matches %s)', async matches => {
  vi.spyOn(exerciseVideo, 'readVideoDuration').mockResolvedValue(15)
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:preview')
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
  let data = sessionDetail(sessionDetailData(), directoryId(30), staff)
  const item = data.session.exercisePlan[0]
  const sessionService = { saveVideo: vi.fn(() => new Promise(() => {})) }
  const readPortalView = async () => ({ data, scope: conditionalScope })
  const reviewSessionMedia = async () => ({ reviewed: { version: data.session.version, exerciseId: item.id, media: null } })
  const view = show({ readPortalView, sessionService, reviewSessionMedia }, { conditional: true, capabilities: { sessionMediaWorkflows: true } })
  const open = async () => fireEvent.click(await screen.findByRole('button', { name: 'Manage video for ' + item.name }))
  await open()
  const file = new File(['clip'], 'upload.mp4', { type: 'video/mp4' })
  fireEvent.change(await screen.findByLabelText('Attach video for ' + item.name), { target: { files: [file] } })
  const save = await screen.findByRole('button', { name: 'Save Video' })
  data = structuredClone(data)
  await act(async () => view.refresh())
  expect(save).toBeEnabled()
  data = structuredClone(data)
  data.session.version++
  if (!matches) data.session.exercisePlan[0].weight = '60 kg'
  await act(async () => view.refresh())
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByRole('alert')).toHaveTextContent('The session changed and your edits weren’t saved')
  expect(sessionService.saveVideo).not.toHaveBeenCalled()
  await open()
  if (matches) {
    fireEvent.click(await screen.findByRole('button', { name: 'Save Video' }))
    await waitFor(() => expect(sessionService.saveVideo).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      file, reviewed: expect.objectContaining({ version: data.session.version }),
    })))
  } else {
    expect(await screen.findByLabelText('Attach video for ' + item.name)).toBeEnabled()
    expect(screen.queryByRole('button', { name: 'Save Video' })).toBeNull()
  }
})

it.each(['slow', 'failed', 'stale', 'conditional', 'preflight', 'rejected'])('holds a 55 second recording through %s reads until the detail confirms the tick', async outcome => {
  vi.spyOn(recording, 'openCamera').mockImplementation(({ status, complete }) => {
    status('ready')
    return {
      release() {},
      start() { status('recording', 55) },
      finish() {
        const blob = new Blob(['clip'], { type: 'video/webm' })
        complete({ blob, duration: 55, processed: true, source: 'recorded', audioIncluded: false, name: 'recording.webm' })
      },
    }
  })
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:preview')
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-10-13T06:00:00Z'))
  const value = sessionDetail(sessionDetailData(), directoryId(30), staff)
  const item = value.session.exercisePlan[0]
  item.videoAttached = false
  let releaseWrite, releaseRead
  const newer = structuredClone(value)
  newer.session.version++
  newer.session.exercisePlan[0].videoAttached = true
  const saveVideo = vi.fn(() => new Promise(resolve => { releaseWrite = resolve }))
  const preflight = outcome === 'preflight'
  const submit = vi.fn(input => saveVideo(input))
  if (preflight) submit.mockRejectedValueOnce(Object.assign(new Error('Session check failed.'), { code: 'NETWORK_ERROR', requestMethod: 'GET' }))
  if (outcome === 'rejected') submit.mockRejectedValueOnce(Object.assign(new Error('Booking changed.'), { code: 'state_conflict', status: 409 }))
  const conditional = outcome === 'conditional'
  const result = data => conditional ? { data, scope: conditionalScope } : data
  const read = vi.fn().mockResolvedValue(result(value))
  const services = {
    [conditional ? 'readPortalView' : 'readSessionDetails']: read,
    reviewSessionMedia: vi.fn().mockResolvedValue({ reviewed: { media: null } }),
    sessionService: { saveVideo: submit },
    resumeSessionMedia: vi.fn(),
    refresh: vi.fn(),
  }
  if (outcome === 'rejected') {
    services.reviewSessionMedia.mockResolvedValueOnce({ reviewed: { media: null, expected: 'before' } })
      .mockResolvedValue({ reviewed: { media: null, expected: 'after' } })
  }
  show(services, { conditional, capabilities: { sessionMediaWorkflows: true } })
  fireEvent.click(await screen.findByRole('button', { name: 'Manage video for ' + item.name }))
  fireEvent.click(await screen.findByRole('button', { name: 'Record new video for ' + item.name }))
  fireEvent.click(await screen.findByRole('button', { name: 'Start', exact: true }))
  fireEvent.click(await screen.findByRole('button', { name: 'Stop', exact: true }))
  if (outcome === 'rejected') {
    expect(await screen.findByRole('alert')).toHaveTextContent('The session changed and your edits weren’t saved')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(read).toHaveBeenLastCalledWith({ id: value.session.id, revalidate: true })
    fireEvent.click(screen.getByRole('button', { name: 'Manage video for ' + item.name }))
    const confirm = await screen.findByRole('button', { name: 'Save Video' })
    expect(submit).toHaveBeenCalledOnce()
    fireEvent.click(confirm)
    await waitFor(() => expect(submit).toHaveBeenCalledTimes(2))
    expect(submit.mock.calls.map(([input]) => input.reviewed.expected)).toEqual(['before', 'after'])
    expect(submit.mock.calls[1][0].file).toBe(submit.mock.calls[0][0].file)
    expect(services.resumeSessionMedia).not.toHaveBeenCalled()
  }
  if (preflight) {
    expect(await screen.findByRole('alert')).toHaveTextContent('Session check failed.')
    expect(saveVideo).not.toHaveBeenCalled()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save Video' })))
    expect(services.resumeSessionMedia).not.toHaveBeenCalled()
    expect(submit.mock.calls[1][0].file).toBe(submit.mock.calls[0][0].file)
  }
  await waitFor(() => expect(saveVideo).toHaveBeenCalledTimes(1))
  expect(saveVideo.mock.calls[0][0].metadata.duration).toBe(55)
  expect(screen.getByRole('dialog').querySelector('.saving-spinner')).toBeVisible()

  const retryNeeded = outcome === 'failed' || outcome === 'stale'
  if (outcome === 'failed') read.mockRejectedValueOnce(new Error('offline'))
  if (outcome === 'stale') read.mockResolvedValueOnce(value)
  read.mockImplementationOnce(() => new Promise(resolve => { releaseRead = resolve }))
  await act(async () => releaseWrite({ sessionId: value.session.id, exerciseId: item.id, version: newer.session.version, media: { id: directoryId(909) } }))
  expect(screen.queryByRole('button', { name: /check original|resume/i })).toBeNull()
  await waitFor(() => expect(releaseRead).toBeTypeOf('function'))
  expect(screen.getByRole('dialog').querySelector('.saving-spinner')).toBeVisible()
  expect(document.querySelector('.exercise-video-saved-badge')).toBeNull()
  await act(async () => releaseRead(result(newer)))
  expect(screen.queryByRole('dialog')).toBeNull()
  const camera = screen.getByRole('button', { name: 'Manage video for ' + item.name })
  expect(camera).toBeEnabled()
  expect(camera.querySelector('.exercise-video-saved-badge')).toBeVisible()
  expect(saveVideo).toHaveBeenCalledTimes(1)
  expect(services.refresh).not.toHaveBeenCalled()
  expect(read).toHaveBeenCalledTimes(retryNeeded || outcome === 'rejected' ? 3 : 2)
  if (conditional) {
    const latest = structuredClone(newer)
    latest.session.version++
    latest.session.exercisePlan[0].name = 'Updated exercise'
    read.mockResolvedValueOnce(result(latest))
    services.reviewSessionMedia.mockRejectedValueOnce({ code: 'VERSION_CONFLICT', status: 409 })
      .mockResolvedValueOnce({ reviewed: { media: { id: directoryId(910), expiresAt: '2026-10-20T00:00:00Z' } } })
    services.sessionService.loadVideo = vi.fn().mockResolvedValue(new Blob(['clip'], { type: 'video/mp4' }))
    fireEvent.click(camera)
    await screen.findByRole('dialog', { name: 'Updated exercise' })
    await waitFor(() => expect(services.sessionService.loadVideo).toHaveBeenCalledTimes(1))
    expect(read).toHaveBeenLastCalledWith({ view: 'session', subject: value.session.id, revalidate: true })
    expect(services.reviewSessionMedia).toHaveBeenLastCalledWith({ sessionId: value.session.id, exerciseId: item.id, expectedVersion: latest.session.version })
    expect(saveVideo).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('alert')).toBeNull()
  }
})

it.each([false, true])('rechecks a stale signature opener once and never submits when the client already signed (signed after refresh %s)', async signedAfterRefresh => {
  const value = sessionDetail(sessionDetailData(), directoryId(30), staff)
  value.session.date = '2026-01-01'
  const latest = structuredClone(value)
  latest.session.version++
  latest.session.clientSummary = 'Saved on the other device'
  const beforeSignature = structuredClone(latest)
  latest.session.signoffHistory = [{ id: directoryId(44), kind: 'client', signerName: value.client.name, recordedAt: '2026-01-01T10:00:00Z',
    signature: [[{ x: 0, y: 0 }, { x: 15, y: 16 }, { x: 30, y: 16 }]] }]
  const services = {
    readSessionDetails: vi.fn().mockResolvedValueOnce(value)
      .mockResolvedValueOnce(signedAfterRefresh ? beforeSignature : latest).mockResolvedValue(latest),
    reviewSessionAcknowledgement: vi.fn().mockRejectedValueOnce({ code: 'VERSION_CONFLICT', status: 409 })
      .mockResolvedValue({ reviewed: { signoffs: latest.session.signoffHistory } }),
    sessionService: { signoff: vi.fn(), acknowledge: vi.fn() },
  }
  show(services, { user: { ...staff, role: 'trainer', trainerId: value.session.trainerId }, capabilities: { sessionAcknowledgementWrites: true } })
  await waitFor(() => expect(screen.getByRole('button', { name: 'Client Sign', exact: true })).toBeEnabled())
  fireEvent.click(await screen.findByRole('button', { name: 'Client Sign', exact: true }))
  await screen.findByText('Saved on the other device')
  expect(await screen.findByRole('button', { name: 'View Client Signature' })).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Client Sign' })).toBeNull()
  expect(services.reviewSessionAcknowledgement.mock.calls.map(([input]) => input.expectedVersion)).toEqual([value.session.version, latest.session.version])
  expect(services.readSessionDetails).toHaveBeenCalledTimes(signedAfterRefresh ? 3 : 2)
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.queryByText(/reload/i)).toBeNull()
  expect(services.sessionService.signoff).not.toHaveBeenCalled()
  expect(services.sessionService.acknowledge).not.toHaveBeenCalled()
})

it('retires the export when a recording changed without loading or sharing a replacement', async () => {
  const value = sessionDetail(sessionDetailData(), directoryId(30), staff)
  value.session.date = '2026-01-01'
  value.session.exercisePlan[0].videoAttached = true
  const latest = structuredClone(value)
  latest.session.version++
  latest.session.clientSummary = 'Revised by the Trainer'
  const services = {
    readSessionDetails: vi.fn().mockResolvedValueOnce(value).mockResolvedValue(latest),
    sessionService: { loadVideo: vi.fn().mockRejectedValue({ code: 'VERSION_CONFLICT', status: 409 }) },
  }
  const share = vi.fn()
  vi.spyOn(window, 'navigator', 'get').mockReturnValue({ share, onLine: true })
  show(services, { capabilities: { sessionSummaryWrites: true, sessionMediaWorkflows: true } })
  await waitFor(() => expect(screen.getByRole('button', { name: 'Export Summary', exact: true })).toBeEnabled())
  fireEvent.click(await screen.findByRole('button', { name: 'Export Summary', exact: true }))
  await screen.findByText('Revised by the Trainer')
  expect(services.readSessionDetails).toHaveBeenCalledTimes(2)
  expect(services.readSessionDetails).toHaveBeenLastCalledWith({ id: value.session.id, revalidate: true })
  expect(services.sessionService.loadVideo).toHaveBeenCalledTimes(1)
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.queryByText(/reload/i)).toBeNull()
  expect(share).not.toHaveBeenCalled()
})

it.each(['unrelated', 'overlapping', 'second conflict', 'automatic plan'])('refuses a stale summary review after a change (%s) without authorizing a newer version', async kind => {
  const value = sessionDetail(sessionDetailData(), directoryId(30), staff)
  if (kind === 'automatic plan') value.session.clientSummary = ''
  const latest = structuredClone(value)
  latest.session.version++
  latest.session.outcome.trainerComments = 'New notes'
  if (kind === 'automatic plan') latest.session.exercisePlan[0].name = 'Changed exercise'
  if (kind === 'overlapping') latest.session.clientSummary = 'Another summary'
  const conflict = Object.assign(new Error('Reload before saving.'), { code: 'VERSION_CONFLICT', status: 409 })
  const review = vi.fn().mockRejectedValueOnce(conflict)
  if (kind === 'second conflict') review.mockRejectedValue(conflict)
  else review.mockResolvedValue({ reviewed: { version: latest.session.version } })
  const save = vi.fn().mockResolvedValue({})
  const read = vi.fn().mockResolvedValueOnce(value).mockResolvedValue(latest)
  show({ readSessionDetails: read, reviewSessionSummary: review, sessionService: { saveClientSummary: save } },
    { capabilities: { sessionSummaryWrites: true } })
  await screen.findByText(kind === 'automatic plan' ? /Stored Squat/ : 'Stored client summary', { selector: '.client-summary-copy' })
  const panel = within(document.querySelector('.client-summary-panel'))
  fireEvent.click(panel.getByRole('button', { name: 'Edit' }))
  const field = panel.getByLabelText('Client-facing summary')
  fireEvent.change(field, { target: { value: 'My draft' } })
  fireEvent.click(panel.getByRole('button', { name: 'Save' }))
  const dialog = await screen.findByRole('dialog', { name: 'Save client-facing summary?' })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm' }))
  await waitFor(() => expect(dialog).not.toBeInTheDocument())
  expect(read).toHaveBeenNthCalledWith(2, { id: value.session.id, revalidate: true })
  expect(review).toHaveBeenCalledExactlyOnceWith({ id: value.session.id, expectedVersion: value.session.version })
  expect(save).not.toHaveBeenCalled()
  expect(field).toHaveValue('My draft')
  expect(field).toBeEnabled()
  expect(await screen.findByRole('alert')).toHaveTextContent('The session changed and your edits weren’t saved')
})

it.each([false, true])('keeps the session review cancellable until the returning booking is verified (interrupted %s)', async interrupted => {
  const data = sessionDetail(sessionDetailData(), directoryId(30), staff)
  const gate = Promise.withResolvers()
  const services = {
    readPortalView: vi.fn().mockResolvedValueOnce({ data, scope: conditionalScope }).mockReturnValueOnce(gate.promise),
    reviewSessionSummary: vi.fn(),
  }
  const view = show(services, { conditional: true, capabilities: { sessionSummaryWrites: true } })
  await screen.findByText('Stored client summary')
  const panel = within(document.querySelector('.client-summary-panel'))
  fireEvent.click(panel.getByRole('button', { name: 'Edit', exact: true }))
  const field = panel.getByLabelText('Client-facing summary', { exact: true })
  fireEvent.change(field, { target: { value: 'Unsaved client summary' } })
  fireEvent.click(panel.getByRole('button', { name: 'Save' }))
  const dialog = within(screen.getByRole('dialog'))
  const confirm = dialog.getByRole('button', { name: 'Confirm', description: 'Save Summary' })
  expect(confirm).toBeEnabled()
  await act(async () => view.refresh())
  expect(confirm).toBeDisabled()
  expect(dialog.getByRole('button', { name: 'Cancel' })).toBeEnabled()
  expect(field).toHaveValue('Unsaved client summary')
  if (interrupted) {
    await act(async () => gate.reject(Object.assign(new Error('Temporary read failure'), { status: 503 })))
    expect(confirm).toBeDisabled()
    expect(dialog.getByRole('button', { name: 'Cancel' })).toBeEnabled()
    services.readPortalView.mockResolvedValueOnce({ data, scope: conditionalScope })
    await act(async () => view.refresh())
  } else await act(async () => gate.resolve({ data, scope: conditionalScope }))
  expect(confirm).toBeEnabled()
  expect(services.reviewSessionSummary).not.toHaveBeenCalled()
  expect(services.readPortalView).toHaveBeenCalledTimes(interrupted ? 3 : 2)
  fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }))
  expect(field).toHaveValue('Unsaved client summary')
})

it('rechecks a covering Trainer during editing and withdraws the session only after access is lost', async () => {
  const data = sessionDetail(sessionDetailData(), directoryId(30), staff)
  const user = { ...staff, role: 'trainer', trainerId: data.session.trainerId }
  const subscribers = new Set()
  const services = {
    navigate: vi.fn(),
    readPortalView: vi.fn().mockResolvedValue({ data, scope: conditionalScope }),
    observeRead({ key, onChange }) {
      if (!key.startsWith('view/session/')) return
      subscribers.add(onChange)
      return () => subscribers.delete(onChange)
    },
    reviewSessionSummary: vi.fn(),
  }
  show(services, { user, conditional: true, capabilities: { sessionSummaryWrites: true } })
  await screen.findByText('Stored client summary')
  const panel = within(document.querySelector('.client-summary-panel'))
  fireEvent.click(panel.getByRole('button', { name: 'Edit', exact: true }))
  const field = panel.getByLabelText('Client-facing summary', { exact: true })
  fireEvent.change(field, { target: { value: 'Unsent cover draft' } })
  const wake = () => subscribers.forEach(update => update({ invalidated: true, assignment: true }))
  await act(async () => wake())
  expect(services.readPortalView).toHaveBeenLastCalledWith({ view: 'session', subject: data.session.id, revalidate: true })
  expect(field).toHaveValue('Unsent cover draft')
  expect(field).toBeVisible()
  services.readPortalView.mockRejectedValueOnce({ code: 'READ_SUPERSEDED' })
    .mockRejectedValueOnce(Object.assign(new Error('Denied'), { status: 404, resourceDenied: true }))
  await act(async () => wake())
  expect(services.readPortalView).toHaveBeenCalledTimes(4)
  expect(services.readPortalView).toHaveBeenLastCalledWith({ view: 'session', subject: data.session.id, revalidate: true })
  expect(field).not.toBeInTheDocument()
  expect(screen.getByText('This session is unavailable for your account.')).toBeVisible()
  expect(services.navigate).toHaveBeenCalledExactlyOnceWith('sessions', { replace: true })
  expect(services.reviewSessionSummary).not.toHaveBeenCalled()
})

it('withholds an open cover session on Back until access is checked, even with a fresh cached read', async () => {
  const data = sessionDetail(sessionDetailData(), directoryId(30), staff)
  data.client.package.trainerId = directoryId(98)
  const user = { ...staff, role: 'trainer', trainerId: data.session.trainerId }
  const back = Promise.withResolvers()
  const services = {
    navigate: vi.fn(),
    peekRead: () => ({ value: { data, scope: conditionalScope } }),
    readPortalView: vi.fn().mockReturnValue(back.promise),
  }
  show(services, { user, conditional: true })
  expect(screen.queryByText('Stored client summary')).not.toBeInTheDocument()
  expect(services.readPortalView).toHaveBeenCalledExactlyOnceWith({ view: 'session', subject: data.session.id, revalidate: true })
  await act(async () => back.reject({ status: 404, resourceDenied: true }))
  expect(screen.getByText('This session is unavailable for your account.')).toBeVisible()
  expect(services.navigate).not.toHaveBeenCalled()
})

it.each(['second review', 'submit', 'action only'])('checks the open cover session after a denied %s without replaying a write', async stage => {
  const data = sessionDetail(sessionDetailData(), directoryId(30), staff)
  const updated = structuredClone(data)
  updated.session.version++
  const user = { ...staff, role: 'trainer', trainerId: data.session.trainerId }
  const denied = Object.assign(new Error('Unavailable'), { status: 404 })
  const save = vi.fn().mockRejectedValue(denied)
  const services = {
    navigate: vi.fn(),
    readPortalView: vi.fn().mockResolvedValueOnce({ data, scope: conditionalScope }),
    reviewSessionSummary: vi.fn(),
    sessionService: { saveClientSummary: save },
  }
  if (stage === 'second review') {
    updated.session.clientSummary = 'Other trainer’s summary'
    const fresh = { data: updated, scope: conditionalScope }
    services.readPortalView.mockResolvedValueOnce(fresh).mockResolvedValueOnce(fresh)
    services.reviewSessionSummary.mockRejectedValueOnce({ code: 'VERSION_CONFLICT', status: 409 })
  }
  if (stage === 'submit') services.reviewSessionSummary.mockResolvedValue({ reviewed: { version: data.session.version } })
  else services.reviewSessionSummary.mockRejectedValue(denied)
  if (stage === 'action only') services.readPortalView.mockResolvedValue({ data, scope: conditionalScope })
  else services.readPortalView.mockRejectedValue(denied)
  show(services, { user, conditional: true, capabilities: { sessionSummaryWrites: true } })
  await screen.findByText('Stored client summary')
  const editAndConfirm = async () => {
    const panel = within(document.querySelector('.client-summary-panel'))
    fireEvent.click(panel.getByRole('button', { name: 'Edit' }))
    const field = panel.getByLabelText('Client-facing summary')
    fireEvent.change(field, { target: { value: 'My private draft' } })
    fireEvent.click(panel.getByRole('button', { name: 'Save' }))
    const dialog = await screen.findByRole('dialog', { name: 'Save client-facing summary?' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm' }))
    await waitFor(() => expect(dialog).not.toBeInTheDocument())
    return field
  }
  let field = await editAndConfirm()
  if (stage === 'second review') {
    // A version conflict keeps the first draft and requires a fresh decision.
    expect(services.readPortalView).toHaveBeenCalledTimes(2)
    expect(services.reviewSessionSummary).toHaveBeenCalledExactlyOnceWith({ id: data.session.id, expectedVersion: data.session.version })
    expect(save).not.toHaveBeenCalled()
    expect(field).toHaveValue('My private draft')
    expect(await screen.findByRole('alert')).toHaveTextContent('The session changed and your edits weren’t saved')
    fireEvent.click(within(field.closest('.client-summary-panel')).getByRole('button', { name: 'Cancel' }))
    expect(await screen.findByText(updated.session.clientSummary, { selector: '.client-summary-copy' })).toBeVisible()
    expect(services.reviewSessionSummary).toHaveBeenCalledOnce()
    field = await editAndConfirm()
    expect(services.reviewSessionSummary).toHaveBeenLastCalledWith({ id: data.session.id, expectedVersion: updated.session.version })
  }
  expect(services.readPortalView).toHaveBeenCalledTimes(stage === 'second review' ? 4 : 2)
  expect(services.readPortalView).toHaveBeenLastCalledWith({ view: 'session', subject: data.session.id, revalidate: true })
  expect(services.reviewSessionSummary).toHaveBeenCalledTimes(stage === 'second review' ? 2 : 1)
  expect(save).toHaveBeenCalledTimes(stage === 'submit' ? 1 : 0)
  if (stage === 'action only') {
    expect(field).toHaveValue('My private draft')
    expect(field).toBeEnabled()
    expect(services.navigate).not.toHaveBeenCalled()
  } else {
    expect(field).not.toBeInTheDocument()
    expect(services.navigate).toHaveBeenCalledExactlyOnceWith('sessions', { replace: true })
  }
})

it('shows the winning summary after cancelling a conflict following a successful save in the same view', async () => {
  const data = sessionDetail(sessionDetailData(), directoryId(30), staff)
  const detail = (offset, clientSummary) => ({ scope: conditionalScope, data: { ...data,
    // A refreshed booking can replace the original editor before its close effect runs.
    session: { ...data.session, status: 'completed', version: data.session.version + offset, clientSummary } } })
  const readPortalView = vi.fn().mockResolvedValueOnce({ data, scope: conditionalScope })
    .mockResolvedValueOnce(detail(1, 'Owner first save')).mockResolvedValue(detail(2, 'Trainer won'))
  const reviewSessionSummary = vi.fn().mockResolvedValueOnce({ reviewed: {} })
    .mockRejectedValueOnce(Object.assign(new Error('Changed'), { code: 'VERSION_CONFLICT', status: 409 }))
  const saveClientSummary = vi.fn().mockResolvedValue({})
  show({ readPortalView, reviewSessionSummary, sessionService: { saveClientSummary } },
    { conditional: true, capabilities: { sessionSummaryWrites: true } })
  await screen.findByText('Stored client summary')
  const panel = () => within(document.querySelector('.client-summary-panel'))
  const submit = async text => {
    fireEvent.click(panel().getByRole('button', { name: 'Edit' }))
    fireEvent.change(panel().getByLabelText('Client-facing summary'), { target: { value: text } })
    fireEvent.click(panel().getByRole('button', { name: 'Save' }))
    const dialog = await screen.findByRole('dialog', { name: 'Save client-facing summary?' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm' }))
    await waitFor(() => expect(dialog).not.toBeInTheDocument())
  }
  await submit('Owner first save')
  expect(await screen.findByText('Owner first save', { selector: '.client-summary-copy' })).toBeVisible()
  expect(readPortalView).toHaveBeenCalledTimes(2)
  await submit('Owner second draft')
  expect(await screen.findByRole('alert')).toHaveTextContent(/changed/i)
  expect(panel().getByLabelText('Client-facing summary')).toHaveValue('Owner second draft')
  fireEvent.click(panel().getByRole('button', { name: 'Cancel' }))
  expect(await screen.findByText('Trainer won', { selector: '.client-summary-copy' })).toBeVisible()
  expect(readPortalView).toHaveBeenCalledTimes(4)
  expect(readPortalView).toHaveBeenLastCalledWith({ view: 'session', subject: data.session.id, revalidate: true })
  expect(saveClientSummary).toHaveBeenCalledOnce()
})

it.each([['Client', false], ['Trainer', false], ['Client', true], ['Trainer', true]])('requires review after a %s rename even when the booking version stayed the same (prior renumber %s)', async (role, renumber) => {
  const participant = role.toLowerCase()
  const data = sessionDetail(sessionDetailData(), directoryId(30), staff)
  data.session.date = '2026-01-01'
  const user = { ...staff, name: data.trainer.name, role: 'trainer', trainerId: data.session.trainerId }
  const current = renumber ? { ...data, session: { ...data.session, sessionNumber: 2, version: data.session.version + 1 } } : data
  const updated = { ...current, [participant]: { ...current[participant], name: 'Corrected Name' } }
  // A profile edit can land just before the successful review, including on a version retry.
  let live = data
  const commands = sessionAcknowledgementCommands({ get: async () => {
    live = renumber && live === data ? current : updated
    return { sessionId: data.session.id, version: live.session.version, expected: (live === updated ? 'b' : 'a').repeat(64),
      previousMethod: null, signoffs: [], used: 0, total: 12 }
  } }, async () => ({ user, sessionGeneration: 0 }))
  const services = { readPortalView: vi.fn(async () => ({ data: live, scope: conditionalScope })),
    reviewSessionAcknowledgement: input => commands.review(input, 0), sessionService: { signoff: vi.fn(), acknowledge: vi.fn() } }
  show(services, { conditional: true, user, capabilities: { sessionAcknowledgementWrites: true } })
  await waitFor(() => expect(screen.getByRole('button', { name: `${role} Sign` })).toBeEnabled())
  fireEvent.click(screen.getByRole('button', { name: `${role} Sign` }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Review the updated session before signing')
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(services.readPortalView).toHaveBeenLastCalledWith({ view: 'session', subject: data.session.id, revalidate: true })
  expect(screen.getByRole('button', { name: `View ${role}` })).toHaveTextContent(updated[participant].name)
  fireEvent.click(screen.getByRole('button', { name: `${role} Sign` }))
  await signWhenReady(`Draw ${participant} signature`)
  expect(screen.getByLabelText(`${role} name`)).toHaveValue(updated[participant].name)
  if (role === 'Trainer') expect(screen.getByLabelText('Trainer name')).toBeDisabled()
  expect(services.sessionService.signoff).not.toHaveBeenCalled()
  expect(services.sessionService.acknowledge).not.toHaveBeenCalled()
})

it.each([['Trainer', 'rename'], ['Client', 'another signature'], ['Client', 'renumber']])('rechecks an open %s signature on return after %s', async (role, change) => {
  const data = sessionDetail(sessionDetailData(), directoryId(30), staff)
  data.session.date = '2026-01-01'
  const user = { ...staff, name: data.trainer.name, role: 'trainer', trainerId: data.session.trainerId }
  let live = data
  const reviewed = { sessionId: data.session.id, version: data.session.version, expected: 'a'.repeat(64), signoffs: [] }
  const services = {
    readPortalView: vi.fn(async () => ({ data: live, scope: conditionalScope })),
    reviewSessionAcknowledgement: vi.fn(async () => ({ reviewed })),
    sessionService: { signoff: vi.fn(), acknowledge: vi.fn() },
  }
  const view = show(services, { conditional: true, user, capabilities: { sessionAcknowledgementWrites: true } })
  const opener = () => screen.getByRole('button', { name: role + ' Sign' })
  await waitFor(() => expect(opener()).toBeEnabled())
  fireEvent.click(opener())
  await signWhenReady('Draw ' + role.toLowerCase() + ' signature')
  live = structuredClone(data)
  if (change === 'rename') live.trainer.name = 'Corrected Name'
  if (change === 'another signature') live.session.signoffHistory = [{ id: directoryId(71), kind: 'client',
    signerName: data.client.name, recordedAt: '2026-10-13T06:00:00Z',
    signature: [[{ x: 0, y: 0 }, { x: 15, y: 16 }, { x: 30, y: 16 }]] }]
  if (change === 'renumber') Object.assign(live.session, { sessionNumber: 2, version: data.session.version + 1 })
  await act(async () => view.refresh())
  if (change === 'renumber') {
    expect(screen.getByRole('button', { name: 'Save Signature' })).toBeEnabled()
  } else {
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByText(/Review the updated session before signing/)).toBeVisible()
    if (change === 'rename') expect(screen.getByRole('button', { name: 'View Trainer' })).toHaveTextContent('Corrected Name')
    else expect(screen.getByRole('button', { name: 'View Client Signature' })).toBeVisible()
  }
  expect(services.reviewSessionAcknowledgement).toHaveBeenCalledOnce()
  expect(services.sessionService.signoff).not.toHaveBeenCalled()
  expect(services.sessionService.acknowledge).not.toHaveBeenCalled()
})

it.each(['owner', 'admin'])('keeps Trainer Sign unavailable to the %s when reviewing a client signature', async role => {
  const data = sessionDetail(sessionDetailData(), directoryId(30), staff)
  data.session.date = '2026-01-01'
  const user = { ...staff, role, name: 'Operations' }
  const services = {
    readPortalView: vi.fn().mockResolvedValue({ data, scope: conditionalScope }),
    reviewSessionAcknowledgement: vi.fn().mockResolvedValue({ reviewed: { signoffs: [] } }),
    sessionService: { signoff: vi.fn() },
  }
  show(services, { conditional: true, user, capabilities: { sessionAcknowledgementWrites: true } })
  await waitFor(() => expect(screen.getByRole('button', { name: 'Client Sign' })).toBeEnabled())
  expect(screen.getByRole('button', { name: 'Trainer Sign' })).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: 'Client Sign' }))
  await waitFor(() => expect(screen.getByLabelText('Client name')).toBeEnabled())
  expect(screen.getByLabelText('Client name')).toHaveValue(data.client.name)
  expect(services.sessionService.signoff).not.toHaveBeenCalled()
})

it.each([false, true])('retains a single rejection banner when a conflicting signoff refresh remounts the session (conditional %s)', async conditional => {
  const data = sessionDetail(sessionDetailData(), directoryId(30), staff)
  data.session.date = '2026-01-01'
  const updated = { ...data, session: { ...data.session, version: data.session.version + 1, status: 'cancelled' } }
  let cancelled = false
  const services = {
    readSessionDetails: vi.fn(async () => cancelled ? updated : data),
    readPortalView: vi.fn(async () => cancelled
      ? { data: updated, scope: { ...conditionalScope, authority: 'b'.repeat(64) } }
      : { data, scope: conditionalScope }),
    reviewSessionAcknowledgement: vi.fn().mockResolvedValue({ reviewed: { signoffs: [] } }),
    sessionService: { signoff: vi.fn(async () => {
      cancelled = true
      throw Object.assign(new Error('Booking changed'), { code: 'state_conflict', status: 409 })
    }) },
  }
  show(services, { conditional, capabilities: { sessionAcknowledgementWrites: true } })
  await waitFor(() => expect(screen.getByRole('button', { name: 'Client Sign' })).toBeEnabled())
  fireEvent.click(screen.getByRole('button', { name: 'Client Sign' }))
  await signWhenReady('Draw client signature')
  fireEvent.click(screen.getByRole('button', { name: 'Save Signature' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('The session changed and your edits weren’t saved')
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Client Sign' })).toBeNull()
  expect(services.sessionService.signoff).toHaveBeenCalledOnce()
})

it('requires fresh review when another device changes signing evidence', async () => {
  const value = sessionDetail(sessionDetailData(), directoryId(30), staff)
  value.session.date = '2026-01-01'
  const latest = structuredClone(value)
  latest.session.version++
  latest.session.clientSummary = 'Saved on the other device'
  latest.session.exercisePlan[0].name = 'New movement'
  const services = {
    readSessionDetails: vi.fn().mockResolvedValueOnce(value).mockResolvedValue(latest),
    reviewSessionAcknowledgement: vi.fn().mockRejectedValueOnce({ code: 'VERSION_CONFLICT', status: 409 })
      .mockResolvedValue({ reviewed: { signoffs: [] } }),
    sessionService: { signoff: vi.fn(), acknowledge: vi.fn() },
  }
  show(services, { user: { ...staff, role: 'trainer', trainerId: value.session.trainerId }, capabilities: { sessionAcknowledgementWrites: true } })
  await waitFor(() => expect(screen.getByRole('button', { name: 'Client Sign', exact: true })).toBeEnabled())
  fireEvent.click(screen.getByRole('button', { name: 'Client Sign', exact: true }))
  expect(await screen.findByText('Saved on the other device')).toBeVisible()
  expect(await screen.findByText(/Review the updated session before signing/)).toBeVisible()
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(services.sessionService.signoff).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Client Sign', exact: true }))
  await screen.findByRole('textbox', { name: 'Client name' })
  expect(services.reviewSessionAcknowledgement).toHaveBeenLastCalledWith(expect.objectContaining({ expectedVersion: latest.session.version }))
})

it('keeps a locally rejected signer name editable and allows closing without a pending save', async () => {
  const value = sessionDetail(sessionDetailData(), directoryId(30), staff)
  value.session.date = '2026-01-01'
  const reviewed = { sessionId: value.session.id, version: value.session.version, expected: 'a'.repeat(64),
    signoffs: [], previousMethod: null, used: 3, total: 12 }
  const http = { post: vi.fn(), get: vi.fn().mockResolvedValue(reviewed) }
  const commands = sessionAcknowledgementCommands(http, async () => ({ user: staff, sessionGeneration: 0 }))
  const services = { readSessionDetails: vi.fn().mockResolvedValue(value), reviewSessionAcknowledgement: commands.review,
    sessionService: { signoff: commands.sign } }
  show(services, { user: { ...staff, role: 'trainer', trainerId: value.session.trainerId }, capabilities: { sessionAcknowledgementWrites: true } })
  await waitFor(() => expect(screen.getByRole('button', { name: 'Client Sign', exact: true })).toBeEnabled())
  fireEvent.click(screen.getByRole('button', { name: 'Client Sign', exact: true }))
  await signWhenReady('Draw client signature')
  const name = screen.getByRole('textbox', { name: 'Client name' })
  fireEvent.change(name, { target: { value: 'a'.repeat(201) } })
  const save = screen.getByRole('button', { name: 'Save Signature' })
  expect(save).toBeDisabled()
  expect(screen.getByRole('alert')).toHaveTextContent('Enter a signer name of up to 200 characters.')
  expect(name).toHaveValue('a'.repeat(201))
  expect(name).toBeEnabled()
  fireEvent.change(name, { target: { value: 'a'.repeat(200) } })
  expect(save).toBeEnabled()
  const cancel = within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel', exact: true })
  expect(cancel).toBeEnabled()
  fireEvent.click(cancel)
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(http.post).not.toHaveBeenCalled()
})

it('keeps a recovered booking tied to its original save even if another view confirms it before the next render', async () => {
  const value = sessionDetail(sessionDetailData(), directoryId(30), staff)
  const sessionId = value.session.id
  const patch = { date: value.session.date, from: '14:00', to: '15:00', trainerId: value.session.trainerId }
  const reviewed = { id: sessionId, version: value.session.version }
  let retained = { sessionId, reviewed, patch }
  const updateDetails = vi.fn().mockResolvedValue({})
  const services = {
    readSessionDetails: vi.fn().mockResolvedValue(value), reviewSessionBooking: vi.fn(),
    peekRecovery: ({ resource }) => resource === 'booking' ? retained : null,
    sessionService: { updateDetails },
  }
  const view = show(services, { capabilities: { sessionBookingWrites: true } })
  await screen.findByText('Stored instruction')
  const panel = within(document.querySelector('.session-overview-panel'))
  fireEvent.click(panel.getByRole('button', { name: 'Edit', exact: true }))
  retained = null
  await act(async () => view.refresh())
  expect(screen.getByLabelText('Session start time', { exact: true })).toHaveValue(patch.from)
  expect(screen.getByLabelText('Session end time', { exact: true })).toHaveValue(patch.to)
  expect(screen.getByLabelText('Session start time', { exact: true })).toBeDisabled()
  fireEvent.click(panel.getByRole('button', { name: 'Save' }))
  const confirmation = await screen.findByRole('dialog', { name: 'Save session details?' })
  fireEvent.click(within(confirmation).getByRole('button', { name: 'Confirm', description: 'Save Changes', exact: true }))
  await waitFor(() => expect(updateDetails).toHaveBeenCalledWith({ sessionId, patch, reviewed, retryOnly: true }))
  expect(services.reviewSessionBooking).not.toHaveBeenCalled()
})

it.each(['review', 'refresh'])('releases summary confirmation after a stalled %s without a late or repeated POST', async phase => {
  const detail = sessionDetailData()
  const sessionId = detail.session.id
  const draft = 'Reviewed coaching note'
  const gate = Promise.withResolvers()
  const submitted = []
  const stalled = []
  const fetchImpl = async (url, { signal, method, body }) => {
    const path = new URL(url).pathname
    if (path === '/me') return jsonResponse(sessionInfo())
    const delayed = value => ({
      ...jsonResponse(value),
      async json() {
        // A delayed response body may still arrive after the transport was aborted.
        stalled.push(signal)
        await gate.promise
        return value
      },
    })
    if (path === '/api/sessions/' + sessionId + '/summary-review') {
      const review = { sessionId, version: 1, expected: 'a'.repeat(64), summary: detail.clientSummary }
      return phase === 'review' ? delayed(review) : jsonResponse(review)
    }
    if (method === 'POST' && path === '/api/sessions/' + sessionId + '/summary') {
      submitted.push(JSON.parse(body).summary)
      return jsonResponse({ sessionId, version: 2, summary: draft, savedAt: '2026-10-13T06:12:00Z' })
    }
    if (path === '/api/sessions/' + sessionId + '/details') return submitted.length
      ? delayed({ ...detail, session: { ...detail.session, version: 2 }, clientSummary: draft })
      : jsonResponse(detail)
    throw new Error('Unexpected request ' + path)
  }
  const services = createConfiguredPortalServices({ mode: 'api', fetchImpl }).forSession(0)
  show(services, { capabilities: { sessionSummaryWrites: true } })
  await screen.findByText('Stored client summary')
  const panel = within(document.querySelector('.client-summary-panel'))
  fireEvent.click(panel.getByRole('button', { name: 'Edit' }))
  const field = panel.getByLabelText('Client-facing summary')
  fireEvent.change(field, { target: { value: draft } })
  fireEvent.click(panel.getByRole('button', { name: 'Save' }))
  const dialog = await screen.findByRole('dialog', { name: 'Save client-facing summary?' })
  const confirm = within(dialog).getByRole('button', { name: 'Confirm' })
  vi.useFakeTimers()
  try {
    await act(async () => { fireEvent.click(confirm); await vi.advanceTimersByTimeAsync(1) })
    expect(confirm).toBeDisabled()
    expect(confirm.querySelector('.saving-spinner')).toBeVisible()
    expect(stalled).toHaveLength(1)
    await act(async () => vi.advanceTimersByTimeAsync(15000))
    if (phase === 'refresh') await act(async () => vi.advanceTimersByTimeAsync(15000))
    expect(dialog).not.toBeInTheDocument()
    expect(stalled).toHaveLength(phase === 'review' ? 1 : 2)
    expect(stalled.every(signal => signal?.aborted)).toBe(true)
    if (phase === 'review') {
      expect(field).toHaveValue(draft)
      expect(field).toBeEnabled()
      expect(screen.getByRole('alert')).toBeVisible()
    } else expect(screen.getByRole('alert')).toHaveTextContent(/changes were saved/i)
  } finally {
    await act(async () => { gate.resolve(); await vi.advanceTimersByTimeAsync(1) })
    vi.useRealTimers()
  }
  expect(submitted).toEqual(phase === 'review' ? [] : [draft])
})

it.each(['removed', 'retained', 'no recording'])('reports the saved exercise plan and only actual recording removals (%s)', async mode => {
  const data = sessionDetail(sessionDetailData(), directoryId(30), staff)
  const item = { ...data.session.exercisePlan[0], videoAttached: mode !== 'no recording' }
  data.session.exercisePlan = [item]
  const reviewed = { items: [item], sessionId: data.session.id, version: data.session.version }
  const saved = mode === 'retained' ? [{ ...item, weight: '20 kg' }] : []
  const result = { ...data, session: { ...data.session, version: data.session.version + 1, exercisePlan: saved } }
  const notice = vi.fn()
  const saveExercisePlan = vi.fn(async () => ({ items: saved }))
  show({
    readSessionDetails: vi.fn().mockResolvedValueOnce(data).mockResolvedValue(result),
    reviewSessionPlan: vi.fn(async () => ({ reviewed })),
    sessionService: { saveExercisePlan },
  }, { capabilities: { sessionPlanWrites: true } }, notice)
  fireEvent.click(await screen.findByRole('button', { name: 'Edit exercise plan' }))
  if (mode === 'retained') fireEvent.change(screen.getByLabelText('Exercise 1 weight'), { target: { value: '20 kg' } })
  else fireEvent.click(screen.getByRole('button', { name: 'Remove exercise 1 from plan' }))
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  const dialog = await screen.findByRole('dialog', { name: 'Save exercise plan?' })
  expect(notice).not.toHaveBeenCalled()
  fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm' }))
  await waitFor(() => expect(notice).toHaveBeenCalledOnce())
  expect(saveExercisePlan).toHaveBeenCalledOnce()
  expect(notice).toHaveBeenCalledWith(mode === 'removed'
    ? { tone: 'warning', message: 'Exercise plan saved and video removed.' }
    : { tone: 'success', message: 'Exercise plan saved.' })
})

it.each([false, true])('announces replacing a plan with Previous Plan once (recording %s)', async videoAttached => {
  const data = sessionDetail(sessionDetailData(), directoryId(30), staff)
  const item = { ...data.session.exercisePlan[0], videoAttached }
  data.session.exercisePlan = [item]
  const target = { items: [item], version: data.session.version }
  const source = { date: '2026-01-01', items: [{ ...item, id: 'earlier', videoAttached: false }] }
  const notice = vi.fn()
  const copyPreviousPlan = vi.fn(async () => ({ items: source.items }))
  show({
    readSessionDetails: async () => data,
    sessionService: { previousPlanFor: async () => ({ target, source }), copyPreviousPlan },
  }, { capabilities: { sessionPlanWrites: true } }, notice)
  fireEvent.click(await screen.findByRole('button', { name: 'Edit exercise plan' }))
  fireEvent.click(screen.getByRole('button', { name: 'Previous Plan' }))
  const dialog = await screen.findByRole('dialog', { name: 'Previous exercise plan' })
  expect(notice).not.toHaveBeenCalled()
  fireEvent.click(await within(dialog).findByRole('button', { name: 'Replace Plan' }))
  await waitFor(() => expect(notice).toHaveBeenCalledOnce())
  expect(copyPreviousPlan).toHaveBeenCalledOnce()
  expect(notice).toHaveBeenCalledWith(videoAttached
    ? { tone: 'warning', message: 'Exercise plan saved and video removed.' }
    : { tone: 'success', message: 'Previous exercise plan copied.' })
})

it('fills a deferred Trainer using Edit without a false profile link or a second deferral option', async () => {
  const raw = sessionDetailData()
  raw.session.trainerId = raw.trainer = null
  const value = sessionDetail(raw, directoryId(30), staff)
  const replacement = { id: directoryId(99), name: 'Replacement', version: 1 }
  const updateDetails = vi.fn().mockResolvedValue({})
  const services = {
    readSessionDetails: vi.fn().mockResolvedValue(value),
    reviewSessionBooking: vi.fn(async () => ({ reviewed: { trainers: [replacement], expected: 1 } })),
    sessionService: { updateDetails },
  }
  show(services, { capabilities: { sessionBookingWrites: true, sessionAcknowledgementWrites: true } })
  await screen.findByText('Stored client summary')
  const panel = within(document.querySelector('.session-overview-panel'))
  expect(panel.getByText('Needs trainer').closest('button')).toBeNull()
  expect(screen.queryByRole('button', { name: /sign off|no.show/i })).toBeNull()
  fireEvent.click(panel.getByRole('button', { name: 'Edit' }))
  const field = panel.getByLabelText('Session trainer')
  expect(field).toHaveValue('')
  fireEvent.keyDown(field, { key: 'ArrowDown' })
  const menu = within(screen.getByRole('listbox'))
  fireEvent.click(await menu.findByRole('option', { name: replacement.name }))
  expect([...field.options].map(o => o.text)).not.toContain('Assign Later')
  fireEvent.click(panel.getByRole('button', { name: 'Save' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Confirm' }))
  await waitFor(() => expect(updateDetails).toHaveBeenCalledOnce())
  expect(updateDetails.mock.calls[0][0].patch).toMatchObject({ trainerId: replacement.id, date: value.session.date, from: value.session.from, to: value.session.to })
})
