import { afterEach, expect, it, vi } from 'vitest'
import { confirmReceipt } from './confirmReceipt.js'
import { reconciledCommand } from './apiCommand.js'
import { ApiError } from './apiClient.js'

afterEach(() => vi.useRealTimers())

function setup(get) {
  vi.useFakeTimers()
  const post = vi.fn().mockRejectedValue(Object.assign(new ApiError('NETWORK_ERROR', 'Interrupted'), { requestMethod: 'POST' }))
  const reconcileMutation = vi.fn()
  const save = reconciledCommand({ post, get, confirmReceipt, reconcileMutation },
    async () => ({ user: { role: 'owner' }, sessionGeneration: 1 }),
    { label: 'Change', path: () => '/change', receiptPath: '/receipts', keyFor: () => 'first', validate: value => value })
  return { post, save, reconcileMutation }
}

it('serializes receipt reads, stops on confirmation and never repeats a write', async () => {
  const get = vi.fn().mockRejectedValueOnce(new ApiError('not_found', 'Not yet', 404))
    .mockRejectedValueOnce(new ApiError('BUSY', 'Busy', 429)).mockResolvedValue({ id: 1 })
  const { save, post } = setup(get)
  const result = save({ id: 1 }, 1)
  await vi.advanceTimersByTimeAsync(499)
  expect(get).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(1500)
  expect(get).toHaveBeenCalledTimes(2)
  await vi.advanceTimersByTimeAsync(1)
  await expect(result).resolves.toEqual({ id: 1 })
  expect(get.mock.calls.map(([url]) => url)).toEqual(Array(3).fill('/receipts/first'))
  expect(post).toHaveBeenCalledOnce()
  expect(save.pendingInput(1)).toBeNull()
  expect(vi.getTimerCount()).toBe(0)
  await expect(save({ id: 1 }, 1, { retryOnly: true })).rejects.toMatchObject({
    code: 'SAVE_SETTLED', status: 409, commandPending: false,
  })
  expect(post).toHaveBeenCalledOnce()
})

it('aborts a hung receipt after ten seconds and ignores a late reply', async () => {
  let finish
  const get = vi.fn(() => new Promise(resolve => { finish = resolve }))
  const { save, post, reconcileMutation } = setup(get)
  const result = expect(save({ id: 2 }, 1)).rejects.toMatchObject({ code: 'SAVE_UNCERTAIN', commandPending: true })
  await vi.advanceTimersByTimeAsync(10000)
  await result
  expect(get).toHaveBeenCalledOnce()
  expect(get.mock.calls[0][1].signal.aborted).toBe(true)
  finish({ id: 2 })
  await vi.advanceTimersByTimeAsync(0)
  expect(save.pendingInput(1)).toEqual({ id: 2 })
  expect(reconcileMutation).not.toHaveBeenCalled()
  expect(post).toHaveBeenCalledOnce()
})

it('ends receipt checks immediately on denied access', async () => {
  const get = vi.fn().mockRejectedValue(new ApiError('forbidden', 'Access changed', 403))
  const { save, post } = setup(get)
  await expect(save({ id: 3 }, 1)).rejects.toMatchObject({ status: 403 })
  expect(get).toHaveBeenCalledOnce()
  expect(post).toHaveBeenCalledOnce()
  expect(vi.getTimerCount()).toBe(0)
})

it('shares a pending background read with the reopened editor without another POST', async () => {
  let finish
  const get = vi.fn(() => new Promise(resolve => { finish = resolve }))
  const post = vi.fn().mockRejectedValue(new ApiError('NETWORK_ERROR', 'Lost response'))
  const save = reconciledCommand({ post, get }, async () => ({ user: { role: 'owner' }, sessionGeneration: 1 }),
    { label: 'Change', path: () => '/change', receiptPath: '/receipts', validate: value => value })
  const input = { id: 4 }
  await expect(save(input, 1)).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
  const background = save.reconcile(1)
  await vi.waitFor(() => expect(get).toHaveBeenCalledOnce())
  const deliberate = save(input, 1)
  await vi.waitFor(() => expect(save.hasPending(1)).toBe(false))
  finish(input)
  await expect(background).resolves.toEqual({ input, result: input })
  await expect(deliberate).resolves.toEqual(input)
  expect(get).toHaveBeenCalledOnce()
  expect(post).toHaveBeenCalledOnce()
})

it('never treats a processing receipt as permission to resubmit', async () => {
  const post = vi.fn().mockResolvedValue({ status: 'processing' })
  const get = vi.fn().mockResolvedValue({ status: 'processing' })
  const save = reconciledCommand({ post, get }, async () => ({ user: { role: 'owner' }, sessionGeneration: 1 }),
    { label: 'Change', path: () => '/change', receiptPath: '/receipts', validate: value => value, complete: value => value.status === 'done' })
  await expect(save({ id: 5 }, 1)).rejects.toMatchObject({ code: 'SAVE_PENDING' })
  await expect(save({ id: 5 }, 1)).rejects.toMatchObject({ code: 'SAVE_PENDING' })
  expect(post).toHaveBeenCalledOnce()
  expect(save.pendingInput(1)).toEqual({ id: 5 })
})
