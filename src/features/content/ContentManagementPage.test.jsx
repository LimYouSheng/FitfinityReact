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
  fireEvent.click(screen.getByRole('button', { name: 'Edit Content' }))
  expect(screen.getByLabelText('Content title')).toBeEnabled()
  fireEvent.change(screen.getByLabelText('Content title'), { target: { value: 'Second edit' } })
  await submit()
  expect(onSave).toHaveBeenLastCalledWith({ id: saved.id, expectedVersion: 2, draft: { ...contentDraft, title: 'Second edit' } })
})

it('submits the reviewed content version after a background update and keeps the rejected draft', async () => {
  const { options, rerender, view } = show({ onSave: vi.fn().mockRejectedValue(Object.assign(new Error('Changed elsewhere'), { status: 409 })) })
  fireEvent.change(screen.getByLabelText('Content body'), { target: { value: 'My edit' } })
  rerender(view({ ...options, entries: [{ ...saved, version: 2, body: 'Someone else' }] }))
  fireEvent.click(screen.getByRole('button', { name: 'Save Content' }))
  const review = within(await screen.findByRole('dialog'))
  expect(screen.getByRole('dialog')).not.toHaveTextContent('Someone else')
  expect(screen.getByLabelText('Content body')).toHaveValue('My edit')
  expect(options.onSave).not.toHaveBeenCalled()
  fireEvent.click(review.getByRole('button', { name: 'Confirm' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('The content changed and your edits weren’t saved — review the latest details before trying again.')
  expect(screen.getByLabelText('Content body')).toHaveValue('My edit')
  expect(options.onSave).toHaveBeenCalledWith({ id: saved.id, expectedVersion: 1, draft: { ...contentDraft, body: 'My edit' } })
  expect(screen.getByLabelText('Content body')).toBeEnabled()
})

it.each([false, true])('keeps the latest verified content after a conflict and further refresh (reverted %s)', async reverted => {
  const intermediate = { ...saved, body: 'Intermediate copy', version: 2 }
  const latest = { ...saved, body: 'Latest saved copy', version: 3 }
  const proposal = reverted ? 'New edit' : 'Retained proposal'
  const onSave = vi.fn().mockRejectedValueOnce({ status: 409, code: 'state_conflict' })
    .mockResolvedValue({ ...latest, body: proposal, version: 4 })
  const { options, view, rerender } = show({ onSave, readCurrent: async () => intermediate })
  const field = screen.getByLabelText('Content body')
  fireEvent.change(field, { target: { value: 'Retained proposal' } })
  await submit()
  await screen.findByRole('alert')
  if (reverted) fireEvent.change(field, { target: { value: intermediate.body } })
  await act(async () => rerender(view({ ...options, entries: [latest] })))
  expect(field).toHaveValue(reverted ? latest.body : proposal)
  if (reverted) fireEvent.change(field, { target: { value: proposal } })
  fireEvent.click(screen.getByRole('button', { name: 'Save Content' }))
  const dialog = screen.getByRole('dialog')
  expect(dialog).not.toHaveTextContent(intermediate.body)
  if (!reverted) expect(dialog).toHaveTextContent(/Saved Latest saved copy.*Your draft Retained proposal/)
  expect(onSave).toHaveBeenCalledOnce()
  await act(async () => fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm' })))
  expect(onSave).toHaveBeenLastCalledWith({ id: saved.id, expectedVersion: 3, draft: { ...contentDraft, body: proposal } })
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

it.each([false, true])('shows the newest checked details after saving Content (read only %s)', async readOnly => {
  const committed = { ...saved, version: 2, body: 'My published copy' }
  const latest = { ...saved, version: 3, title: 'New title', status: 'ready', body: 'Updated elsewhere' }
  const { options, view, rerender } = show({ onSave: vi.fn().mockResolvedValue(committed) })
  fireEvent.change(screen.getByLabelText('Content body'), { target: { value: committed.body } })
  await submit()
  await screen.findByText(committed.body)
  rerender(view({ ...options, readOnly, entries: [latest] }))
  expect(screen.getByRole('heading', { name: latest.title })).toBeVisible()
  expect(screen.getByText(latest.body)).toBeVisible()
  expect(screen.queryByText(committed.body)).toBeNull()
  const edit = screen.queryByRole('button', { name: 'Edit Content' })
  if (readOnly) {
    expect(edit).toBeNull()
    expect(screen.queryByLabelText('Content body')).toBeNull()
  } else {
    fireEvent.click(edit)
    const field = screen.getByLabelText('Content body')
    expect(field).toHaveValue(latest.body)
    fireEvent.change(field, { target: { value: 'Unsaved proposal' } })
    rerender(view({ ...options, entries: [{ ...latest, version: 4, body: 'Later edit' }] }))
    expect(field).toHaveValue('Unsaved proposal')
  }
  expect(options.onSave).toHaveBeenCalledOnce()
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

it.each([[saved.id, 'Save'], ['new', 'Create']])('keeps the correct form and action while content %s loads', (detailId, action) => {
  const { container, options } = show({ detailId, loading: true, entries: [] })
  expect(container.querySelector('.content-form')).toBeInTheDocument()
  expect(container.querySelector('textarea')).toHaveAttribute('rows', '10')
  expect(container.querySelector('fieldset')).toBeDisabled()
  expect(screen.getAllByRole('status')).toHaveLength(4)
  expect(container.querySelectorAll('.resource-loading-bar')).toHaveLength(4)
  expect(screen.getByRole('button', { name: action + ' Content' })).toBeDisabled()
  expect(options.onSave).not.toHaveBeenCalled()
})

it('keeps View and the read-only summary through both content reads', async () => {
  const list = Promise.withResolvers()
  const detail = Promise.withResolvers()
  const services = { readContent: vi.fn().mockReturnValueOnce(list.promise).mockReturnValueOnce(detail.promise) }
  const view = detailId => wrap(<ApiContentWorkspace services={services} generation={1} readOnly detailId={detailId} />)
  const { rerender, container } = render(view())
  expect(screen.getByRole('button', { name: 'View' })).toBeDisabled()
  await act(async () => list.resolve({ entries: [saved] }))
  expect(screen.getByRole('button', { name: 'View ' + saved.title })).toBeEnabled()
  rerender(view(saved.id))
  expect(container.querySelector('.content-preview')).toBeInTheDocument()
  expect(screen.getAllByRole('status')).toHaveLength(4)
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /Create|Save|Edit/ })).not.toBeInTheDocument()
  await act(async () => detail.resolve({ entries: [saved] }))
  expect(screen.getByText(saved.body)).toBeVisible()
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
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
  let receiptUnavailable = false
  const fetchImpl = vi.fn(async (url, options) => {
    if (url.endsWith('/me')) return jsonResponse({ ...sessionInfo(), readCaching: cached })
    if (url.includes('/content-saves/')) return receiptUnavailable ? failure('unavailable', 503) : failure('not_found', 404)
    if (options.method === 'POST') {
      writes.push(JSON.parse(options.body))
      throw new Error('Interrupted')
    }
    if (url.endsWith('/api/content')) return jsonResponse(entries)
    throw new Error('Unexpected content request')
  })
  const services = createPortalServices(createApiPortalAdapter({ fetchImpl })).forSession(0)
  const readPage = cached ? vi.fn(async ({ subject }) => ({ items: entries.filter(row => !subject || row.id === subject).map(contentRecord), currentPage: 1, pageCount: 1, total: subject ? 1 : entries.length })) : undefined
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
  receiptUnavailable = true
  app.rerender(node())
  expect(await screen.findByText('Hours')).toBeVisible()
  await act(async () => app.rerender(node(entries[0].id)))
  expect(screen.getByLabelText('Content title')).toHaveValue(entries[0].title + ' draft')
  expect(screen.getByLabelText('Content title')).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Save Content' })).toBeEnabled()
  expect(writes).toHaveLength(2)
  receiptUnavailable = false
  app.rerender(node())
  for (const row of entries) {
    app.rerender(node(row.id))
    await waitFor(() => expect(screen.getByLabelText('Content title')).toHaveValue(row.title + ' draft'))
    expect(screen.getByLabelText('Content title')).toBeDisabled()
  }
  expect(writes).toHaveLength(2)
})

it('settles the matching Content edit once and shows the newer record without a second write', async () => {
  const retained = { id: saved.id, expectedVersion: 1, draft: { ...contentDraft, title: 'My change' } }
  const receipt = { input: structuredClone(retained), result: { ...saved, title: 'My change', version: 2 } }
  const entries = [{ ...saved, title: 'Later change', version: 3 }]
  const { rerender, options, view } = show({ retained, entries })
  expect(screen.getByLabelText('Content title')).toBeDisabled()
  rerender(view({ ...options, receipt: { ...receipt, input: { ...retained, expectedVersion: 2 } } }))
  expect(screen.getByLabelText('Content title')).toHaveValue('My change')
  expect(options.onNavigate).not.toHaveBeenCalled()
  await act(async () => rerender(view({ ...options, receipt })))
  expect(await screen.findByText('Content saved.')).toBeVisible()
  expect(screen.getByText('Later change')).toBeVisible()
  expect(screen.queryByLabelText('Content title')).toBeNull()
  expect(options.onNavigate).toHaveBeenCalledExactlyOnceWith('content/' + saved.id, { replace: true })
  expect(options.onSave).not.toHaveBeenCalled()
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
  const blank = show({ detailId: 'new', entries: [] })
  const create = screen.getByRole('button', { name: 'Create Content' })
  expect(create).toBeDisabled()
  fireEvent.change(screen.getByLabelText('Content title'), { target: { value: 'Studio hours' } })
  expect(create).toBeEnabled()
  fireEvent.click(create)
  expect(screen.getByLabelText('Content key')).toHaveFocus()
  expect(screen.getByLabelText('Content key')).toHaveAttribute('aria-invalid', 'true')
  expect(blank.options.onSave).not.toHaveBeenCalled()
  expect(screen.queryByRole('dialog')).toBeNull()
  blank.unmount()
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

it('pauses the content decision through a direct detail read without remounting the editor', async () => {
  const check = Promise.withResolvers()
  const services = { readContent: vi.fn().mockResolvedValue({ pending: null }), contentService: { save: vi.fn() } }
  const readPage = vi.fn().mockResolvedValueOnce({ items: [saved] }).mockReturnValueOnce(check.promise)
  const view = revision => wrap(<ApiContentWorkspace services={services} readPage={readPage} generation={1} revision={revision} detailId={saved.id} />)
  const { rerender } = render(view(1))
  await waitFor(() => expect(screen.getByLabelText('Content body')).toHaveValue(saved.body))
  fireEvent.change(screen.getByLabelText('Content body'), { target: { value: 'Edited content' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save Content' }))
  const confirm = await screen.findByRole('button', { name: 'Confirm' })
  rerender(view(2))
  expect(confirm).toBeDisabled()
  expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' })).toBeEnabled()
  await act(async () => check.resolve({ items: [saved] }))
  expect(screen.getByRole('button', { name: 'Confirm' })).toBe(confirm)
  expect(confirm).toBeEnabled()
  expect(services.contentService.save).not.toHaveBeenCalled()
})

it('reviews updated content on the next Save without replacing the proposed body', async () => {
  const { options, view, rerender } = show({ onSave: vi.fn().mockResolvedValue({ ...saved, version: 4 }) })
  fireEvent.change(screen.getByLabelText('Content body'), { target: { value: 'My proposed copy' } })
  const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save Content' }))
  save()
  expect(screen.getByRole('dialog')).toBeVisible()
  await act(async () => rerender(view({ ...options, entries: [{ ...saved, body: 'Revised paragraph', version: 3 }] })))
  expect(screen.getByRole('alert')).toHaveTextContent('The content changed and your edits weren’t saved')
  expect(screen.queryByRole('dialog')).toBeNull()
  save()
  expect(screen.getByRole('dialog')).toHaveTextContent('Revised paragraph')
  expect(options.onSave).not.toHaveBeenCalled()
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Confirm' })))
  expect(options.onSave).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    expectedVersion: 3, draft: expect.objectContaining({ body: 'My proposed copy' }),
  }))
})

it('protects changed Content while read only and suppresses an unchanged submission on Enter', () => {
  const { options, view, rerender } = show()
  const field = screen.getByLabelText('Content body')
  const guarded = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }))
  const save = () => screen.getByRole('button', { name: 'Save Content' })
  expect(save()).toBeDisabled()
  expect(guarded()).toBe(false)
  fireEvent.change(field, { target: { value: 'Proposed copy' } })
  expect(save()).toBeEnabled()
  expect(guarded()).toBe(true)
  fireEvent.click(save())
  rerender(view({ ...options, readOnly: true }))
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }))
  expect(screen.getByDisplayValue('Proposed copy')).toBeDisabled()
  expect(screen.queryByRole('button', { name: 'Save Content' })).toBeNull()
  expect(guarded()).toBe(true)
  rerender(view(options))
  expect(field).toBeEnabled()
  fireEvent.change(field, { target: { value: saved.body } })
  expect(save()).toBeDisabled()
  expect(guarded()).toBe(false)
  fireEvent.submit(field.form)
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(options.onSave).not.toHaveBeenCalled()
})
