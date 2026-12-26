import { CreationReturn } from '../../hooks/useCreationReturn.js'
import { render } from '../../test/renderWithNotifications.jsx'
import { mockPolicy } from '../../data/mockPolicy.js'
import { useState } from 'react'
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ActionConfirmationProvider } from '../../components/ActionConfirmationProvider.jsx'
import AppShell from '../../components/AppShell.jsx'
import { EditGuardProvider, useEditGuard } from '../../components/EditGuardProvider.jsx'

import { DEFAULT_EXERCISES } from '../../data/mockExercises.js'
import { createApiPortalAdapter } from '../../services/apiPortalAdapter.js'
import { createPortalServices } from '../../services/portalService.js'
import { authPolicy, failure, jsonResponse, sessionInfo } from '../../test/api.js'
import { directoryData, directoryId } from '../../test/directory.js'
import ExerciseLibraryPage from './ExerciseLibraryPage.jsx'

afterEach(cleanup)
function Harness({ detailId, onSave, onOutsideClick, apiRecovery, user = { id: 'u-owner', name: 'Owner', role: 'owner' } }) {
  const [detail, setDetail] = useState(detailId), [exercises, setExercises] = useState(DEFAULT_EXERCISES)
  const { guardNavigation } = useEditGuard()
  return <AppShell user={user} users={[user]} userId={user.id} route="exercises" messages={[]}
    canGoBack={Boolean(detail)} onBack={() => guardNavigation(() => setDetail(null))}
    onRoute={path => guardNavigation(() => setDetail(path.split('/')[1]))} onUserChange={vi.fn()} onReset={vi.fn()}>
    {onOutsideClick && <button type="button" onClick={onOutsideClick}>Outside action</button>}
    <CreationReturn value={{ reveal: resource => guardNavigation(() => setDetail(resource.split('/')[1])) }}>
    <ExerciseLibraryPage apiRecovery={apiRecovery} categories={mockPolicy.exerciseCategories} user={user} exercises={exercises} detailId={detail}
    onNavigate={path => guardNavigation(() => setDetail(path.split('/')[1]))}
    onBack={() => guardNavigation(() => setDetail(null))}
    onSave={async options => {
      await onSave(options)
      const saved = { ...options.draft, id: options.id || 'created', version: 2, createdAt: '2026-09-06T00:00:00Z' }
      setExercises(current => [saved, ...current.filter(item => item.id !== saved.id)])
      return saved
    }} />
    </CreationReturn>
  </AppShell>
}
function mount(props = {}) {
  const onSave = props.onSave || vi.fn().mockResolvedValue(undefined)
  render(<ActionConfirmationProvider><EditGuardProvider><Harness {...props} onSave={onSave} /></EditGuardProvider></ActionConfirmationProvider>)
  return onSave
}
const click = name => fireEvent.click(screen.getByRole('button', { name, exact: true }))
const nameField = () => screen.getByLabelText('Exercise name', { exact: false })
const setName = value => fireEvent.change(nameField(), { target: { value } })
async function confirm(name) {
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', name === 'Leave' || name === 'Deactivate Exercise' ? { name, exact: true } : { name: 'Confirm', description: name, exact: true }))
}
describe('exercise library form and summary', () => {
  it('keeps creation disabled before catalogue readiness is published and submits the displayed category once ready', async () => {
    const save = vi.fn().mockResolvedValue({ id: 'created' })
    const view = categories => <ActionConfirmationProvider><EditGuardProvider><ExerciseLibraryPage
      user={{ id: 'u-owner', role: 'owner' }} exercises={[]} categories={categories} detailId="new"
      onSave={save} onNavigate={vi.fn()} onBack={vi.fn()} /></EditGuardProvider></ActionConfirmationProvider>
    const reveal = vi.fn()
    const tree = categories => <CreationReturn value={{ reveal }}>{view(categories)}</CreationReturn>
    const { rerender } = render(tree([]))
    expect(nameField()).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Create Exercise', exact: true })).toBeDisabled()
    rerender(tree(['Provider category']))
    await waitFor(() => expect(nameField()).toBeEnabled())
    setName('Provider movement'); click('Create Exercise'); await confirm('Create Exercise')
    await waitFor(() => expect(save).toHaveBeenCalledOnce())
    expect(save.mock.calls[0][0].draft).toMatchObject({ name: 'Provider movement', category: 'Provider category' })
  })
  it('freezes an uncertain API draft and checks its original values without another confirmation', async () => {
    const save = vi.fn().mockRejectedValueOnce(new Error('Lost response')).mockResolvedValue(undefined)
    mount({ detailId: 'new', apiRecovery: true, onSave: save })
    setName('Original movement'); click('Create Exercise'); await confirm('Create Exercise')
    await waitFor(() => expect(nameField()).toBeDisabled())
    expect(screen.queryByRole('button', { name: /Check|Retry/ })).toBeNull()
    click('Create Exercise')
    expect(await screen.findByRole('button', { name: 'View exercise Original movement' })).toBeVisible()
    expect(save).toHaveBeenCalledTimes(2)
    expect(save.mock.calls[1][0]).toEqual({ ...save.mock.calls[0][0], retryOnly: true })
  })
  it('paginates the original catalog and combines category, search and status filters', () => {
    mount(); expect(screen.getAllByRole('row')).toHaveLength(11)
    expect(screen.queryByRole('checkbox')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Deactivate selected exercises' })).toBeNull()
    expect(screen.queryByRole('button', { name: /^(Select|Edit exercise selection)$/ })).toBeNull()
    click('Next'); expect(screen.getByText('Page 2 of 5')).toBeVisible()
    click('List filters')
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Smith' } })
    expect(screen.queryByText('Page 2 of 5')).not.toBeInTheDocument()
    expect(screen.getByText('Smith chest press')).toBeVisible()
    fireEvent.change(screen.getByLabelText('Exercise category'), { target: { value: 'Cardio' } })
    expect(screen.getByText('No exercises match your filters.')).toBeVisible()
    fireEvent.change(screen.getByLabelText('Exercise status'), { target: { value: 'inactive' } })
    expect(document.querySelector('.list-count')).toHaveTextContent('0 exercises')
  })
  it('validates required fields and saves only after confirmation, then opens the editable summary', async () => {
    const save = mount({ detailId: 'new' })
    click('Create Exercise'); expect(nameField()).toHaveAttribute('aria-invalid', 'true'); expect(save).not.toHaveBeenCalled()
    setName('Band row'); click('Create Exercise')
    expect(save).not.toHaveBeenCalled()
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel', exact: true }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Create Exercise', exact: true })).toBeEnabled())
    expect(nameField()).toHaveValue('Band row'); click('Create Exercise'); await confirm('Create Exercise')
    fireEvent.click(await screen.findByRole('button', { name: 'View exercise Band row' }))
    expect(await screen.findByRole('heading', { name: 'Band row' })).toBeVisible()
    expect(save).toHaveBeenCalledOnce()
    click('Edit Exercise'); expect(nameField()).toHaveValue('Band row')
  })
  it('preserves a failed save for retry and blocks invalid attachments until removed', async () => {
    const save = vi.fn().mockRejectedValueOnce(new Error('Storage full')).mockResolvedValue(undefined)
    mount({ detailId: 'new', onSave: save }); setName('Band row')
    fireEvent.change(screen.getByLabelText('Photo / video'), { target: { files: [new File(['x'], 'x.html', { type: 'text/html' })] } })
    click('Create Exercise'); expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    click('Remove Attachment'); click('Create Exercise'); await confirm('Create Exercise')
    expect(await screen.findByRole('alert')).toHaveTextContent('Storage full'); expect(nameField()).toHaveValue('Band row')
    click('Create Exercise'); await confirm('Create Exercise')
    expect(await screen.findByRole('button', { name: 'View exercise Band row' })).toBeVisible(); expect(save).toHaveBeenCalledTimes(2)
  })
  it('preserves the draft when navigation is cancelled and discards it only when confirmed', async () => {
    const save = mount({ detailId: 'new' })
    expect(screen.queryByText('Back to Library')).toBeNull()
    setName('Draft movement')
    click('Back')
    const dialog = await screen.findByRole('dialog', { name: 'Leave without saving?' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Stay', exact: true }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(nameField()).toHaveValue('Draft movement')
    click('Back'); await confirm('Leave')
    expect(await screen.findByRole('table')).toBeVisible(); expect(save).not.toHaveBeenCalled()
  })
  it('requires confirmation to deactivate and keeps the summary available for reactivation', async () => {
    const save = mount({ detailId: 'library-001' })
    click('Deactivate Exercise'); expect(save).not.toHaveBeenCalled(); await confirm('Deactivate Exercise')
    expect(await screen.findByText('Inactive', { exact: true })).toBeVisible()
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ id: 'library-001', expectedVersion: 1, draft: expect.objectContaining({ status: 'inactive' }) }))
    click('Reactivate Exercise'); await confirm('Reactivate Exercise')
    expect(await screen.findByText('Active', { exact: true })).toBeVisible()
  })
  it('keeps form actions usable while the app shell blocks unrelated content, then releases the lock after cancellation', async () => {
    const outside = vi.fn()
    mount({ detailId: 'new', onOutsideClick: outside })
    setName('Draft movement')
    click('Outside action'); expect(outside).not.toHaveBeenCalled()
    click('Create Exercise')
    const dialog = await screen.findByRole('dialog', { name: 'Create Exercise?' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel', exact: true }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    click('Cancel'); await confirm('Leave')
    await screen.findByRole('table')
    click('Outside action'); expect(outside).toHaveBeenCalledOnce()
  })
  it('does not render management controls for a trainer even on a direct new-entry route', () => {
    mount({ detailId: 'new', user: { id: 'u-trainer', name: 'Trainer', role: 'trainer' } })
    expect(screen.getByText('Exercise library management is available to the owner.')).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Create Exercise', exact: true })).not.toBeInTheDocument()
  })
})

