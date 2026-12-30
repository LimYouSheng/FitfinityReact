import { render } from '../../test/renderWithNotifications.jsx'
import { browserReportService } from '../../services/reportService.js'
import { drawSignature } from '../../test/drawSignature.js'
import { signatureFixture } from '../../test/fixtures/signature.js'
import { mockPolicy } from '../../data/mockPolicy.js'
import { StrictMode } from 'react'
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ActionConfirmationProvider } from '../../components/ActionConfirmationProvider.jsx'
import AppShell from '../../components/AppShell.jsx'
import { EditGuardProvider } from '../../components/EditGuardProvider.jsx'
import SessionDetailsPage from './SessionDetailsPage.jsx'
import SessionDetailsRoute from './SessionDetailsRoute.jsx'
import { PortalData } from '../../hooks/usePortalData.js'
import { mockDb } from '../../services/mockDb.js'
import { mockPortalAdapter } from '../../services/mockPortalAdapter.js'
import { createPortalServices } from '../../services/portalService.js'
import { MOCK_SESSION_KEY } from '../../services/authService.js'

vi.mock('./portableVideo.js', () => ({ portableVideo: async blob => blob }))

beforeEach(() => {
  vi.spyOn(browserReportService, 'sessionFile').mockResolvedValue(new File(['%PDF-1.4'], 'amanda-session-4-summary.pdf', { type: 'application/pdf' }))
})
async function shareButton() {
  const button = await screen.findByRole('button', { name: 'Share PDF', exact: true })
  await waitFor(() => expect(button).toBeEnabled())
  return button
}

const session = {
  id: 's1',
  clientId: 'c1',
  trainerId: 't1',
  date: '2026-09-02',
  from: '18:00',
  to: '19:00',
  sessionNumber: 4,
  packageTotal: 12,
  packageId: 'current',
  status: 'planned',
  exercisePlan: [],
}
const client = { id: 'c1', package: { id: 'current', total: 12, startDate: '2026-09-01', endDate: '2026-12-31' }, name: 'Amanda Lim', phone: { countryCode: '+65', number: '90001122' } }
const trainer = { id: 't1', name: 'Marcus Tan', status: 'active' }
const trainers = [trainer, { id: 't2', name: 'Rachel Ong', status: 'active' }]

async function signWhenReady(label) {
  const pad = await screen.findByRole('img', { name: label })
  await waitFor(() => expect(pad).toHaveAttribute('aria-disabled', 'false'))
  drawSignature(pad)
}

function renderDetails(overrides = {}) {
  const signoffs = []
  const props = {
    onBeginAcknowledgement: vi.fn(async () => ({ signoffs: [...signoffs] })),
    onSaveSignoff: vi.fn(async value => { const saved = { ...value, id: `sign-${value.kind}`, recordedAt: new Date().toISOString() }; signoffs.push(saved); return saved }),
    user: { id: 'u-marcus', name: 'Marcus Tan', role: 'trainer', trainerId: 't1' },
    session,
    client,
    trainer,
    trainers,
    onOpenClient: vi.fn(),
    onOpenTrainer: vi.fn(),
    onSavePlan: vi.fn(),
    onAcknowledge: vi.fn(),
    onSaveOutcome: vi.fn(),
    onSaveClientSummary: vi.fn(),
    onMarkWhatsAppOpened: vi.fn(),
    onSaveDetails: vi.fn(),
    onRequestTimeChange: vi.fn(),
    onRequestTrainerChange: vi.fn(),
    ...overrides,
  }

  render(
    <StrictMode>
      <ActionConfirmationProvider>
        <EditGuardProvider>
          <AppShell
            user={props.user}
            users={[props.user]}
            userId={props.user.id}
            route="sessions"
            messages={[]}
            onRoute={vi.fn()}
            onUserChange={vi.fn()}
            onReset={vi.fn()}
          >
            <SessionDetailsPage policy={mockPolicy} {...props} />
          </AppShell>
        </EditGuardProvider>
      </ActionConfirmationProvider>
    </StrictMode>,
  )

  return props
}

it.each([
  [true, {}, 'Client pending'],
  [false, { awaitingFirstSignIn: true }, 'Trainer pending'],
  [false, { onboardingPending: true }, 'Trainer pending'],
  [true, { onboardingPending: true }, 'Client & trainer pending'],
  [true, { awaitingFirstSignIn: true }, 'Client & trainer pending'],
])('shows one onboarding badge for intake %s, trainer %o and retains signing authority', (intakePending, flags, label) => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-09-02T10:00:00Z'))
  renderDetails({ user: { id: 'u-owner', role: 'owner' }, client: { ...client, intakePending }, trainer: { ...trainer, ...flags } })
  expect(screen.getByText(label)).toHaveClass('status-badge', 'amber')
  expect(screen.getAllByText(/pending/i)).toHaveLength(1)
  expect(screen.getByRole('button', { name: 'Client Sign' })).toBeEnabled()
  expect(screen.getByRole('button', { name: 'Trainer Sign' })).toBeDisabled()
})

