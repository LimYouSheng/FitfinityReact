import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import App from './App.jsx'
import { defaultAdminApprovals } from './app/adminApprovals.js'
import { ActionConfirmationProvider } from './components/ActionConfirmationProvider.jsx'
import { EditGuardProvider } from './components/EditGuardProvider.jsx'
import { createConfiguredPortalServices } from './services/defaultPortalServices.js'
import { authPolicy, failure, jsonResponse, ownerProfile, sessionInfo, staff } from './test/api.js'
import { directoryData, directoryId, portalContextData } from './test/directory.js'
import { render } from './test/renderWithNotifications.jsx'

afterEach(() => { cleanup(); vi.restoreAllMocks() })
const trainerId = directoryId(1)
const adminId = directoryId(3)
const authority = 'b'.repeat(64)
const button = name => screen.getByRole('button', { name })

function openAccount(role, route, reservation = null) {
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  const self = role === 'trainer'
  const user = { ...staff, role, ...(self && { trainerId, selfProfileAuthority: authority }), ...(role === 'admin' && { adminEmailVersion: 1 }) }
  const identity = { ...sessionInfo(), user, readCaching: true }
  const data = { ...directoryData(), clients: [], packages: [], trainerEmailWrites: true, trainerEmailVerification: true }
  const managedTrainer = role === 'admin' && route === 'trainers/' + trainerId
  if (managedTrainer) {
    delete data.trainers[0].peak_rate_cents
    delete data.trainers[0].off_peak_rate_cents
  }
  let withdrawn = false
  const held = Promise.withResolvers()
  const recheck = vi.fn(() => held.promise)
  const unexpected = []
  let waitingFor
  const fetchImpl = async (url, options) => {
    const { pathname: path, searchParams } = new URL(url)
    if (options.method !== 'GET') { unexpected.push(options.method + ' ' + path); throw new Error('Unexpected write') }
    if (path === waitingFor) return recheck()
    if (path === '/auth/policy') return jsonResponse(authPolicy)
    if (path === '/me') return jsonResponse(identity)
    if (path === '/api/portal/context') return jsonResponse({
      ...portalContextData(identity, data), ...(withdrawn && { blockedActions: ['trainerCreation', 'trainerDetails'] }),
    })
    if (path === '/api/portal/summary') return jsonResponse({ identity, unread: 0, renewalCount: 0, approvalCount: 0, renewals: [] })
    // Keep unrelated list preparation separate from the foreground profile.
    if (path === '/api/portal/sessions') return new Promise(() => {})
    if (path === '/api/portal/view') return jsonResponse({ identity, view: 'calendar', subject: null, start: searchParams.get('start'), end: searchParams.get('end'),
      scope: null, unchanged: false, revision: authority, value: { viewerId: user.id, sessions: [], clients: [], trainers: [], purchases: [] } })
    if (path === '/api/owner-profile') return jsonResponse(ownerProfile)
    if (path.endsWith('/email-change')) return jsonResponse({ change: reservation })
    if (path === '/api/staff/admins/' + adminId) return jsonResponse({ id: adminId, role: 'admin', status: 'active', version: 1,
      approvalNeeded: defaultAdminApprovals(), details: { ...ownerProfile, name: 'Admin', email: 'admin@example.test' } })
    if (path === '/api/portal/directory') return jsonResponse({ identity, resource: 'trainers', subject: trainerId, value: data,
      page: 1, pageCount: 1, total: 1, query: '', status: 'all', kind: '', gender: '', trainer: null, trainerChoices: [], typeChoices: [],
      revision: authority, unchanged: false, scope: { authority, personalWrite: !withdrawn, personalNameWrite: !self && !withdrawn, coachingNotes: false, rates: !managedTrainer, ownAvailability: self } })
    unexpected.push(path)
    throw new Error('Unexpected read ' + path)
  }
  const services = createConfiguredPortalServices({ mode: 'api', baseUrl: 'https://api.example', fetchImpl })
  window.history.replaceState({}, '', '/#/' + route)
  render(<ActionConfirmationProvider><EditGuardProvider><App services={services} /></EditGuardProvider></ActionConfirmationProvider>)

  return async (path, { viewing = false } = {}) => {
    const dialog = viewing ? null : reservation ? screen.getByRole('region', { name: 'Email verification' }) : screen.getByRole('dialog')
    const confirm = dialog && within(dialog).getByRole('button', { name: reservation ? 'Verify Email' : 'Confirm' })
    if (dialog) expect(confirm).toBeEnabled()
    hidden.mockReturnValue(true)
    fireEvent(document, new Event('visibilitychange'))
    withdrawn = managedTrainer && !path
    waitingFor = path
    data.serverAt = '2026-09-22T06:00:05Z'
    hidden.mockReturnValue(false)
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('focus')) })
    if (withdrawn) {
      expect(unexpected).toEqual([])
      expect(confirm).toBeEnabled()
      return
    }
    expect(recheck).toHaveBeenCalled()
    if (dialog) expect(confirm).toBeDisabled()
    if (!reservation) expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeEnabled()
    return async response => {
      await act(async () => held.resolve(response))
      waitingFor = undefined
      expect(unexpected).toEqual([])
    }
  }
}