it('rejects a HEIC replacement and still saves new text with the original attachment', async () => {
  const exercise = { ...DEFAULT_EXERCISES[0], media: { id: 'original', name: 'Warmup.png', type: 'image/png', size: 3 } }
  const onSave = vi.fn().mockResolvedValue({ ...exercise, version: 2 })
  const onLoadMedia = vi.fn(() => new Promise(() => {}))
  render(<ActionConfirmationProvider><EditGuardProvider>
    <ExerciseLibraryPage categories={mockPolicy.exerciseCategories} user={{ role: 'owner' }} exercises={[exercise]}
      detailId={exercise.id} onLoadMedia={onLoadMedia} onSave={onSave} />
  </EditGuardProvider></ActionConfirmationProvider>)
  click('Edit Exercise')
  fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'Keep chest up.' } })
  fireEvent.change(screen.getByLabelText('Photo / video'), { target: { files: [new File(['abc'], 'Warmup.heic', { type: 'image/heic' })] } })
  expect(await screen.findByRole('alert')).toHaveTextContent('Choose a JPG')
  expect(screen.getByText('Warmup.png')).toBeVisible()
  click('Dismiss notification')
  click('Save Exercise')
  await confirm('Save Exercise')
  await waitFor(() => expect(onSave).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    id: exercise.id, removeMedia: false, mediaFile: null, draft: expect.objectContaining({ description: 'Keep chest up.' }),
  })))
})