it('moves one combined onboarding badge into the overview header when the tablet turns landscape', () => {
  const originalMatch = window.matchMedia
  const layout = new EventTarget()
  layout.matches = false
  vi.spyOn(window, 'matchMedia').mockImplementation(query =>
    query.includes('orientation: landscape') ? layout : originalMatch(query))
  renderDetails({ client: { ...client, intakePending: true }, trainer: { ...trainer, onboardingPending: true } })
  const heading = screen.getByRole('heading', { name: 'Session Overview' }).closest('.section-head')
  const badge = () => screen.getByText('Client & trainer pending')
  expect(heading).not.toContainElement(badge())
  for (const wide of [true, false]) {
    act(() => {
      layout.matches = wide
      layout.dispatchEvent(new Event('change'))
    })
    expect(heading.contains(badge())).toBe(wide)
    expect(document.querySelector('.session-overview-panel')).toContainElement(badge())
    expect(screen.getAllByText(/pending/i)).toHaveLength(1)
  }
})

it('keeps inactive client sessions viewable while blocking edit, signature, requests and summary export for both roles', () => {
  for (const role of ['owner', 'trainer']) {
    const props = renderDetails({ user: { id: `u-${role}`, role, trainerId: 't1' }, client: { ...client, status: 'inactive' } })
    expect(screen.getByText('Client inactive', { exact: true })).toBeVisible()
    for (const button of screen.queryAllByRole('button', { name: /^(Edit|Request Time Change|Request Trainer Change)$/ })) expect(button).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Client Sign', exact: true })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Export Summary' })).toBeDisabled()
    for (const [label, name, open] of [['Client', client.name, props.onOpenClient], ['Trainer', trainer.name, props.onOpenTrainer]]) {
      const row = screen.getByRole('button', { name: 'View ' + label })
      expect(row).toHaveClass('session-overview-item')
      const elements = [row.querySelector('.session-fact-label'), row.querySelector('strong'), row.querySelector('svg'), row]
      expect(elements[0]).toHaveTextContent(label)
      expect(elements[1]).toHaveTextContent(name)
      for (const target of elements) fireEvent.click(target)
      expect(open).toHaveBeenCalledTimes(elements.length)
    }
    expect(props.onAcknowledge).not.toHaveBeenCalled()
    cleanup()
  }
})

it('shows package inactivity under Package Details and locks its sessions for the owner', () => {
  const purchased = { id: 'past', name: 'Past Strength Package', status: 'inactive', total: 24, used: 7,
    startDate: '2026-06-01', endDate: '2026-11-27', sessionsPerWeek: 2, validityDays: 180 }
  const current = { ...purchased, id: 'current', status: 'active', name: 'Current PT Package', total: 12, used: 3,
    startDate: '2026-12-01', endDate: '2027-02-28', sessionsPerWeek: 1, validityDays: 90 }
  for (const linked of [purchased, current]) {
    renderDetails({ user: { id: 'u-owner', role: 'owner' }, session: { ...session, packageId: linked.id, packageTotal: 99 },
      client: { ...client, package: current, packageHistory: [purchased] } })
    const details = screen.getByLabelText('Session package details')
    expect(details).toHaveTextContent(`${linked.name} · Session 4 / ${linked.total}`)
    expect(details).not.toHaveTextContent(/completed|remaining|weekly|days/)
    const dates = details.querySelectorAll('time')
    expect(dates[0]).toHaveAttribute('datetime', linked.startDate)
    expect(dates[1]).toHaveAttribute('datetime', linked.endDate)
    expect(dates[0].closest('.session-package-summary')).toContainElement(details.querySelector('strong'))
    expect(details).not.toHaveTextContent('/ 99')
    if (linked === purchased) {
      expect(details).toHaveTextContent('01/06/2026 – 27/11/2026')
      expect(details).toHaveTextContent('Package inactive')
      expect(screen.queryByRole('button', { name: 'Client Sign', exact: true })).not.toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Export Summary' })).toBeDisabled()
    } else expect(details).toHaveTextContent('01/12/2026 – 28/02/2027')
    cleanup()
  }
  renderDetails({ session: { ...session, packageId: 'unknown' }, client: { ...client, package: current } })
  expect(screen.getByLabelText('Session package details')).toHaveTextContent('Package details unavailable')
})

it('keeps duration in the client summary and only the saved text in Personal Notes', () => {
  renderDetails({ session: { ...session, from: '18:00', to: '19:45', outcome: { durationMinutes: 60, trainerComments: 'Preserved' } } })
  const notes = document.querySelector('.session-outcome-panel')
  expect(notes).toHaveTextContent('Preserved')
  expect(notes).not.toHaveTextContent(/duration|minutes/i)
  expect(document.querySelector('.client-summary-copy')).toHaveTextContent('Session duration: 105 minutes')
  fireEvent.click(within(document.querySelector('.session-outcome-panel')).getByRole('button', { name: 'Edit' }))
  expect(within(notes).getByRole('textbox', { name: 'Personal notes' })).toHaveValue('Preserved')
  expect(notes.querySelectorAll('textarea, input')).toHaveLength(1)
  expect(notes).not.toHaveTextContent(/duration|minutes/i)
})

