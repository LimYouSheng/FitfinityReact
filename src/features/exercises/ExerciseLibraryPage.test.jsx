import { CreationReturn } from '../../hooks/useCreationReturn.js'
import { render } from '../../test/renderWithNotifications.jsx'
import { mockPolicy } from '../../data/mockPolicy.js'
import { useState } from 'react'
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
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
  it.each([true, false])('keeps Edit visibility consistent while exercise details load (read only %s)', async readOnly => {
    const item = DEFAULT_EXERCISES[0]
    const result = Promise.withResolvers()
    const user = { id: 'admin', role: 'admin', approvalNeeded: { exerciseLibrary: readOnly } }
    render(<ActionConfirmationProvider><EditGuardProvider><ExerciseLibraryPage
      user={user} exercises={[]} categories={mockPolicy.exerciseCategories} detailId={item.id}
      readPage={() => result.promise} /></EditGuardProvider></ActionConfirmationProvider>)
    const edit = () => screen.queryByRole('button', { name: /^Edit/ })
    expect(screen.getByText('Loading exercise name…')).toBeInTheDocument()
    if (readOnly) expect(edit()).toBeNull()
    else expect(edit()).toBeDisabled()
    await act(async () => result.resolve({ items: [item], currentPage: 1, pageCount: 1, total: 1 }))
    expect(screen.getByRole('heading', { name: item.name })).toBeVisible()
    if (readOnly) expect(edit()).toBeNull()
    else expect(edit()).toBeEnabled()
  })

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
    const firstRow = () => screen.getAllByRole('row')[1].textContent
    const original = firstRow()
    const seen = new Set([original])
    for (let page = 2; page <= 5; page++) {
      click('Next')
      expect(screen.getByText('Page ' + page + ' of 5')).toBeVisible()
      expect(seen.has(firstRow())).toBe(false)
      seen.add(firstRow())
    }
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled()
    for (let page = 4; page >= 1; page--) {
      click('Previous')
      expect(firstRow()).toBe([...seen][page - 1])
    }
    click('Next')
    expect(screen.getByText('Page 2 of 5')).toBeVisible()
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

it.each(['permission', 'status'])('does not submit a cancelled or superseded exercise decision after the %s changes', change => {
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
  if (change === 'permission') {
    expect(decision).toBeEnabled()
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }))
  }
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

it.each(['state_conflict', 'STALE_DEMO_RECORD'])('shows a same-name attachment replacement on the next review (%s)', async code => {
  const exercise = { ...DEFAULT_EXERCISES[0], version: 3, media: null }
  const latest = { ...exercise, version: 4, media: { id: directoryId(7), name: 'demo.png', type: 'image/png', size: 42 } }
  const onSave = vi.fn().mockRejectedValueOnce({ status: 409, code, message: 'Exercise changed.' }).mockResolvedValueOnce(latest)
  const readCurrent = vi.fn().mockResolvedValue(latest)
  const file = new File(['mine'], 'demo.png', { type: 'image/png' })
  render(<ActionConfirmationProvider><EditGuardProvider>
    <ExerciseLibraryPage categories={mockPolicy.exerciseCategories} user={{ role: 'owner' }} exercises={[exercise]}
      detailId={exercise.id} readCurrent={readCurrent} onSave={onSave} />
  </EditGuardProvider></ActionConfirmationProvider>)
  click('Edit Exercise')
  fireEvent.change(screen.getByLabelText('Photo / video'), { target: { files: [file] } })
  click('Save Exercise')
  await confirm('Save Exercise')
  await screen.findByRole('alert')
  expect(readCurrent).toHaveBeenCalledExactlyOnceWith(exercise.id)
  click('Save Exercise')
  const decision = screen.getByRole('dialog')
  expect(decision).toHaveTextContent('Attachment')
  expect(decision).toHaveTextContent('demo.png (42 bytes)')
  expect(decision).toHaveTextContent('demo.png (4 bytes)')
  expect(onSave).toHaveBeenCalledOnce()
  await confirm('Save Exercise')
  expect(onSave).toHaveBeenLastCalledWith(expect.objectContaining({ expectedVersion: 4, mediaFile: file }))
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

it('pauses the exercise decision through a direct detail read and respects Cancel', async () => {
  const exercise = DEFAULT_EXERCISES[0], check = Promise.withResolvers(), onSave = vi.fn()
  const readPage = vi.fn().mockResolvedValueOnce({ items: [exercise] }).mockReturnValueOnce(check.promise)
  const view = revision => <ActionConfirmationProvider><EditGuardProvider>
    <ExerciseLibraryPage apiRecovery categories={mockPolicy.exerciseCategories} user={{ role: 'owner' }} exercises={[]}
      detailId={exercise.id} readPage={readPage} revision={revision} onSave={onSave} />
  </EditGuardProvider></ActionConfirmationProvider>
  const { rerender } = render(view(1))
  fireEvent.click(await screen.findByRole('button', { name: 'Edit Exercise' }))
  fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'Reviewed description' } })
  click('Save Exercise')
  const confirm = await screen.findByRole('button', { name: 'Confirm' })
  rerender(view(2))
  expect(confirm).toBeDisabled()
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }))
  await act(async () => check.resolve({ items: [exercise] }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByLabelText('Description')).toHaveValue('Reviewed description')
  expect(onSave).not.toHaveBeenCalled()
})

