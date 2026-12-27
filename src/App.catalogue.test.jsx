import { afterEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import App from './App.jsx'
import { ActionConfirmationProvider } from './components/ActionConfirmationProvider.jsx'
import { EditGuardProvider } from './components/EditGuardProvider.jsx'
import { DEFAULT_EXERCISES } from './data/mockExercises.js'
import { DEFAULT_PACKAGES } from './data/mockPackages.js'
import { mockPolicy } from './data/mockPolicy.js'
import { contentDraft, contentState } from './test/contentApi.js'
import { staff, sessionInfo, jsonResponse, failure } from './test/api.js'
import { confirmReceipt } from './services/confirmReceipt.js'
import { createApiPortalAdapter } from './services/apiPortalAdapter.js'
import { createPortalServices } from './services/portalService.js'
import { directoryId } from './test/directory.js'
import { render } from './test/renderWithNotifications.jsx'

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

async function show(path, services, account = () => ({ id: 'owner', role: 'owner', name: 'Sample Owner' })) {
  window.history.replaceState({}, '', '/#/' + path)
  vi.stubGlobal('scrollTo', vi.fn())
  // Paged reads supply the current record. There is no unpaged library in this snapshot.
  let revision = 0
  const load = async () => {
    const user = account()
    return {
      user, sessionGeneration: 0, policy: mockPolicy, serverAt: String(++revision),
      data: { clients: [], trainers: [], packages: [], users: [user] },
      capabilities: { apiBackedWorkflows: true, readCaching: true, exerciseLibraryWorkflows: true, packageWrites: true, contentWorkflows: true },
    }
  }
  const portal = { ...services, load }
  // Let both the immediate account load and its page read finish before interacting.
  await act(async () => {
    render(<ActionConfirmationProvider><EditGuardProvider><App services={portal} /></EditGuardProvider></ActionConfirmationProvider>)
  })
}

const press = async name => fireEvent.click(await screen.findByRole('button', { name }))
const change = (name, value) => fireEvent.change(screen.getByLabelText(name), { target: { value } })

it.each([
  ['Exercise', 'exerciseLibrary', DEFAULT_EXERCISES[0], /Exercise name/],
  ['Package', 'packageCatalogue', DEFAULT_PACKAGES[0], 'Package name'],
])('retains the %s draft until exit when the Admin loses only editing access', async (label, grant, item, field) => {
  const record = { ...item, id: directoryId(1), status: 'active', version: 1, name: 'Initial' }
  const save = vi.fn()
  let restricted = false
  const entry = () => ({ id: 'admin', role: 'admin', name: 'Admin', approvalNeeded: { [grant]: restricted } })
  const resume = () => act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
  const guarded = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }))
  await show(`${label.toLowerCase()}s/${record.id}`, {
    readCataloguePage: async () => ({ items: [record], categories: mockPolicy.exerciseCategories, currentPage: 1, pageCount: 1, total: 1 }),
    packageService: { save }, exerciseLibraryService: { save },
  }, entry)
  await screen.findByRole('heading', { name: 'Initial' })
  await press('Edit ' + label)
  change(field, 'Proposed')
  await press('Save ' + label)
  await resume()
  expect(screen.getByRole('dialog')).toBeVisible()
  expect(guarded()).toBe(true)
  restricted = true
  await resume()
  const dialog = within(screen.getByRole('dialog'))
  expect(dialog.getByRole('button', { name: 'Confirm' })).toBeEnabled()
  fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }))
  expect(screen.getByDisplayValue('Proposed')).toBeDisabled()
  expect(screen.queryByRole('button', { name: /^(Edit|Save|Deactivate)/ })).toBeNull()
  expect(guarded()).toBe(true)
  restricted = false
  await resume()
  expect(screen.getByLabelText(field)).toHaveValue('Proposed')
  expect(screen.getByLabelText(field)).toBeEnabled()
  await press('Cancel')
  expect(guarded()).toBe(false)
  expect(screen.getByRole('heading', { name: 'Initial' })).toBeVisible()
  await press('Edit ' + label)
  expect(screen.getByLabelText(field)).toHaveValue('Initial')
  expect(save).not.toHaveBeenCalled()
})