it('requires a future, valid interval for an owner scheduling an open session', () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-09-02T04:00:00Z'))
  const props = renderDetails({
    user: { id: 'owner', role: 'owner', name: 'Owner' },
    session: { ...session, date: null, from: null, to: null, scheduleState: 'open' },
  })
  const panel = within(document.querySelector('.session-overview-panel'))
  fireEvent.click(panel.getByRole('button', { name: 'Edit' }))
  const save = panel.getByRole('button', { name: 'Save' })
  expect(save).toBeDisabled()
  const date = panel.getByLabelText('Session date')
  expect(date).toHaveAttribute('min', '2026-09-02')
  fireEvent.change(date, { target: { value: '2026-09-02' } })
  fireEvent.change(panel.getByLabelText('Session end time'), { target: { value: '13:00' } })
  const start = panel.getByLabelText('Session start time')
  fireEvent.change(start, { target: { value: '12:00' } })
  expect(panel.getByRole('alert')).toHaveTextContent('in the future')
  expect(save).toBeDisabled()
  fireEvent.change(start, { target: { value: '12:01' } })
  expect(save).toBeEnabled()
  const end = panel.getByLabelText('Session end time')
  fireEvent.change(start, { target: { value: '23:00' } })
  fireEvent.change(end, { target: { value: '00:01' } })
  expect(save).toBeDisabled()
  fireEvent.change(end, { target: { value: '00:00' } })
  expect(end).toHaveValue('00:00')
  expect(date).toHaveValue('02/09/2026')
  expect(save).toBeEnabled()
  expect(props.onSaveDetails).not.toHaveBeenCalled()
})