it.each(['changed', 'unavailable', 'unchanged'])('waits for the Owner profile on return when the record is %s', async outcome => {
  const resume = openAccount('owner', 'owner-profile')
  await screen.findByRole('heading', { name: ownerProfile.name })
  fireEvent.click(button('Edit'))
  fireEvent.change(screen.getByLabelText('Owner name'), { target: { value: 'My edit' } })
  fireEvent.click(button('Save'))
  const finish = await resume('/api/owner-profile')
  if (outcome === 'changed') {
    await finish(jsonResponse({ ...ownerProfile, version: 2, name: 'Updated Owner' }))
    expect(screen.getByRole('alert')).toHaveTextContent('The Owner profile changed')
  } else {
    await finish(outcome === 'unavailable' ? failure('service_unavailable', 503) : jsonResponse(ownerProfile))
    if (outcome === 'unavailable') {
      expect(button('Confirm')).toBeDisabled()
      await act(async () => window.dispatchEvent(new Event('online')))
    }
    expect(button('Confirm')).toBeEnabled()
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }))
  }
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByLabelText('Owner name')).toHaveValue('My edit')
})

it.each([
  ['owner', 'owner-profile', 'New Owner login email', '/auth/email-change'],
  ['admin', 'account', 'New Admin login email', '/auth/email-change'],
  ['trainer', 'my-profile', 'New trainer login email', '/auth/email-change'],
  ['owner', 'admins/' + adminId, 'New Admin login email', '/api/staff/admins/' + adminId + '/email-change'],
  ['owner', 'trainers/' + trainerId, 'New trainer login email', '/api/trainers/' + trainerId + '/email-change'],
])('checks the %s email review on %s even when the profile version is unchanged', async (role, route, field, path) => {
  const resume = openAccount(role, route)
  await waitFor(() => expect(button('Change Login Email')).toBeEnabled())
  fireEvent.click(button('Change Login Email'))
  fireEvent.change(await screen.findByLabelText(field), { target: { value: 'proposal@example.test' } })
  fireEvent.click(button('Send code'))
  const finish = await resume(path)
  await finish(jsonResponse({ change: { id: directoryId(90), email: 'elsewhere@example.test', state: 'pending', signedOut: false } }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByText('elsewhere@example.test')).toBeVisible()
})

it.each([
  ['owner-profile', '/auth/email-change'],
  ['admins/' + adminId, '/api/staff/admins/' + adminId + '/email-change'],
])('pauses verification and resend in %s until the same email reservation is checked', async (route, path) => {
  const change = { id: directoryId(90), state: 'pending', email: 'new@example.test', signedOut: false }
  const resume = openAccount('owner', route, change)
  await waitFor(() => expect(button('Change Login Email')).toBeEnabled())
  fireEvent.click(button('Change Login Email'))
  const input = await screen.findByLabelText('Email verification code')
  fireEvent.change(input, { target: { value: '123456' } })
  const finish = await resume(path)
  expect(button('Resend Code')).toBeDisabled()
  fireEvent.click(button('Verify Email'))
  fireEvent.submit(input.form)
  await finish(jsonResponse({ change }))
  expect(input).toHaveValue('123456')
  expect(button('Verify Email')).toBeEnabled()
  expect(button('Resend Code')).toBeEnabled()
})

it('lets the API decide an existing Admin review when only Trainer editing was withdrawn', async () => {
  const resume = openAccount('admin', 'trainers/' + trainerId)
  await waitFor(() => expect(button('Change Login Email')).toBeEnabled())
  fireEvent.click(button('Change Login Email'))
  const input = await screen.findByLabelText('New trainer login email')
  fireEvent.change(input, { target: { value: 'proposal@example.test' } })
  fireEvent.click(button('Send code'))
  await resume()
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }))
  expect(input).toHaveValue('proposal@example.test')
  expect(screen.queryByRole('button', { name: 'Send code' })).toBeNull()
})

it.each([
  ['admins/' + adminId, '/api/staff/admins/' + adminId + '/email-change'],
  ['trainers/' + trainerId, '/api/trainers/' + trainerId + '/email-change'],
])('quietly rechecks an expired email request while viewing %s with the pencil closed', async (route, path) => {
  const change = { id: directoryId(90), state: 'pending', email: 'original@example.test', signedOut: false }
  const resume = openAccount('owner', route, change)
  await waitFor(() => expect(button('Change Login Email')).toBeEnabled())
  const heading = screen.getByRole('heading', { name: 'General Information' })
  vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 306000)
  const finish = await resume(path, { viewing: true })
  expect(heading).toBeVisible()
  fireEvent.click(button('Change Login Email'))
  expect(screen.getByText(change.email)).toBeVisible()
  expect(button('Resend Code')).toBeDisabled()
  expect(screen.queryByText('Loading email change…')).toBeNull()
  await finish(jsonResponse({ change: { ...change, id: directoryId(91), email: 'replacement@example.test' } }))
  expect(screen.getByText('replacement@example.test')).toBeVisible()
  expect(screen.queryByText(change.email)).toBeNull()
  expect(button('Resend Code')).toBeEnabled()
})