it.each(['permission', 'status'])('withdraws a pending exercise decision after the %s changes', change => {
  const first = DEFAULT_EXERCISES[0]
  const onSave = vi.fn()
  const node = changed => <ActionConfirmationProvider><EditGuardProvider>
    <ExerciseLibraryPage apiRecovery categories={mockPolicy.exerciseCategories} user={{ role: 'admin', approvalNeeded: { exerciseLibrary: changed && change === 'permission' } }}
      exercises={[changed && change === 'status' ? { ...first, version: 2, status: 'inactive' } : first]} detailId={first.id} onSave={onSave} />
  </EditGuardProvider></ActionConfirmationProvider>
  const app = render(node(false))
  click('Deactivate Exercise')
  const decision = within(screen.getByRole('dialog')).getByRole('button', { name: 'Deactivate Exercise' })
  app.rerender(node(true))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Deactivate Exercise' })).toBeNull()
  fireEvent.click(decision)
  expect(onSave).not.toHaveBeenCalled()
})

it('allows correction after an unsuccessful session check and isolates unresolved exercise saves by record', async () => {
  const records = [20, 21].map((n, index) => ({ ...DEFAULT_EXERCISES[index], id: directoryId(n), version: 1 }))
  const writes = []
  let offline = false
  const fetchImpl = vi.fn(async (url, options) => {
    if (url.endsWith('/auth/policy')) return jsonResponse(authPolicy)
    if (url.endsWith('/api/directory')) return jsonResponse({ ...directoryData(), personalMessages: true, exerciseLibraryWorkflows: true })
    if (url.endsWith('/api/exercise-library')) return jsonResponse({ items: [], categories: mockPolicy.exerciseCategories })
    if (url.endsWith('/api/messages')) return jsonResponse([])
    if (url.endsWith('/me')) return offline ? failure('service_unavailable', 503) : jsonResponse(sessionInfo())
    if (url.endsWith('/save-intents') && options.method === 'POST') {
      writes.push(JSON.parse(options.body))
      throw new Error('Lost reservation')
    }
    if (url.includes('/save-intents/')) return failure('not_found', 404)
    throw new Error('Unexpected exercise request')
  })
  const adapter = createApiPortalAdapter({ fetchImpl })
  const snapshot = await adapter.load()
  const services = createPortalServices(adapter).forSession(snapshot.sessionGeneration)
  offline = true
  const view = detailId => <ActionConfirmationProvider><EditGuardProvider>
    <ExerciseLibraryPage apiRecovery categories={mockPolicy.exerciseCategories} user={{ role: 'owner' }} exercises={records}
      detailId={detailId} onSave={services.exerciseLibraryService.save} retained={services.peekRecovery({ resource: 'exerciseDraft', id: detailId })} />
  </EditGuardProvider></ActionConfirmationProvider>
  const app = render(view(records[0].id))
  for (const record of records) {
    app.rerender(view(record.id))
    click('Edit Exercise')
    if (offline) {
      setName('Correctable')
      click('Save Exercise'); await confirm('Save Exercise')
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
      expect(writes).toHaveLength(0)
      expect(nameField()).toBeEnabled()
      offline = false
    }
    setName(record.name + ' edited')
    click('Save Exercise'); await confirm('Save Exercise')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(writes.at(-1)?.id).toBe(record.id)
    expect(nameField()).toBeDisabled()
  }
  for (const record of records) {
    app.rerender(view(record.id))
    expect(nameField()).toHaveValue(record.name + ' edited')
    expect(nameField()).toBeDisabled()
  }
  expect(writes).toHaveLength(2)
})