describe('session detail confirmations', () => {
  it('opens the API confirmation after reviewing a time change', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-09-02T04:00:00Z'))
    const props = renderDetails()
    const request = within(document.querySelector('.session-overview-panel'))
    fireEvent.click(request.getByRole('button', { name: 'Edit' }))
    expect(screen.queryByRole('button', { name: /Change Date & Time|Change Trainer/ })).toBeNull()
    expect(request.getByLabelText('Requested session date')).toHaveAttribute('min', '2026-09-02')
    expect(request.getByLabelText('Requested start time')).toHaveAttribute('min', '12:00')
    fireEvent.change(request.getByLabelText('Requested session date'), { target: { value: '2026-09-01' } })
    expect(request.getByRole('button', { name: 'Save' })).toBeDisabled()
    expect(request.getByRole('alert')).toHaveTextContent('in the future')
    fireEvent.change(request.getByLabelText('Requested session date'), { target: { value: '2026-09-02' } })
    fireEvent.change(request.getByLabelText('Requested start time'), { target: { value: '12:00' } })
    expect(request.getByRole('button', { name: 'Save' })).toBeDisabled()
    fireEvent.change(request.getByLabelText('Requested start time'), { target: { value: '12:01' } })
    expect(request.getByRole('button', { name: 'Save' })).toBeEnabled()
    fireEvent.change(request.getByLabelText('Requested session date'), { target: { value: '2026-09-04' } })
    expect(request.getByLabelText('Requested start time')).not.toHaveAttribute('min')
    fireEvent.click(request.getByRole('button', { name: 'Save' }))
    expect(screen.queryByRole('dialog', { name: 'Request Time Change' })).not.toBeInTheDocument()
    expect(screen.getByRole('dialog', { name: 'Change session time?' })).toBeVisible()
    await act(async () => {
      fireEvent.click(within(screen.getByRole('dialog', { name: 'Change session time?' })).getByRole('button', { name: 'Cancel' }))
    })
    await waitFor(() => expect(request.getByLabelText('Requested session date')).toBeVisible())
    fireEvent.click(request.getByRole('button', { name: 'Save' }))
    vi.setSystemTime(new Date('2026-09-02T10:00:00Z'))
    await act(async () => {
      fireEvent.click(within(screen.getByRole('dialog', { name: 'Change session time?' })).getByRole('button', { name: 'Confirm', description: 'Save Changes' }))
    })
    await waitFor(() => expect(request.getByLabelText('Requested session date')).toBeVisible())
    expect(request.getByRole('alert')).toHaveTextContent('before the session starts')
    expect(props.onRequestTimeChange).not.toHaveBeenCalled()
    fireEvent.click(request.getByRole('button', { name: 'Cancel' }))
    fireEvent.click(request.getByRole('button', { name: 'Edit' }))
    expect(request.getByLabelText('Requested session date')).toBeDisabled()
    for (const status of ['completed', 'cancelled']) {
      cleanup()
      renderDetails({ session: { ...session, date: '2026-09-04', status } })
      expect(within(document.querySelector('.session-overview-panel')).getByRole('button', { name: 'Edit', exact: true })).toBeDisabled()
    }
  })

  it('locks both inline fields until the original request settles', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-09-02T04:00:00Z'))
    let finish
    renderDetails({ onRequestTimeChange: () => new Promise(resolve => { finish = resolve }) })
    const overview = within(document.querySelector('.session-overview-panel'))
    fireEvent.click(overview.getByRole('button', { name: 'Edit' }))
    fireEvent.change(overview.getByLabelText('Requested session date'), { target: { value: '2026-09-04' } })
    expect(overview.getByLabelText('Requested replacement trainer')).toBeDisabled()
    fireEvent.click(overview.getByRole('button', { name: 'Save' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm', description: 'Save Changes' }))
    await waitFor(() => expect(finish).toBeTypeOf('function'))
    expect(overview.getByLabelText('Requested session date')).toBeDisabled()
    expect(overview.getByLabelText('Requested replacement trainer')).toBeDisabled()
    await act(async () => finish())
    fireEvent.click(overview.getByRole('button', { name: 'Edit' }))
    expect(overview.getByLabelText('Requested replacement trainer')).toBeEnabled()
    expect(overview.getByRole('button', { name: 'Save' })).toBeDisabled()
  })

  it.each([false, true])('saves client then trainer signatures with completion when intakePending is %s, without requiring duration or WhatsApp', async intakePending => {
    const props = renderDetails({ client: { ...client, intakePending }, session: { ...session, outcome: { durationMinutes: 0 }, whatsappOpenedAt: null } })
    expect([...document.querySelectorAll('.panel h2')].map(heading => heading.textContent)).toEqual(['Session Overview', 'Exercise Plan', 'Personal Notes', 'Client-Facing Summary', 'Acknowledgement'])
    fireEvent.click(screen.getByRole('button', { name: 'Client Sign' }))
    await signWhenReady('Draw client signature')
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save Signature' })))
    await waitFor(() => expect(props.onSaveSignoff).toHaveBeenCalledOnce())
    expect(props.onAcknowledge).not.toHaveBeenCalled()
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: 'Trainer Sign' }))
    await signWhenReady('Draw trainer signature')
    expect(screen.getByLabelText('Trainer name')).toBeDisabled()
    expect(screen.getByLabelText('Trainer name')).toHaveValue('Marcus Tan')
    const signature = screen.getByRole('dialog', { name: 'Trainer signature' })
    expect(signature).toHaveTextContent('one package credit')
    fireEvent.click(within(signature).getByRole('button', { name: 'Complete Session' }))
    expect(screen.queryByRole('dialog', { name: 'Complete this session?' })).toBeNull()
    expect(props.onSaveSignoff).toHaveBeenCalledOnce()
    await waitFor(() => expect(props.onAcknowledge).toHaveBeenCalledOnce())
    expect(props.onAcknowledge).toHaveBeenCalledWith(expect.objectContaining({ method: 'signature', signerName: 'Amanda Lim', trainerSignature: expect.any(Array) }))
    expect(props.onSaveOutcome).not.toHaveBeenCalled()
    expect(props.onMarkWhatsAppOpened).not.toHaveBeenCalled()
  })

  it('shows the credit impact of no-show and allows cancellation before signing', async () => {
    const props = renderDetails({ onBeginAcknowledgement: vi.fn(async () => ({ signoffs: [{ kind: 'trainer', signerName: 'Marcus Tan', signature: signatureFixture }] })) })
    fireEvent.click(screen.getByRole('button', { name: 'Trainer Sign' }))
    const review = await screen.findByRole('dialog', { name: 'Trainer signature' })
    await signWhenReady('Draw trainer signature')
    expect(within(review).getByRole('button', { name: 'Complete Session', exact: true })).toBeDisabled()
    fireEvent.click(within(review).getByRole('checkbox', { name: 'Record late / no-show instead' }))
    expect(review).toHaveTextContent('one package credit')
    expect(within(review).getByRole('button', { name: 'Complete Session' })).toBeEnabled()
    fireEvent.click(within(review).getByRole('button', { name: 'Cancel', exact: true }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(props.onAcknowledge).not.toHaveBeenCalled()
  })

  it('shows preserved acknowledgement timestamps and a read-only signature while no-show can only be corrected to a signature', async () => {
    const noShow = { method: 'late_no_show', recordedAt: '2026-09-02T04:00:00.000Z', recordedBy: { id: 'u-marcus', name: 'Marcus Tan', role: 'trainer' }, note: 'Pressed no-show by mistake' }
    const signoffHistory = [{ kind: 'trainer', signerName: 'Marcus Tan', signature: signatureFixture, recordedAt: noShow.recordedAt }]
    const props = renderDetails({ session: { ...session, status: 'completed', acknowledgement: noShow, acknowledgementHistory: [noShow], signoffHistory } })
    fireEvent.click(screen.getByRole('button', { name: 'Correct' }))
    const signing = within(await screen.findByRole('dialog', { name: 'Client signature' }))
    expect(signing.getByRole('button', { name: 'Save Signature' })).toBeDisabled()
    expect(signing.queryByRole('button', { name: 'Record late / no-show instead' })).not.toBeInTheDocument()
    expect(signing.queryByLabelText('Acknowledgement note')).not.toBeInTheDocument()
    await signWhenReady('Draw client signature')
    fireEvent.click(signing.getByRole('button', { name: 'Save Signature' }))
    await waitFor(() => expect(props.onAcknowledge).toHaveBeenCalledTimes(1))
    expect(props.onAcknowledge.mock.calls[0][0]).toEqual({ method: 'signature', signerName: 'Amanda Lim', signature: expect.any(Array), note: '' })
    cleanup()

    const signed = { method: 'signature', signerName: 'Amanda Lim', signature: signatureFixture, recordedAt: '2026-09-02T04:10:00.000Z', recordedBy: noShow.recordedBy }
    renderDetails({ session: { ...session, status: 'completed', acknowledgement: signed, acknowledgementHistory: [noShow, signed], signoffHistory } })
    const panel = document.querySelector('.session-acknowledgement-panel')
    expect([...panel.querySelectorAll('time')].map(time => time.dateTime)).toEqual([signed.recordedAt, noShow.recordedAt])
    expect(panel.querySelectorAll('.exercise-video-saved-badge')).toHaveLength(2)
    expect(panel.querySelector('.status-badge')).toBeNull()
    expect(within(panel).getAllByRole('button')).toHaveLength(2)
    fireEvent.click(screen.getByRole('button', { name: 'View Trainer Signature' }))
    const original = screen.getByRole('dialog', { name: 'View Signature' })
    expect(original).toHaveTextContent('Pressed no-show by mistake')
    expect(original).toHaveTextContent('Original reasonNo-showCorrected')
    expect(original.querySelector('time')).toHaveAttribute('datetime', noShow.recordedAt)
    fireEvent.click(within(original).getByRole('button', { name: 'Close dialog' }))
    fireEvent.click(screen.getByRole('button', { name: 'View Client Signature' }))
    const preview = screen.getByRole('dialog', { name: 'View Signature' })
    expect(preview).not.toHaveTextContent('No-show')
    expect(preview.querySelector('time')).toHaveAttribute('datetime', signed.recordedAt)
    expect(within(preview).getByRole('img')).toBeVisible()
    expect(within(preview).queryByRole('textbox')).not.toBeInTheDocument()
    expect(within(preview).queryByRole('button', { name: 'Clear Signature' })).not.toBeInTheDocument()
    expect(within(preview).queryByRole('button', { name: 'Review Completion' })).not.toBeInTheDocument()
  })

  it('reviews recorded video captions before sharing the summary PDF', async () => {
    const onMarkWhatsAppOpened = vi.fn()
    renderDetails({
      onMarkWhatsAppOpened,
      session: {
        ...session,
        exercisePlan: [{
          id: 'e1',
          name: 'Romanian Deadlift',
          weight: '40 kg',
          reps: '8',
          rounds: '2',
          rest: '60 sec',
          videoAttached: true,
        }],
      },
    })

    const share = screen.getByRole('button', { name: 'Export Summary' })
    expect(share).toContainElement(share.querySelector('svg'))
    expect(share.nextElementSibling).toBe(screen.getByRole('button', { name: 'Postpone' }))
    fireEvent.click(share)
    const dialog = screen.getByRole('dialog', { name: 'Export Summary' })
    expect(dialog).toBeVisible()
    const preparing = within(dialog).getByRole('button', { name: 'Preparing' })
    expect(preparing).toBeDisabled()
    expect(preparing.querySelector('.saving-spinner')).toBeInTheDocument()
    expect(within(dialog).queryByText('Preparing PDF…')).toBeNull()
    expect(await screen.findByRole('checkbox', { name: 'Include video for Romanian Deadlift' })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: 'Include Client-Facing Summary' })).toBeChecked()
    const caption = within(dialog).getByText('Romanian Deadlift').closest('label')
    expect(caption).toHaveTextContent('Romanian Deadlift')
    expect(caption.querySelector('input')).toBeChecked()
    await shareButton()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close dialog' }))
    expect(dialog).not.toBeInTheDocument()
    expect(onMarkWhatsAppOpened).not.toHaveBeenCalled()
  })
})

afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks() })

it('shows planning and acknowledgement before completion, then only Completed and an outstanding no-show', () => {
  for (const status of ['not_planned', 'planned']) {
    renderDetails({ session: { ...session, status } })
    expect(screen.getByLabelText('Session status summary')).toHaveTextContent('Not acknowledged')
    expect(screen.getByLabelText('Session status summary')).not.toHaveTextContent('WhatsApp')
    cleanup()
  }
  for (const method of ['signature', 'late_no_show']) {
    for (const whatsappOpenedAt of [null, '2026-09-02T04:30:00Z']) {
      renderDetails({ session: { ...session, status: 'completed', acknowledgement: { method, signerName: 'Amanda', signature: signatureFixture, recordedAt: '2026-09-02T04:00:00Z' }, whatsappOpenedAt } })
      const summary = screen.getByLabelText('Session status summary')
      expect(summary.textContent).toBe(method === 'signature' ? 'Completed' : 'CompletedNo-show')
      expect(summary).not.toHaveTextContent(/Acknowledgement|Signed|Late|Planned/)
      cleanup()
    }
  }
})

it('exports exactly the selected summary and captions, blocks an empty selection and clears outdated share feedback', async () => {
  const share = vi.spyOn(browserReportService, 'share').mockRejectedValueOnce(new Error('Sharing unavailable')).mockResolvedValue()
  const props = renderDetails({ session: { ...session, clientSummary: 'Private client-facing summary.', exercisePlan: [
    { id: 'one', name: 'Selected Squat', videoAttached: true }, { id: 'two', name: 'Omitted Row', videoAttached: true },
  ] } })
  fireEvent.click(screen.getByRole('button', { name: 'Export Summary', exact: true }))
  const dialog = screen.getByRole('dialog', { name: 'Export Summary' })
  expect((await within(dialog).findAllByRole('group')).map(group => group.querySelector('legend').textContent)).toEqual(['Video captions2 selected'])
  fireEvent.click(within(dialog).getByRole('button', { name: 'Preview client summary' }))
  expect(within(dialog).getByText('Private client-facing summary.')).toBeVisible()
  expect(dialog.querySelector('.helper, .notice')).toBeNull()
  fireEvent.click(screen.getByRole('checkbox', { name: 'Include video for Omitted Row' }))
  fireEvent.click(await screen.findByRole('checkbox', { name: 'Include Client-Facing Summary' }))
  fireEvent.click(await shareButton())
  await screen.findByText('Sharing unavailable')
  expect(browserReportService.sessionFile.mock.lastCall[0]).toMatchObject({ summary: '', videos: [{ id: 'one' }] })
  expect(browserReportService.sessionFile.mock.lastCall[0].videos).toHaveLength(1)
  expect(props.onMarkWhatsAppOpened).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('checkbox', { name: 'Include video for Selected Squat' }))
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Share PDF' })).toBeDisabled()
  fireEvent.click(await screen.findByRole('checkbox', { name: 'Include Client-Facing Summary' }))
  fireEvent.click(await shareButton())
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  expect(browserReportService.sessionFile.mock.lastCall[0]).toMatchObject({ summary: 'Private client-facing summary.', videos: [] })
  expect(share).toHaveBeenCalledTimes(2)
})

