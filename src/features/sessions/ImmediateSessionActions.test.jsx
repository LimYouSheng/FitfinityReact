import { afterEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react'
import { render } from '../../test/renderWithNotifications.jsx'
import { PortalData } from '../../hooks/usePortalData.js'
import { ActionConfirmationProvider } from '../../components/ActionConfirmationProvider.jsx'
import { EditGuardProvider } from '../../components/EditGuardProvider.jsx'
import { staff, sessionInfo, authPolicy, jsonResponse } from '../../test/api.js'
import { sessionDetailData } from '../../test/sessionReads.js'
import { emptyDirectory, portalContextData } from '../../test/directory.js'
import { createApiPortalAdapter } from '../../services/apiPortalAdapter.js'
import { createPortalServices } from '../../services/portalService.js'
import { sessionDetail } from '../../services/apiSessionReads.js'
import ApiSessionEntry from './ApiSessionEntry.jsx'
import ApiSessionDetailsRoute from './ApiSessionDetailsRoute.jsx'

afterEach(() => { cleanup(); vi.useRealTimers() })
const now = '2026-10-13T06:00:00Z'
function show(services, user, capabilities, child) {
  const snapshot = { user, capabilities, policy: { timeZone: 'Asia/Singapore' }, sessionGeneration: 0, serverAt: now, data: { clients: [], trainers: [], messages: [] } }
  render(<PortalData.Provider value={{ snapshot, services, today: now.slice(0, 10) }}>
    <ActionConfirmationProvider><EditGuardProvider>{child}</EditGuardProvider></ActionConfirmationProvider>
  </PortalData.Provider>)
}

it.each(['admin', 'trainer'])('keeps known %s restrictions while session details load', role => {
  const readPortalView = vi.fn(() => new Promise(() => {}))
  const user = role === 'trainer'
    ? { ...staff, role, trainerId: sessionDetailData().trainer.id, canManageSchedules: false }
    : { ...staff, role, approvalNeeded: { sessionScheduling: true, sessionContent: true, sessionAcknowledgement: true, sessionPdfSharing: true, progressReportSharing: true } }
  show({ readPortalView }, user, { readCaching: true }, <ApiSessionEntry id={sessionDetailData().session.id} />)
  expect(readPortalView).toHaveBeenCalledOnce()
  expect(screen.getByLabelText('Loading session…')).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Postpone' })).toBeNull()
  expect(screen.queryAllByRole('button', { name: 'Edit' })).toHaveLength(role === 'trainer' ? 3 : 0)
  for (const name of ['Export Summary', 'Client Sign', 'Trainer Sign']) {
    const action = screen.queryByRole('button', { name })
    if (role === 'trainer') expect(action).toBeDisabled()
    else expect(action).toBeNull()
  }
})

const sections = ['session-overview', 'exercise-plan', 'session-outcome', 'client-summary']
for (const role of ['owner', 'trainer']) {
  it.each(sections)(role + ' opens and cancels cached %s without HTTP', async section => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(now))
    const value = sessionDetailData()
    const subject = value.session.id
    value.session.date = '2026-10-20'
    const identity = { ...sessionInfo(), readCaching: true }
    if (role === 'trainer') {
      identity.user = { ...staff, role, trainerId: value.trainer.id, selfProfileAuthority: 'a'.repeat(64) }
      value.session.readAccess = 'assigned'
    }
    const directory = { ...emptyDirectory(), readCaching: true, sessionReads: true, personalMessages: true }
    const scope = { authority: 'b'.repeat(64), clientProfile: true, trainerProfile: true, limitedClient: false, outcomeCorrection: true }
    const fetchImpl = vi.fn(async raw => {
      const path = new URL(raw).pathname
      if (path === '/auth/policy') return jsonResponse(authPolicy)
      if (path === '/me') return jsonResponse(identity)
      if (path === '/api/portal/context') return jsonResponse(portalContextData(identity, directory))
      if (path === '/api/portal/summary') return jsonResponse({ identity, unread: 0, renewalCount: 0, approvalCount: 0, renewals: [] })
      if (path === '/api/portal/view') return jsonResponse({ identity, view: 'session', subject, start: null, end: null, scope, revision: 'c'.repeat(64), unchanged: false, value })
      throw new Error(path)
    })
    const adapter = createApiPortalAdapter({ baseUrl: 'https://api.example', fetchImpl })
    await adapter.load({ resources: ['directory'], passive: true, fresh: true })
    await adapter.readPortalView({ view: 'session', subject })
    fetchImpl.mockClear()
    const capabilities = { sessionBookingWrites: true, sessionChangeWrites: true, sessionPlanWrites: true, sessionOutcomeWrites: true, sessionSummaryWrites: true, readCaching: true }
    await act(async () => show(createPortalServices(adapter), identity.user, capabilities, <ApiSessionEntry id={subject} />))
    const panel = within(document.querySelector('.' + section + '-panel'))
    const name = section === 'exercise-plan' ? 'Edit exercise plan' : 'Edit'
    fireEvent.click(panel.getByRole('button', { name, exact: true }))
    expect(panel.getByRole('button', { name: 'Cancel', exact: true })).toBeEnabled()
    await act(async () => fireEvent.click(panel.getByRole('button', { name: 'Cancel', exact: true })))
    expect(panel.getByRole('button', { name, exact: true })).toBeEnabled()
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  const common = ['Postpone', 'Previous Plan', 'Client Sign', 'Manage video for Stored Squat']
  const actions = role === 'owner' ? common : [...common, 'View Client', 'Trainer Sign']
  it.each(actions)(role + ' sees %s while missing details are still pending', async name => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(now))
    const data = sessionDetailData()
    const value = sessionDetail(data, data.session.id, staff)
    value.session.date = name === 'Postpone' ? '2026-10-20' : '2026-10-12'
    const read = vi.fn(() => new Promise(() => {}))
    const openClient = vi.fn(() => new Promise(() => {}))
    const services = { readSessionDetails: async () => value, readSessionClient: read, reviewSessionAcknowledgement: read,
      reviewSessionMedia: read, sessionService: { previousPlanFor: read, previewPostponement: read } }
    const user = { ...staff, role, trainerId: role === 'trainer' ? value.session.trainerId : null }
    const capabilities = { sessionMediaWorkflows: true, sessionAcknowledgementWrites: true, sessionPostponementWrites: true, sessionPlanWrites: true }
    show(services, user, capabilities, <ApiSessionDetailsRoute openClient={openClient} selectedSession={{ id: data.session.id, version: 1 }} />)
    await screen.findByText('Stored instruction')
    if (name === 'Previous Plan') {
      expect(screen.queryByRole('button', { name })).toBeNull()
      fireEvent.click(document.querySelector('.exercise-plan-panel [data-action-size="edit"]'))
    }
    fireEvent.click(screen.getByRole('button', { name, exact: true }))
    if (name === 'View Client') {
      expect(openClient).toHaveBeenCalledExactlyOnceWith(value.client.id)
      expect(read).not.toHaveBeenCalled()
      expect(screen.queryByRole('dialog')).toBeNull()
      return
    }
    expect(screen.getByRole('dialog')).toBeVisible()
    expect(read).toHaveBeenCalledTimes(1)
  })
}