it('reviews a changed exercise on the next Save while retaining the attachment decision', async () => {
  const item = DEFAULT_EXERCISES[0], onSave = vi.fn().mockResolvedValue({ ...item, version: 7 })
  const view = exercise => <ActionConfirmationProvider><EditGuardProvider>
    <ExerciseLibraryPage apiRecovery categories={mockPolicy.exerciseCategories} user={{ role: 'owner' }} exercises={[exercise]}
      detailId={item.id} onSave={onSave} />
  </EditGuardProvider></ActionConfirmationProvider>
  const { rerender } = render(view(item))
  click('Edit Exercise')
  fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'My new description' } })
  click('Save Exercise')
  expect(screen.getByRole('dialog')).toBeVisible()
  await act(async () => rerender(view({ ...item, version: 6, description: 'Description from tablet' })))
  expect(screen.getByRole('alert')).toHaveTextContent('The exercise changed and your edits weren’t saved')
  expect(screen.queryByRole('dialog')).toBeNull()
  click('Save Exercise')
  expect(screen.getByRole('dialog')).toHaveTextContent('Description from tablet')
  expect(onSave).not.toHaveBeenCalled()
  await confirm('Save Exercise')
  expect(onSave).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    expectedVersion: 6, draft: expect.objectContaining({ description: 'My new description' }), mediaFile: null, removeMedia: false,
  }))
})

it('uses the latest checked exercise for a status change after a conflict', async () => {
  const item = { ...DEFAULT_EXERCISES[0], status: 'inactive', version: 1 }
  const previous = { ...item, version: 2, name: 'Earlier exercise', description: 'Older description' }
  const current = { ...item, version: 3, name: 'Current exercise', description: 'New description' }
  const readPage = vi.fn().mockResolvedValueOnce({ items: [item] }).mockResolvedValueOnce({ items: [previous] }).mockResolvedValue({ items: [current] })
  const onSave = vi.fn().mockRejectedValueOnce({ status: 409, code: 'state_conflict' }).mockResolvedValue({ ...current, status: 'active', version: 4 })
  const view = revision => <ActionConfirmationProvider><EditGuardProvider>
    <ExerciseLibraryPage apiRecovery categories={mockPolicy.exerciseCategories} user={{ role: 'owner' }} exercises={[]}
      detailId={item.id} readPage={readPage} revision={revision} onSave={onSave} />
  </EditGuardProvider></ActionConfirmationProvider>
  const { rerender } = render(view(1))
  fireEvent.click(await screen.findByRole('button', { name: 'Reactivate Exercise' }))
  await confirm('Reactivate Exercise')
  await screen.findByRole('heading', { name: previous.name })
  rerender(view(2))
  await screen.findByRole('heading', { name: current.name })
  click('Reactivate Exercise')
  const review = screen.getByRole('dialog')
  expect(review).toHaveTextContent('“Current exercise”')
  expect(within(review).getAllByRole('term').map(term => term.textContent)).toEqual(['Status'])
  expect(onSave).toHaveBeenCalledOnce()
  await confirm('Reactivate Exercise')
  await waitFor(() => expect(onSave).toHaveBeenLastCalledWith(expect.objectContaining({
    expectedVersion: 3, draft: expect.objectContaining({ name: current.name, description: current.description, status: 'active' }),
  })))
})

it('compares restored fields to the original exercise even if a background refresh renamed it', () => {
  const item = DEFAULT_EXERCISES[0], onSave = vi.fn()
  const page = exercise => <ActionConfirmationProvider><EditGuardProvider>
    <ExerciseLibraryPage categories={mockPolicy.exerciseCategories} user={{ role: 'owner' }} exercises={[exercise]} detailId={item.id} onSave={onSave} />
  </EditGuardProvider></ActionConfirmationProvider>
  const view = render(page(item))
  click('Edit Exercise')
  const guarded = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }))
  const save = screen.getByRole('button', { name: 'Save Exercise' })
  expect(save).toBeDisabled()
  view.rerender(page({ ...item, version: item.version + 1, name: 'Different name' }))
  expect(nameField()).toHaveValue(item.name)
  expect(save).toBeDisabled()
  expect(guarded()).toBe(false)
  setName('Different name')
  expect(save).toBeEnabled()
  expect(guarded()).toBe(true)
  setName(item.name)
  expect(save).toBeDisabled()
  expect(guarded()).toBe(false)
  fireEvent.submit(nameField().form)
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(onSave).not.toHaveBeenCalled()
})

it('focuses the first exercise error and leaves other invalid fields marked until corrected', () => {
  mount({ detailId: 'new' })
  const description = screen.getByLabelText('Description')
  fireEvent.change(description, { target: { value: 'q'.repeat(2001) } })
  click('Create Exercise')
  expect(nameField()).toHaveFocus()
  setName('Test exercise')
  expect(nameField()).toHaveAttribute('aria-invalid', 'false')
  expect(description).toHaveAttribute('aria-invalid', 'true')
  click('Create Exercise')
  expect(description).toHaveFocus()
  fireEvent.change(description, { target: { value: 'Corrected' } })
  expect(description).toHaveAttribute('aria-invalid', 'false')
})