it('M4 keeps a blocked PDF share retryable with a download fallback and never marks WhatsApp sent', async () => {
  vi.spyOn(browserReportService, 'share').mockRejectedValue(new DOMException('Blocked', 'NotAllowedError'))
  const download = vi.spyOn(browserReportService, 'download').mockImplementation(() => {})
  const props = renderDetails()
  fireEvent.click(screen.getByRole('button', { name: 'Export Summary' }))
  const button = await shareButton()
  fireEvent.click(button)
  await screen.findByText('Your browser blocked file sharing.')
  expect(button).toBeEnabled()
  fireEvent.click(screen.getByRole('button', { name: 'Download PDF' }))
  expect(download.mock.calls[0][0]).toBe(browserReportService.share.mock.calls[0][0])
  expect(props.onMarkWhatsAppOpened).not.toHaveBeenCalled()
  expect(props.onAcknowledge).not.toHaveBeenCalled()
})

it('M4 shares the prepared session PDF on retry after cancellation without claiming a WhatsApp handoff', async () => {
  const share = vi.spyOn(browserReportService, 'share').mockRejectedValueOnce(new DOMException('Cancelled', 'AbortError')).mockResolvedValue()
  const props = renderDetails()
  fireEvent.click(screen.getByRole('button', { name: 'Export Summary' }))
  const button = await shareButton()
  fireEvent.click(button)
  await waitFor(() => expect(button).toBeEnabled())
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  fireEvent.click(button)
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  expect(share).toHaveBeenCalledTimes(2)
  expect(share.mock.calls[0][0]).toMatchObject({ type: 'application/pdf', size: 8 })
  expect(share.mock.calls[1][0]).toBe(share.mock.calls[0][0])
  expect(browserReportService.sessionFile).toHaveBeenCalledTimes(1)
  expect(props.onMarkWhatsAppOpened).not.toHaveBeenCalled()
  expect(props.onAcknowledge).not.toHaveBeenCalled()
})

it('previews the single postponed session and preserves the proposal on a retryable save error', async () => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-09-02T04:00:00Z'))
  const preview = { expected: 'reviewed-schedule', changes: [{ sessionId: 's1', before: { date: '2026-09-02', from: '18:00', to: '19:00' }, next: { scheduleState: 'open', date: null, from: null, to: null } }] }
  const review = Promise.withResolvers()
  const props = renderDetails({ onPreviewPostponement: vi.fn(() => review.promise), onPostpone: vi.fn().mockRejectedValueOnce(new Error('Temporary save failure')).mockResolvedValueOnce({ outcome: 'applied' }) })
  fireEvent.click(screen.getByRole('button', { name: 'Postpone', exact: true }))
  const dialog = within(await screen.findByRole('dialog', { name: 'Postpone this session?' }))
  expect(dialog.getByRole('table')).toHaveTextContent('Loading current slot…')
  expect(dialog.getByRole('button', { name: 'Confirm' })).toBeDisabled()
  expect(props.onPostpone).not.toHaveBeenCalled()
  await act(async () => review.resolve(preview))
  expect(dialog.getByRole('table')).toHaveTextContent('02/09/2026')
  expect(dialog.getByRole('table')).toHaveTextContent('Open sessionDate/time not set')
  await waitFor(() => expect(dialog.getByRole('button', { name: 'Confirm' })).toBeEnabled())
  await act(async () => fireEvent.click(dialog.getByRole('button', { name: 'Confirm' })))
  expect(screen.getByRole('alert')).toHaveTextContent('Temporary save failure')
  await waitFor(() => expect(dialog.getByRole('button', { name: 'Confirm' })).toBeEnabled())
  await act(async () => fireEvent.click(dialog.getByRole('button', { name: 'Confirm' })))
  expect(props.onPostpone.mock.calls[0]).toEqual(props.onPostpone.mock.calls[1])
  expect(props.onPostpone.mock.calls[0][0]).toBe(preview.expected)
  expect(screen.queryByRole('dialog', { name: 'Postpone this session?' })).not.toBeInTheDocument()
})
it('cancels a postponement preview without writing and disables Postpone after the start', async () => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-09-02T04:00:00Z'))
  const props = renderDetails({ onPreviewPostponement: vi.fn().mockResolvedValue({ expected: 'reviewed', changes: [] }), onPostpone: vi.fn() })
  fireEvent.click(screen.getByRole('button', { name: 'Postpone', exact: true }))
  const dialog = within(await screen.findByRole('dialog', { name: 'Postpone this session?' }))
  fireEvent.click(dialog.getByRole('button', { name: 'Cancel', exact: true }))
  expect(props.onPostpone).not.toHaveBeenCalled(); cleanup()
  vi.setSystemTime(new Date('2026-09-02T10:00:00Z'))
  renderDetails(); expect(screen.getByRole('button', { name: 'Postpone', exact: true })).toBeDisabled()
})