it.each([
  ['Exercise', 'active', 'Edit', 'Exercise saved.'],
  ['Exercise', 'inactive', 'Edit', 'Exercise saved.'],
  ['Exercise', 'active', 'Remove', 'Exercise saved and attachment removed.'],
  ['Exercise', 'active', 'Deactivate', 'Exercise deactivated.'],
  ['Exercise', 'inactive', 'Reactivate', 'Exercise reactivated.'],
  ['Exercise', 'active', 'Create', 'Exercise created.'],
  ['Package', 'active', 'Edit', 'Package saved.'],
  ['Package', 'inactive', 'Edit', 'Package saved.'],
  ['Package', 'active', 'Deactivate', 'Package deactivated.'],
  ['Package', 'inactive', 'Reactivate', 'Package reactivated.'],
  ['Package', 'active', 'Create', 'Package created.'],
])('reports the confirmed %s action on an %s record (%s)', async (label, status, action, message) => {
  const template = label === 'Package'
  const creating = action === 'Create'
  const id = directoryId(1)
  let record = { ...(template ? DEFAULT_PACKAGES : DEFAULT_EXERCISES)[0], id, status, version: 1, name: 'Initial' }
  if (action === 'Remove') {
    record.media = { id: directoryId(2), type: 'image/png', name: 'Press.png' }
    vi.stubGlobal('URL', class extends URL {
      static createObjectURL() { return 'blob:preview' }
      static revokeObjectURL() {}
    })
  }
  const save = vi.fn(async input => {
    record = { ...record, ...input.draft, version: record.version + 1, ...(input.removeMedia && { media: null }) }
    return record
  })
  await show(`${label.toLowerCase()}s/${creating ? 'new' : id}`, {
    readCataloguePage: async () => ({ items: [record], categories: mockPolicy.exerciseCategories, currentPage: 1, pageCount: 1, total: 1 }),
    packageService: { save }, exerciseLibraryService: { save, loadMedia: async () => new Blob() },
  })
  if (['Edit', 'Create', 'Remove'].includes(action)) {
    if (creating) await screen.findByLabelText(template ? 'Package name' : /Exercise name/)
    else {
      await screen.findByRole('heading', { name: 'Initial' })
      await press('Edit ' + label)
    }
    if (action === 'Remove') await press('Remove Attachment')
    else change(template ? 'Package name' : /Exercise name/, 'Revised name')
    if (creating && template) {
      change('Package session count', '12')
      change('Package validity in days', '90')
    }
    await press((creating ? 'Create ' : 'Save ') + label)
  } else {
    await screen.findByRole('heading', { name: 'Initial' })
    await press(action + ' ' + label)
  }
  const dialog = within(await screen.findByRole('dialog'))
  fireEvent.click(dialog.getByRole('button', { name: action === 'Deactivate' ? action + ' ' + label : 'Confirm' }))
  const notice = await screen.findByText(message)
  expect(notice.parentElement).toHaveAttribute('data-tone', ['Deactivate', 'Remove'].includes(action) ? 'warning' : 'success')
  expect(save).toHaveBeenCalledOnce()
  if (creating) expect(document.querySelector('[data-created-row]')).toHaveTextContent('Revised name')
})

it.each(['changed', 'unchanged', 'unavailable'])('waits for the %s Content review before reporting one rejection', async outcome => {
  const entry = contentState()
  let release
  const gate = new Promise(resolve => { release = resolve })
  const save = vi.fn().mockRejectedValue(Object.assign(new Error('Version conflict'), { status: 409, code: 'state_conflict' }))
  const readContentPage = vi.fn(async ({ revalidate }) => {
    if (!revalidate) return { items: [entry] }
    await gate
    if (outcome === 'unavailable') throw new Error('Unavailable')
    return { items: [outcome === 'changed' ? { ...entry, version: 2, body: 'Updated' } : entry] }
  })
  await show('content/' + entry.id, { readContentPage, readContent: async () => ({}), contentService: { save } })
  await screen.findByDisplayValue(entry.title)
  change('Content body', 'My draft')
  await press('Save Content')
  await press('Confirm')
  await waitFor(() => expect(readContentPage).toHaveBeenCalledTimes(2))
  expect(screen.queryByRole('alert')).toBeNull()
  await act(async () => release())
  expect(await screen.findByRole('alert')).toHaveTextContent(outcome === 'unavailable'
    ? /latest content details couldn’t be loaded/
    : outcome === 'changed' ? /The content changed and your edits weren’t saved/ : /The content changed or is read-only/)
  expect(screen.getByLabelText('Content body')).toHaveValue('My draft')
  expect(save).toHaveBeenCalledOnce()
})

