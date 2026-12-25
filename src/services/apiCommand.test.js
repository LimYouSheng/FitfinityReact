import { expect, it, vi } from 'vitest'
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