it('acknowledgement finality retains original signature evidence from a historical reversal', async () => {
  const evidence = { method: 'signature', signerName: 'Original Signer', recordedAt: '2026-09-02T11:00:00Z', signature: signatureFixture }
  renderDetails({ session: { ...session, acknowledgement: null, acknowledgementHistory: [evidence],
    acknowledgementReversals: [{ operationId: 'reversal-1', at: '2026-09-02T12:00:00Z', acknowledgement: evidence }] } })
  fireEvent.click(screen.getByRole('button', { name: 'View recorded signature', exact: true }))
  const dialog = screen.getByRole('dialog', { name: 'View Signature', exact: true })
  expect(within(dialog).getByText('Original Signer')).toBeVisible()
  expect(dialog.querySelector('time')).toHaveAttribute('datetime', evidence.recordedAt)
  expect(within(dialog).getByRole('img')).toBeVisible()
})

const postponementPreview = () => ({ expected: 'reviewed-open', changes: [{ sessionId: 's1', before: session,
  next: { scheduleState: 'open', date: null, from: null, to: null } }] })
it.each(['signing', 'summary'])('keeps a later demo summary safe when an earlier %s review is submitted', async kind => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-09-09T04:00:00Z'))
  localStorage.setItem(MOCK_SESSION_KEY, JSON.stringify({ userId: 'u-owner', expiresAt: Date.now() + 3600000 }))
  mockDb.reset()
  mockDb.mutate(data => { data.sessions.find(row => row.id === 's1').date = '2026-09-02' })
  const services = createPortalServices(mockPortalAdapter)
  const refresh = vi.fn().mockResolvedValue({})
  const node = data => <PortalData.Provider value={{ snapshot: { user: data.users.find(row => row.id === 'u-owner'),
    data, policy: mockPolicy }, services, refresh, today: '2026-09-09' }}>
    <ActionConfirmationProvider><EditGuardProvider>
      <SessionDetailsRoute selectedSession={data.sessions.find(row => row.id === 's1')} />
    </EditGuardProvider></ActionConfirmationProvider>
  </PortalData.Provider>
  const view = render(node(mockDb.read()))
  if (kind === 'signing') {
    fireEvent.click(screen.getByRole('button', { name: 'Client Sign' }))
    const pad = screen.getByRole('img', { name: 'Draw client signature' })
    await waitFor(() => expect(pad).toHaveAttribute('aria-disabled', 'false'))
    drawSignature(pad)
  } else {
    fireEvent.click(within(document.querySelector('.client-summary-panel')).getByRole('button', { name: 'Edit' }))
    fireEvent.change(screen.getByLabelText('Client-facing summary'), { target: { value: 'My unsaved edit' } })
  }
  await services.sessionService.saveClientSummary({ sessionId: 's1', summary: 'Saved in another tab' })
  view.rerender(node(mockDb.reload()))
  if (kind === 'summary') fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  fireEvent.click(await screen.findByRole('button', { name: kind === 'summary' ? 'Confirm' : 'Save Signature' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('The session changed')
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  if (kind === 'summary') expect(screen.getByLabelText('Client-facing summary')).toHaveValue('My unsaved edit')
  const saved = mockDb.reload().sessions.find(row => row.id === 's1')
  expect(saved.clientSummary).toBe('Saved in another tab')
  expect(saved.signoffHistory ?? []).toEqual([])
  localStorage.removeItem(MOCK_SESSION_KEY)
})

it('postponement confirms an undated session without replacement-slot controls', async () => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-09-02T04:00:00Z'))
  const props = renderDetails({ onPreviewPostponement: vi.fn().mockResolvedValue(postponementPreview()), onPostpone: vi.fn().mockResolvedValue({ outcome: 'applied' }) })
  fireEvent.click(screen.getByRole('button', { name: 'Postpone', exact: true }))
  const dialog = within(await screen.findByRole('dialog', { name: 'Postpone this session?' }))
  expect(dialog.getByRole('table')).toHaveTextContent('Open sessionDate/time not set')
  expect(dialog.queryByLabelText('Postponed session date')).not.toBeInTheDocument()
  expect(props.onPostpone).not.toHaveBeenCalled()
  await waitFor(() => expect(dialog.getByRole('button', { name: 'Confirm' })).toBeEnabled())
  await act(async () => fireEvent.click(dialog.getByRole('button', { name: 'Confirm' })))
  expect(props.onPostpone).toHaveBeenCalledWith('reviewed-open', expect.any(String))
})
it('postponement retires a definitively rejected review and shows the failure on the session', async () => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-09-02T04:00:00Z'))
  const props = renderDetails({ onPreviewPostponement: vi.fn().mockResolvedValue(postponementPreview()),
    onPostpone: vi.fn().mockRejectedValue(Object.assign(new Error('The schedule changed. Review postponement again.'), { code: 'state_conflict', status: 409 })) })
  fireEvent.click(screen.getByRole('button', { name: 'Postpone', exact: true }))
  const dialog = within(await screen.findByRole('dialog', { name: 'Postpone this session?' }))
  await waitFor(() => expect(dialog.getByRole('button', { name: 'Confirm' })).toBeEnabled())
  await act(async () => fireEvent.click(dialog.getByRole('button', { name: 'Confirm' })))
  expect(screen.getByRole('alert')).toHaveTextContent('The schedule changed')
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(props.onPostpone).toHaveBeenCalledTimes(1)
})
it('postponement uses the active queued purchase even when there is no current package in the detail', async () => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-09-02T04:00:00Z'))
  const props = renderDetails({ session: { ...session, packageId: 'additional' }, client: { ...client, package: null,
    additionalPackages: [{ ...client.package, id: 'additional', stage: 'queued', status: 'active' }] },
    onPreviewPostponement: vi.fn().mockResolvedValue(postponementPreview()), onPostpone: vi.fn() })
  fireEvent.click(screen.getByRole('button', { name: 'Postpone', exact: true }))
  expect(await screen.findByRole('dialog', { name: 'Postpone this session?' })).toBeVisible()
  expect(props.onPreviewPostponement).toHaveBeenCalledOnce()
  expect(props.onPostpone).not.toHaveBeenCalled()
})
it('disables postponement for an unresolved package identity', () => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-09-02T04:00:00Z'))
  renderDetails({ session: { ...session, packageId: 'unknown' } })
  expect(screen.getByRole('button', { name: 'Postpone', exact: true })).toBeDisabled()
})

