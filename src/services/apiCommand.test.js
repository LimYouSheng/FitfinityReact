import { expect, it, vi } from 'vitest'
import { failure } from '../test/api.js'
import { ApiError, createApiClient } from './apiClient.js'
import { reconciledCommand } from './apiCommand.js'

it.each([true, false])('serializes explicit retries while the original receipt is being checked (committed: %s)', async committed => {
  let resolveReceipt, rejectReceipt
  const receipt = new Promise((resolve, reject) => { resolveReceipt = resolve; rejectReceipt = reject })
  const http = {
    post: vi.fn().mockRejectedValueOnce(new ApiError('NETWORK_ERROR', 'Lost response')).mockResolvedValue({ saved: true }),
    get: vi.fn(() => receipt),
  }
  const command = reconciledCommand(http, async () => ({ user: { role: 'owner' }, sessionGeneration: 1 }), {
    label: 'Probe', path: () => '/write', receiptPath: '/receipt', validate: value => value,
  })
  await expect(command({ value: 'original' }, 1)).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
  const retry = command({ value: 'original' }, 1)
  await vi.waitFor(() => expect(http.get).toHaveBeenCalledTimes(1))
  await expect(command({ value: 'original' }, 1)).rejects.toMatchObject({ code: 'SAVE_PENDING' })
  if (committed) resolveReceipt({ saved: true })
  else rejectReceipt(new ApiError('not_found', 'No receipt', 404))
  await expect(retry).resolves.toEqual({ saved: true })
  expect(http.post).toHaveBeenCalledTimes(committed ? 1 : 2)
})

it('keeps uncertain intent when a receipt read is denied rather than treating it as a write rejection', async () => {
  const http = { post: vi.fn().mockRejectedValue(new ApiError('NETWORK_ERROR', 'Lost response')), get: vi.fn().mockRejectedValue(new ApiError('forbidden', 'Denied', 403)) }
  const command = reconciledCommand(http, async () => ({ user: { role: 'owner' }, sessionGeneration: 1 }), {
    label: 'Probe', path: () => '/write', receiptPath: '/receipt', validate: value => value,
  })
  await expect(command({ value: 'original' }, 1)).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
  await expect(command({ value: 'original' }, 1)).rejects.toMatchObject({ code: 'forbidden' })
  expect(command.pendingInput(1)).toEqual({ value: 'original' })
  expect(http.post).toHaveBeenCalledTimes(1)
  expect(command.pendingInput(2)).toBeNull()
})

it.each(['APPROVAL_PENDING', 'approval_closed'])('retires an uncertain submission when its receipt confirms %s without repeating POST', async code => {
  const http = {
    post: vi.fn().mockRejectedValue(new ApiError('NETWORK_ERROR', 'Lost response')),
    get: vi.fn().mockRejectedValue(new ApiError(code, 'Original proposal confirmed', 409)),
  }
  const command = reconciledCommand(http, async () => ({ user: { role: 'admin' }, sessionGeneration: 1 }), {
    label: 'Content', path: () => '/write', receiptPath: '/receipt', validate: value => value,
  })
  await expect(command({ title: 'Reviewed' }, 1)).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
  expect(command.pendingInput(1)).toEqual({ title: 'Reviewed' })
  await expect(command.reconcile(1)).rejects.toMatchObject({ code })
  expect(command.pendingInput(1)).toBeNull()
  expect(http.post).toHaveBeenCalledTimes(1)
  expect(http.get).toHaveBeenCalledTimes(1)
})


it('publishes validated new commits separately from historical receipt recovery', async () => {
  const committed = vi.fn()
  const http = { reconcileMutation: vi.fn(), post: vi.fn().mockResolvedValueOnce({ version: 2 }).mockRejectedValueOnce(new ApiError('NETWORK_ERROR', 'Lost response')), get: vi.fn().mockResolvedValue({ version: 3 }) }
  const command = reconciledCommand(http, async () => ({ user: { role: 'owner' }, sessionGeneration: 1 }), {
    label: 'Profile', path: () => '/write', receiptPath: '/receipt', validate: value => value, committed,
  })
  await command({ expectedVersion: 1 }, 1)
  expect(committed).toHaveBeenCalledExactlyOnceWith({ version: 2 }, { expectedVersion: 1 }, 1)
  expect(http.reconcileMutation).not.toHaveBeenCalled()
  await expect(command({ expectedVersion: 2 }, 1)).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
  expect(await command.reconcile(1)).toEqual({ input: { expectedVersion: 2 }, result: { version: 3 } })
  expect(committed).toHaveBeenCalledTimes(1)
  expect(http.reconcileMutation).toHaveBeenCalledExactlyOnceWith('/write', 1)
})

it('does not publish a pending proposal as committed domain data', async () => {
  const committed = vi.fn()
  const http = { post: vi.fn().mockResolvedValue({ pending: true }), get: vi.fn() }
  const command = reconciledCommand(http, async () => ({ user: { role: 'owner' }, sessionGeneration: 1 }), {
    label: 'Proposal', path: () => '/write', receiptPath: '/receipt', validate: value => value, complete: value => !value.pending, committed,
  })
  await expect(command({ value: 'proposed' }, 1)).rejects.toMatchObject({ code: 'SAVE_PENDING' })
  expect(committed).not.toHaveBeenCalled()
  expect(command.pendingInput(1)).toEqual({ value: 'proposed' })
})

