import userEvent from '@testing-library/user-event'
import { render } from '../../test/renderWithNotifications.jsx'
import { afterEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { ActionConfirmationProvider } from '../../components/ActionConfirmationProvider.jsx'
import { EditGuardProvider } from '../../components/EditGuardProvider.jsx'
import { contentRecord } from '../../services/apiContent.js'
import { createApiPortalAdapter } from '../../services/apiPortalAdapter.js'
import { createPortalServices } from '../../services/portalService.js'
import { failure, jsonResponse, sessionInfo } from '../../test/api.js'
import { directoryId } from '../../test/directory.js'
import { contentDraft, contentState } from '../../test/contentApi.js'
import ContentManagementPage from './ContentManagementPage.jsx'
import ApiContentWorkspace from './ApiContentWorkspace.jsx'

vi.mock('../../hooks/usePortalActions.js', () => ({ default: () => ({ runAction: operation => operation() }) }))
afterEach(cleanup)
const saved = contentRecord(contentState())
const wrap = child => <ActionConfirmationProvider><EditGuardProvider>{child}</EditGuardProvider></ActionConfirmationProvider>
function show(props = {}) {
  const options = { entries: [saved], detailId: saved.id, onSave: vi.fn(), onNavigate: vi.fn(), onBack: vi.fn(), guardUncertain: true, ...props }
  const view = value => wrap(<ContentManagementPage {...value} />)
  return { ...render(view(options)), options, view }
}
async function submit() {
  fireEvent.click(screen.getByRole('button', { name: 'Save Content', exact: true }))
  fireEvent.click(within(await screen.findByRole('dialog', { name: 'Save content?' })).getByRole('button', { name: 'Confirm', description: 'Save Content', exact: true }))
}

it('freezes an uncertain edit and checks the original values without another confirmation', async () => {
  const onSave = vi.fn().mockRejectedValueOnce(new Error('Interrupted')).mockResolvedValue({ ...saved, title: 'Changed', version: 2 })
  show({ onSave })
  fireEvent.change(screen.getByLabelText('Content title'), { target: { value: 'Changed' } })
  await submit()
  expect(await screen.findByText('Interrupted')).toBeInTheDocument()
  expect(screen.getByLabelText('Content title')).toBeDisabled()
  expect(screen.queryByRole('button', { name: /Check|Retry/ })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Save Content' }))
  await screen.findByRole('heading', { name: 'Changed' })
  expect(onSave).toHaveBeenCalledTimes(2)
  expect(onSave.mock.calls[1][0]).toEqual({ ...onSave.mock.calls[0][0], retryOnly: true })
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

it('retains the reviewed version when a newer record arrives during editing', async () => {
  const { options, rerender, view } = show({ onSave: vi.fn().mockRejectedValue(Object.assign(new Error('Changed elsewhere'), { status: 409 })) })
  fireEvent.change(screen.getByLabelText('Content body'), { target: { value: 'My edit' } })
  rerender(view({ ...options, entries: [{ ...saved, version: 2, body: 'Someone else' }] }))
  await submit()
  expect(await screen.findByRole('alert')).toHaveTextContent('The content changed and your edits weren’t saved — review the latest details before trying again.')
  expect(screen.getByLabelText('Content body')).toHaveValue('My edit')
  expect(options.onSave).toHaveBeenCalledWith({ id: saved.id, expectedVersion: 1, draft: { ...contentDraft, body: 'My edit' } })
  expect(screen.getByLabelText('Content body')).toBeEnabled()
})

it('uses the confirmed revision when explicitly editing again after success', async () => {
  const onSave = vi.fn().mockResolvedValue({ ...saved, version: 2, title: 'First edit' })
  show({ onSave })
  fireEvent.change(screen.getByLabelText('Content title'), { target: { value: 'First edit' } })
  await submit()
  fireEvent.click(await screen.findByRole('button', { name: 'Edit Content', exact: true }))
  fireEvent.change(screen.getByLabelText('Content title'), { target: { value: 'Second edit' } })
  await submit()
  await waitFor(() => expect(onSave).toHaveBeenCalledTimes(2))
  expect(onSave.mock.calls[1][0]).toMatchObject({ expectedVersion: 2, draft: { title: 'Second edit' } })
})

it('retires loaded content immediately on a changed login generation', async () => {
  let complete
  const services = { readContent: vi.fn().mockResolvedValueOnce({ entries: [saved], pending: null }).mockReturnValueOnce(new Promise(resolve => { complete = resolve })) }
  const view = generation => wrap(<ApiContentWorkspace services={services} generation={generation} detailId={saved.id} />)
  const { rerender } = render(view(1))
  await waitFor(() => expect(screen.getByLabelText('Content title')).toHaveValue(saved.title))
  rerender(view(2))
  expect(screen.getByLabelText('Content title')).toHaveValue('')
  expect(screen.getByLabelText('Content title')).toBeDisabled()
  expect(screen.queryByDisplayValue(saved.title)).not.toBeInTheDocument()
  expect(screen.getByText('Loading content title…')).toBeInTheDocument()
  expect(screen.getByText('Loading content status…')).toBeInTheDocument()
  await act(async () => complete({ entries: [], pending: null }))
  expect(screen.queryByLabelText('Content title')).not.toBeInTheDocument()
})

it('replaces the editor with an honest submitted state after approval submission', async () => {
  const onSave = vi.fn().mockRejectedValue(Object.assign(new Error('Submitted for Owner approval.'), { code: 'APPROVAL_PENDING', status: 409 }))
  const { options } = show({ onSave })
  fireEvent.change(screen.getByLabelText('Content title'), { target: { value: 'Needs review' } })
  await submit()
  expect(await screen.findByRole('status')).toHaveTextContent('No changes have been applied.')
  expect(screen.queryByRole('button', { name: 'Save Content', exact: true })).not.toBeInTheDocument()
  expect(screen.queryByRole('heading', { name: 'Needs review' })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'View Requests' }))
  expect(options.onNavigate).toHaveBeenCalledWith('messages')
  expect(onSave).toHaveBeenCalledTimes(1)
})

it('keeps the content form geometry while unknown values load without a guessed status', () => {
  const { container, options } = show({ loading: true, entries: [] })
  expect(container.querySelector('.content-form')).toBeInTheDocument()
  expect(container.querySelector('textarea')).toHaveAttribute('rows', '10')
  expect(container.querySelector('fieldset')).toBeDisabled()
  expect(screen.getAllByRole('status')).toHaveLength(4)
  expect(container.querySelectorAll('.resource-loading-bar')).toHaveLength(4)
  expect(screen.getByRole('button', { name: 'Create Content' })).toBeDisabled()
  expect(options.onSave).not.toHaveBeenCalled()
})

it('finds a stored title by its visible or pasted text without rewriting it', () => {
  const title = 'Studio\tHours'
  show({ detailId: undefined, entries: [{ ...saved, title }] })
  fireEvent.click(screen.getByRole('button', { name: 'List filters' }))
  const search = screen.getByRole('searchbox', { name: 'Search content' })
  for (const value of ['Studio Hours', 'Other', title]) {
    fireEvent.change(search, { target: { value } })
    if (value === 'Other') expect(screen.queryByText('Studio Hours')).toBeNull()
    else expect(screen.getByText('Studio Hours').textContent).toBe(title)
  }
})

it('includes the final character of a full-length title after a non-BMP symbol', async () => {
  const user = userEvent.setup()
  const title = '🏋' + 'a'.repeat(171) + ' week #'
  show({ detailId: undefined, entries: [{ ...saved, title: title + '1' }, { ...saved, id: directoryId(99), title: title + '2' }] })
  fireEvent.click(screen.getByRole('button', { name: 'List filters' }))
  const search = screen.getByRole('searchbox', { name: 'Search content' })
  await user.click(search)
  await user.paste(title + '2')
  expect(search).toHaveValue(title + '2')
  expect(screen.getByText(title + '2')).toBeVisible()
  expect(screen.queryByText(title + '1')).toBeNull()
})

it('keeps server body-search matches when paged summaries omit bodies', async () => {
  const { body: _body, ...summary } = saved
  const readPage = vi.fn().mockResolvedValue({ items: [summary], currentPage: 1, pageCount: 1, total: 1 })
  show({ detailId: undefined, entries: [], readPage })
  fireEvent.click(screen.getByRole('button', { name: 'List filters' }))
  fireEvent.change(screen.getByRole('searchbox', { name: 'Search content' }), { target: { value: 'only in body' } })
  await waitFor(() => expect(readPage).toHaveBeenCalledWith({ page: 1, query: 'only in body', status: '' }))
  expect(await screen.findByText(saved.title)).toBeInTheDocument()
})

it('opens a direct content editor without downloading the full collection', async () => {
  const services = { readContent: vi.fn().mockResolvedValue({ pending: null }) }
  const readPage = vi.fn().mockResolvedValue({ items: [saved], currentPage: 1, pageCount: 1, total: 1 })
  render(wrap(<ApiContentWorkspace services={services} readPage={readPage} generation={1} detailId={saved.id} />))
  await waitFor(() => expect(screen.getByLabelText('Content body')).toHaveValue(saved.body))
  expect(services.readContent).toHaveBeenCalledWith({ recoveryOnly: true, id: saved.id })
  expect(readPage).toHaveBeenCalledWith({ subject: saved.id })
})

it.each([true, false])('retains the correct interrupted content draft when switching entries (cached %s)', async cached => {
  const entries = [contentState(), contentState({ id: directoryId(71), key: 'studio/hours', title: 'Hours' })]
  const writes = []
  const fetchImpl = vi.fn(async (url, options) => {
    if (url.endsWith('/me')) return jsonResponse({ ...sessionInfo(), readCaching: cached })
    if (url.includes('/content-saves/')) return failure('not_found', 404)
    if (options.method === 'POST') {
      writes.push(JSON.parse(options.body))
      throw new Error('Interrupted')
    }
    if (url.endsWith('/api/content')) return jsonResponse(entries)
    throw new Error('Unexpected content request')
  })
  const services = createPortalServices(createApiPortalAdapter({ fetchImpl })).forSession(0)
  const readPage = cached ? vi.fn(async ({ subject }) => ({ items: entries.filter(row => row.id === subject).map(contentRecord) })) : undefined
  const node = detailId => wrap(<ApiContentWorkspace services={services} generation={0} detailId={detailId} readPage={readPage} />)
  const app = render(node(entries[0].id))
  for (const row of entries) {
    app.rerender(node(row.id))
    await waitFor(() => expect(screen.getByLabelText('Content title')).toHaveValue(row.title))
    fireEvent.change(screen.getByLabelText('Content title'), { target: { value: row.title + ' draft' } })
    await submit()
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(writes.at(-1)?.id).toBe(row.id)
    expect(screen.getByLabelText('Content title')).toBeDisabled()
  }
  expect(writes.map(row => row.id)).toEqual(entries.map(row => row.id))
  for (const row of entries) {
    app.rerender(node(row.id))
    await waitFor(() => expect(screen.getByLabelText('Content title')).toHaveValue(row.title + ' draft'))
    expect(screen.getByLabelText('Content title')).toBeDisabled()
  }
  expect(writes).toHaveLength(2)
})

it('updates a pristine editor to a newer confirmed projection', async () => {
  const { options, rerender, view } = show()
  rerender(view({ ...options, entries: [{ ...saved, version: 2, body: 'New confirmed body' }] }))
  await waitFor(() => expect(screen.getByLabelText('Content body')).toHaveValue('New confirmed body'))
  expect(screen.getByRole('button', { name: 'Save Content', exact: true })).toBeDisabled()
})

it('does not restart receipt recovery or lose a draft on an unrelated passive revision', async () => {
  const services = { readContent: vi.fn().mockResolvedValueOnce({ pending: null }).mockRejectedValue(new Error('Transient offline')) }
  const readPage = vi.fn().mockResolvedValue({ items: [saved], currentPage: 1, pageCount: 1, total: 1 })
  const view = revision => wrap(<ApiContentWorkspace services={services} readPage={readPage} generation={1} revision={revision} detailId={saved.id} />)
  const { rerender } = render(view('one'))
  await waitFor(() => expect(screen.getByLabelText('Content body')).toHaveValue(saved.body))
  fireEvent.change(screen.getByLabelText('Content body'), { target: { value: 'Keep this local draft' } })
  rerender(view('two'))
  await waitFor(() => expect(readPage).toHaveBeenCalledTimes(2))
  expect(services.readContent).toHaveBeenCalledTimes(1)
  expect(screen.getByLabelText('Content body')).toHaveValue('Keep this local draft')
})

it('rejects invalid and oversized content without silently discarding pasted text', () => {
  const { options } = show()
  for (const [label, value] of [['Content title', '\u200b'], ['Content key', 'a'.repeat(121)], ['Content body', 'x'.repeat(20001)]]) {
    const input = screen.getByLabelText(label)
    fireEvent.change(input, { target: { value } })
    fireEvent.click(screen.getByRole('button', { name: 'Save Content', exact: true }))
    expect(input).toHaveValue(value)
    expect(input).toHaveAttribute('aria-invalid', 'true')
  }
  expect(options.onSave).not.toHaveBeenCalled()
  expect(screen.queryByRole('dialog')).toBeNull()
})

it('reads current content after a rejection and requires review before replacing a concurrent edit', async () => {
  const changed = { ...saved, body: 'Published elsewhere', version: 8 }
  const readPage = vi.fn().mockResolvedValueOnce({ items: [saved] }).mockResolvedValue({ items: [changed] })
  const save = vi.fn().mockRejectedValueOnce({ status: 409, code: 'state_conflict', message: 'Content changed.' })
    .mockResolvedValueOnce({ ...changed, body: 'Typed here', version: 9 })
  const services = { readContent: vi.fn().mockResolvedValue({}), contentService: { save } }
  render(wrap(<ApiContentWorkspace generation={0} detailId={saved.id} services={services} readPage={readPage} onNavigate={vi.fn()} />))
  fireEvent.change(await screen.findByDisplayValue(saved.body), { target: { value: 'Typed here' } })
  await submit()
  await screen.findByRole('alert')
  expect(readPage).toHaveBeenLastCalledWith({ subject: saved.id, revalidate: true })
  expect(screen.getByLabelText('Content body')).toHaveValue('Typed here')
  fireEvent.click(screen.getByRole('button', { name: 'Save Content' }))
  const dialog = screen.getByRole('dialog')
  expect(dialog).toHaveTextContent(changed.body)
  expect(dialog).toHaveTextContent('Typed here')
  expect(save).toHaveBeenCalledOnce()
  fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm' }))
  await waitFor(() => expect(save).toHaveBeenLastCalledWith({ id: saved.id, expectedVersion: 8, draft: { ...contentDraft, body: 'Typed here' } }))
})