it('shows the other exercise description before a deliberate save against the fresh version', async () => {
  const exercise = DEFAULT_EXERCISES[0]
  const latest = { ...exercise, version: 4, description: 'Other description' }
  const readPage = vi.fn().mockResolvedValueOnce({ items: [exercise] }).mockResolvedValue({ items: [latest] })
  const onSave = vi.fn().mockRejectedValueOnce({ status: 409, code: 'state_conflict', message: 'Exercise changed.' }).mockResolvedValueOnce(latest)
  render(<ActionConfirmationProvider><EditGuardProvider>
    <ExerciseLibraryPage apiRecovery categories={mockPolicy.exerciseCategories} user={{ role: 'owner' }} exercises={[]}
      detailId={exercise.id} readPage={readPage} onSave={onSave} />
  </EditGuardProvider></ActionConfirmationProvider>)
  fireEvent.click(await screen.findByRole('button', { name: 'Edit Exercise' }))
  fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'Draft description' } })
  click('Save Exercise')
  await confirm('Save Exercise')
  await screen.findByRole('alert')
  expect(readPage).toHaveBeenLastCalledWith({ resource: 'exercises', subject: exercise.id, revalidate: true })
  expect(screen.getByLabelText('Description')).toHaveValue('Draft description')
  click('Save Exercise')
  expect(screen.getByRole('dialog')).toHaveTextContent(latest.description)
  expect(onSave).toHaveBeenCalledOnce()
  await confirm('Save Exercise')
  await waitFor(() => expect(onSave).toHaveBeenLastCalledWith(expect.objectContaining({
    expectedVersion: 4, draft: expect.objectContaining({ description: 'Draft description' }),
  })))
})