it.each([
  ['Exercise', 'exerciseLibrary', /Exercise name/],
  ['Package', 'packageCatalogue', 'Package name'],
])('keeps an entered New %s when the Admin becomes read only', async (label, grant, field) => {
  let restricted = false
  const save = vi.fn()
  const account = () => ({ id: 'admin', role: 'admin', name: 'Admin', approvalNeeded: { [grant]: restricted } })
  await show(label.toLowerCase() + 's/new', {
    readCataloguePage: async () => ({ items: [], categories: mockPolicy.exerciseCategories, currentPage: 1, pageCount: 1, total: 0 }),
    packageService: { save }, exerciseLibraryService: { save },
  }, account)
  await screen.findByLabelText(field)
  change(field, 'Unfinished proposal')
  restricted = true
  await act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
  expect(screen.getByDisplayValue('Unfinished proposal')).toBeDisabled()
  expect(screen.queryByRole('button', { name: 'Create ' + label })).toBeNull()
  restricted = false
  await act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
  expect(screen.getByDisplayValue('Unfinished proposal')).toBeEnabled()
  expect(save).not.toHaveBeenCalled()
})

it('returns one recovered Content creation to its list after leaving and reopening Add Content', async () => {
  const reply = Promise.withResolvers(), writes = [], checks = []
  const fetchImpl = async (url, options) => {
    if (url.endsWith('/me')) return jsonResponse({ ...sessionInfo(), readCaching: true })
    if (url.endsWith('/api/staff/admins')) return jsonResponse([])
    if (options.method === 'POST') { writes.push(options.headers['Idempotency-Key']); throw new Error('Lost reply') }
    if (url.includes('/content-saves/')) {
      checks.push(url.split('/').at(-1))
      if (checks.length <= 3) return failure('not_found', 404)
      await reply.promise
      return jsonResponse(contentState())
    }
    throw new Error('Unexpected request ' + url)
  }
  const api = createPortalServices(createApiPortalAdapter({ fetchImpl,
    confirmReceipt: (read, active, delays = [0, 0, 0]) => confirmReceipt(read, active, delays) })).forSession(0)
  await api.staffService.getAll()
  const readContentPage = vi.fn(async () => ({ items: checks.length > 3 ? [contentState()] : [], currentPage: 1, pageCount: 1, total: checks.length > 3 ? 1 : 0 }))
  await show('content', { readContentPage, readContent: api.readContent, peekRecovery: api.peekRecovery, contentService: api.contentService }, () => staff)
  await press('Add Content')
  await screen.findByLabelText('Content title')
  for (const field of ['title', 'key', 'body']) change('Content ' + field, contentDraft[field])
  await press('Create Content')
  await press('Confirm')
  await waitFor(() => expect(checks).toHaveLength(3))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  await press('Cancel')
  await press('Leave')
  await screen.findByRole('button', { name: 'Add Content' })
  expect(checks).toHaveLength(3)
  await press('Add Content')
  await waitFor(() => expect(checks).toHaveLength(4))
  expect(screen.getByLabelText('Content title')).toHaveValue(contentDraft.title)
  expect(screen.getByLabelText('Content title')).toBeDisabled()
  await act(async () => reply.resolve())
  await screen.findByText('Content created.')
  expect(document.querySelector('[data-created-row]')).toHaveTextContent(contentDraft.title)
  expect(readContentPage).toHaveBeenCalledWith({ locate: contentState().id })
  expect(screen.queryByLabelText('Content title')).toBeNull()
  expect(writes).toHaveLength(1)
  expect(checks).toEqual(Array(4).fill(writes[0]))
})