it('looks up an outgoing Trainer’s own handoff receipt after revocation and never repeats the transfer', async () => {
  let handler
  const http = {
    trackSessionIntent: intent => { handler = intent },
    post: vi.fn().mockRejectedValueOnce(new ApiError('NETWORK_ERROR', 'Lost response')),
    get: vi.fn().mockResolvedValue({ outcome: 'applied' }),
    reconcileMutation: vi.fn(),
  }
  const command = reconciledCommand(http, async () => ({ user: { role: 'trainer' }, sessionGeneration: 0 }), {
    label: 'Trainer session change', roles: ['trainer'], path: () => '/session/trainer-change',
    receiptPath: '/receipts', validate: value => value, keyFor: () => 'original',
  })
  await expect(command({ sessionId: 'booking', kind: 'trainer' }, 0)).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
  await handler.retire('booking', 0)
  expect(http.get).toHaveBeenCalledExactlyOnceWith('/receipts/original', { expectedGeneration: 0, readPriority: 'recovery' })
  expect(http.reconcileMutation).toHaveBeenCalledExactlyOnceWith('/session/trainer-change', 0)
  expect(command.pendingInput(0)).toBeNull()
  expect(http.post).toHaveBeenCalledOnce()
})

it('retires unresolved input and the update hold on logout without needing another save', async () => {
  const http = createApiClient({ origin: 'https://example.test', fetchImpl: vi.fn().mockRejectedValue(new Error('Lost response')) })
  http.remember({ csrfToken: 'a'.repeat(64) })
  const save = reconciledCommand(http, async () => ({ user: { role: 'owner' }, sessionGeneration: http.generation() }), {
    path: () => '/api/notes', receiptPath: '/api/receipts', label: 'Notes', validate: value => value,
  })
  await expect(save({ note: 'Local draft' })).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
  expect(http.hasUnconfirmedSave()).toBe(true)
  expect(save.pendingInput(0)).toEqual({ note: 'Local draft' })
  http.clear()
  expect(save.pendingInput(0)).toBeNull()
  expect(http.hasUnconfirmedSave()).toBe(false)
})

it('keeps other unresolved work held when one receipt is denied and clears it on terminal expiry', async () => {
  const lost = new Error('Lost response')
  const fetchImpl = vi.fn().mockRejectedValueOnce(lost).mockRejectedValueOnce(lost)
    .mockResolvedValueOnce(failure('forbidden', 403)).mockResolvedValueOnce(failure('SESSION_EXPIRED', 401))
  const http = createApiClient({ origin: 'https://example.test', fetchImpl })
  http.remember({ csrfToken: 'a'.repeat(64) })
  const make = label => reconciledCommand(http, async () => ({ user: { role: 'owner' }, sessionGeneration: 0 }), {
    label, path: () => '/api/' + label, receiptPath: '/api/receipts', validate: value => value,
  })
  const forms = make('assessments'), notes = make('notes')
  await expect(forms({ answer: 'Draft' }, 0)).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
  await expect(notes({ note: 'Review' }, 0)).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
  expect(await forms.reconcile(0, { retireDeniedReceipt: true })).toBeNull()
  expect(forms.pendingInput(0)).toBeNull()
  expect(notes.pendingInput(0)).toEqual({ note: 'Review' })
  expect(http.hasUnconfirmedSave()).toBe(true)
  await expect(notes.reconcile(0)).rejects.toMatchObject({ code: 'SESSION_EXPIRED' })
  expect(http.hasUnconfirmedSave()).toBe(false)
  expect(notes.pendingInput(0)).toBeNull()
  expect(fetchImpl.mock.calls.map(([, options]) => options.method)).toEqual(['POST', 'POST', 'GET', 'GET'])
})

it('keeps a replacement attempt when an old receipt denial arrives late', async () => {
  const receipt = Promise.withResolvers()
  const http = {
    ...createApiClient({ origin: 'https://example.test' }),
    post: vi.fn().mockRejectedValue(new ApiError('NETWORK_ERROR', 'Lost response')),
    get: vi.fn().mockReturnValueOnce(receipt.promise).mockResolvedValueOnce({ saved: true }),
  }
  const save = reconciledCommand(http, async () => ({ user: { role: 'owner' }, sessionGeneration: 0 }), {
    label: 'Assessment', path: () => '/write', receiptPath: '/receipt', validate: value => value,
  })
  await expect(save({ draft: 1 }, 0)).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
  const original = save.reconcile(0, { retireDeniedReceipt: true })
  await vi.waitFor(() => expect(http.get).toHaveBeenCalledOnce())
  // Reads for the same attempt now share a promise. Retire the first
  // intent on grant loss before testing a late denial against its replacement.
  save.retireForGrantLoss(0)
  expect(http.hasUnconfirmedSave()).toBe(false)
  await expect(save({ draft: 2 }, 0)).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
  receipt.reject(new ApiError('forbidden', 'Denied', 403))
  await expect(original).resolves.toBeNull()
  expect(save.pendingInput(0)).toEqual({ draft: 2 })
  expect(http.hasUnconfirmedSave()).toBe(true)
  expect(http.post).toHaveBeenCalledTimes(2)
})