it.each([
  ['owner', undefined, true], ['admin', undefined, true],
  ['trainer', 't1', true], ['trainer', 'former-trainer', false],
])('Postpone requires current assignment or operations authority (%s/%s)', (role, trainerId, allowed) => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-09-02T04:00:00Z'))
  const props = renderDetails({ user: { id: 'viewer', role, trainerId }, readOnly: true, postponementEditable: true,
    onPreviewPostponement: vi.fn(), onPostpone: vi.fn() })
  const button = screen.queryByRole('button', { name: 'Postpone', exact: true })
  if (allowed) expect(button).toBeEnabled()
  else {
    expect(button).toBeNull()
    expect(screen.queryByRole('button', { name: /^(Edit|Export Summary|Client Sign)$/ })).toBeNull()
    expect(props.onPreviewPostponement).not.toHaveBeenCalled()
    expect(props.onPostpone).not.toHaveBeenCalled()
  }
})

it('passes the Admin recording loader through the session page and shares the file alongside the PDF', async () => {
  const share = vi.spyOn(browserReportService, 'shareFiles').mockResolvedValue()
  const load = vi.fn(async () => ({
    blob: new Blob(['squat'], { type: 'video/mp4' }),
    expiresAt: new Date(Date.now() + 60000).toISOString(),
  }))
  renderDetails({
    session: { ...session, exercisePlan: [{ id: 'clip', name: 'Squat', videoAttached: true }] },
    user: { id: 'a', name: 'Jamie', role: 'admin' }, onLoadVideo: load,
  })
  fireEvent.click(screen.getByRole('button', { name: 'Export Summary', exact: true }))
  const confirm = await screen.findByRole('button', { name: 'Share files' })
  await waitFor(() => expect(confirm).toBeEnabled())
  expect(load).toHaveBeenCalledWith('clip', true)
  fireEvent.click(confirm)
  await waitFor(() => expect(share).toHaveBeenCalledTimes(1))
  expect(share.mock.calls[0][0].map(file => file.type)).toEqual(['application/pdf', 'video/mp4'])
})

it('keeps overlong notes and summaries editable and prevents an invisible client summary', () => {
  const props = renderDetails()
  for (const selector of ['.session-outcome-panel', '.client-summary-panel']) {
    const panel = within(document.querySelector(selector))
    fireEvent.click(panel.getByRole('button', { name: 'Edit' }))
    const input = panel.getByRole('textbox')
    const save = panel.getByRole('button', { name: 'Save' })
    fireEvent.change(input, { target: { value: 'n'.repeat(20001) } })
    expect(panel.getByRole('alert')).toHaveTextContent('20,000')
    expect(save).toBeDisabled()
    fireEvent.change(input, { target: { value: '\u200b' } })
    expect(save.disabled).toBe(selector === '.client-summary-panel')
    fireEvent.change(input, { target: { value: '🌟'.repeat(20000) } })
    expect(save).toBeEnabled()
    fireEvent.click(panel.getByRole('button', { name: 'Cancel' }))
  }
  expect(props.onSaveOutcome).not.toHaveBeenCalled()
  expect(props.onSaveClientSummary).not.toHaveBeenCalled()
})

it('prevents invalid signers and long acknowledgement notes before completion', async () => {
  const props = renderDetails()
  fireEvent.click(screen.getByRole('button', { name: 'Client Sign' }))
  await signWhenReady('Draw client signature')
  const signer = screen.getByLabelText('Client name')
  for (const value of [' \u200b ', 'x'.repeat(201)]) {
    fireEvent.change(signer, { target: { value } })
    expect(screen.getByRole('button', { name: 'Save Signature' })).toBeDisabled()
  }
  fireEvent.change(signer, { target: { value: client.name } })
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save Signature' })))
  fireEvent.click(screen.getByRole('button', { name: 'Trainer Sign' }))
  await signWhenReady('Draw trainer signature')
  const note = screen.getByLabelText('Acknowledgement note')
  fireEvent.change(note, { target: { value: 'x'.repeat(10001) } })
  expect(screen.getByRole('button', { name: 'Complete Session' })).toBeDisabled()
  fireEvent.change(note, { target: { value: 'x'.repeat(10000) } })
  expect(screen.getByRole('button', { name: 'Complete Session' })).toBeEnabled()
  expect(props.onAcknowledge).not.toHaveBeenCalled()
})