it('clears matching search and status only after confirmed Content creation and locates the saved row', async () => {
  const seed = { ...contentState(), title: 'Studio Hours', status: 'draft' }
  let created
  const save = vi.fn(async ({ draft }) => {
    created = { ...draft, id: directoryId(12), version: 1 }
    return created
  })
  const readContentPage = vi.fn(async () => ({
    items: created ? [seed, created] : [seed], currentPage: 1, pageCount: 1, total: created ? 2 : 1,
  }))
  await show('content', { readContentPage, readContent: async () => ({}), contentService: { save } })
  await press('List filters')
  change('Search content', 'Studio')
  change('Filter content status', 'draft')
  await waitFor(() => expect(readContentPage).toHaveBeenCalledWith(expect.objectContaining({ query: 'Studio', status: 'draft' })))
  await press('Add Content')
  await screen.findByLabelText('Content title')
  await press('Cancel')
  await press('List filters')
  expect(screen.getByLabelText('Search content')).toHaveValue('Studio')
  expect(screen.getByLabelText('Filter content status')).toHaveValue('draft')
  expect(save).not.toHaveBeenCalled()
  await press('Add Content')
  await screen.findByLabelText('Content title')
  change('Content title', 'Studio Rates')
  change('Content key', 'studio/rates')
  change('Content body', 'Current rates')
  await press('Create Content')
  const dialog = within(await screen.findByRole('dialog'))
  fireEvent.click(dialog.getByRole('button', { name: 'Confirm' }))
  await screen.findByText('Content created.')
  expect(document.querySelector('[data-created-row]')).toHaveTextContent('Studio Rates')
  expect(save).toHaveBeenCalledOnce()
  expect(readContentPage).toHaveBeenCalledWith({ locate: created.id })
  await press('List filters')
  expect(screen.getByLabelText('Search content')).toHaveValue('')
  expect(screen.getByLabelText('Filter content status')).toHaveValue('')
})

it.each([
  ['Exercise', 'exerciseLibrary', DEFAULT_EXERCISES[0], /Exercise name/],
  ['Package', 'packageCatalogue', DEFAULT_PACKAGES[0], 'Package name'],
  ['Content', 'content', contentState(), 'Content title'],
])('allows an existing %s review to reach the API after grant loss and refreshes a refusal once', async (label, grant, item, field) => {
  const record = { ...item, id: directoryId(1), version: 1 }
  const reply = Promise.withResolvers()
  const save = vi.fn(() => reply.promise)
  let restricted = false
  const account = vi.fn(() => ({ id: 'admin', role: 'admin', name: 'Admin', approvalNeeded: { [grant]: restricted } }))
  const path = label === 'Content' ? 'content' : label.toLowerCase() + 's'
  const page = async () => ({ items: [record], categories: mockPolicy.exerciseCategories, currentPage: 1, pageCount: 1, total: 1 })
  await show(path + '/' + record.id, {
    readCataloguePage: page, readContentPage: page, readContent: async () => ({}),
    packageService: { save }, exerciseLibraryService: { save }, contentService: { save },
  }, account)
  if (label !== 'Content') {
    await screen.findByRole('heading', { name: record.name })
    await press('Edit ' + label)
  }
  await screen.findByDisplayValue(label === 'Content' ? record.title : record.name)
  change(field, 'Draft proposal')
  await press('Save ' + label)
  expect(await screen.findByRole('dialog')).toBeVisible()
  restricted = true
  await act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
  const confirm = within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirm' })
  expect(confirm).toBeEnabled()
  expect(save).not.toHaveBeenCalled()
  await act(async () => fireEvent.click(confirm))
  expect(save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: record.id, expectedVersion: 1 }))
  expect(confirm).toBeDisabled()
  expect(document.querySelectorAll('.saving-spinner')).toHaveLength(1)
  const reads = account.mock.calls.length
  await act(async () => reply.reject(Object.assign(new Error('Editing access was withdrawn.'), { status: 403, code: 'forbidden' })))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getAllByRole('alert')).toHaveLength(1)
  expect(screen.getByRole('alert')).toHaveTextContent('Editing access was withdrawn.')
  expect(screen.getByDisplayValue('Draft proposal')).toBeDisabled()
  expect(screen.queryByRole('button', { name: 'Save ' + label })).toBeNull()
  expect(account).toHaveBeenCalledTimes(reads + 1)
  expect(save).toHaveBeenCalledOnce()
})