it('separates pending saves by record, shares verification of a session and drops only the revoked booking', async () => {
  const intents = []
  const http = {
    trackSessionIntent: intent => intents.push(intent),
    post: vi.fn().mockRejectedValue(new ApiError('NETWORK_ERROR', 'Offline')),
    get: vi.fn().mockResolvedValue({ ok: true }),
  }
  const save = reconciledCommand(http, async () => ({ user: { role: 'trainer' }, sessionGeneration: 1 }), {
    label: 'Booking', roles: ['trainer'], path: () => '/book', receiptPath: '/checks',
    validate: value => value, scopeFor: input => input.sessionId, keyFor: input => input.sessionId,
  })
  const send = sessionId => save({ sessionId }, 1)
  for (const id of ['A', 'B']) await expect(send(id)).rejects.toMatchObject({ commandPending: true })
  expect(intents).toHaveLength(1)
  expect(intents[0].subjects(1)).toEqual(['A', 'B'])
  expect(save.pendingInputs(1)).toEqual([{ sessionId: 'A' }, { sessionId: 'B' }])
  expect(save.pendingInput(2, 'B')).toBeNull()
  await intents[0].retire('A', 1)
  expect(save.pendingInput(1, 'A')).toBeNull()
  expect(save.pendingInput(1, 'B')).toEqual({ sessionId: 'B' })
  expect(await save.reconcile(1, { scope: 'B' })).toEqual({ input: { sessionId: 'B' }, result: { ok: true } })
  expect(http.get).toHaveBeenCalledExactlyOnceWith('/checks/B', expect.anything())
  expect(http.post).toHaveBeenCalledTimes(2)
  expect(save.hasPending(1)).toBe(false)
})

it('distinguishes a failed first verification and a committed response arriving before a matching retry', async () => {
  const verify = vi.fn().mockRejectedValueOnce(new ApiError('service_unavailable', 'Offline', 503))
    .mockImplementation(async generation => ({ user: { role: 'owner' }, sessionGeneration: generation }))
  const http = { post: vi.fn().mockRejectedValue(new Error('missing response')), get: vi.fn().mockResolvedValue({ version: 2 }) }
  const save = reconciledCommand(http, verify, { label: 'Notes', path: () => '/notes', receiptPath: '/checks', validate: value => value })
  const draft = { id: 'a', notes: 'Keep me' }
  await expect(save(draft, 1)).rejects.toMatchObject({ commandPending: false })
  expect(http.post).not.toHaveBeenCalled()
  await expect(save(draft, 1)).rejects.toMatchObject({ commandPending: true })
  await save.reconcile(1)
  expect(save.hasPending(1)).toBe(false)
  await expect(save({ ...draft, id: 'b' }, 1, { retryOnly: true })).rejects.toMatchObject({ code: 'SAVE_SETTLED' })
  await expect(save(draft, 1, { retryOnly: true })).resolves.toEqual({ version: 2 })
  await expect(save(draft, 2, { retryOnly: true })).rejects.toMatchObject({ code: 'SAVE_SETTLED' })
  expect(http.post).toHaveBeenCalledTimes(1)
})

it('lets a second target settle during a receipt outage and returns each passive result once in its own login', async () => {
  const offline = new ApiError('SAVE_UNCERTAIN', 'Offline')
  const http = {
    post: vi.fn().mockRejectedValue(new Error('Lost')),
    get: vi.fn().mockRejectedValueOnce(offline).mockResolvedValueOnce('b').mockResolvedValueOnce('a'),
    onSessionClear: vi.fn(),
  }
  const save = reconciledCommand(http, async () => ({ user: { role: 'owner' }, sessionGeneration: 1 }), {
    scopeFor: input => input.id, keyFor: input => input.id,
    label: 'Review', path: input => '/review/' + input.id, receiptPath: '/checks', validate: value => value,
  })
  for (const id of ['a', 'b']) await expect(save({ id }, 1)).rejects.toMatchObject({ commandPending: true })
  await expect(save.reconcile(1)).resolves.toEqual({ input: { id: 'b' }, result: 'b' })
  expect(save.pendingInputs(1)).toEqual([{ id: 'a' }])
  await save.reconcile(1)
  save.retireForGrantLoss(1, 'unrelated')
  const retry = id => save({ id }, 1, { retryOnly: true })
  await expect(retry('b')).resolves.toBe('b')
  await expect(retry('b')).rejects.toMatchObject({ code: 'SAVE_SETTLED' })
  http.onSessionClear.mock.calls[0][0]()
  await expect(retry('a')).rejects.toMatchObject({ code: 'SAVE_SETTLED' })
  expect(http.post).toHaveBeenCalledTimes(2)
})
