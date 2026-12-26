import { expect, it, vi } from 'vitest'
import { rejectedInlineEdit, submitReviewed } from './rejectedReview.js'

const conflict = { status: 409, code: 'state_conflict' }
it.each([conflict, { status: 409, code: 'VERSION_CONFLICT' }])('reads once after a definitive $code with no second write', async failure => {
  const save = vi.fn().mockRejectedValue(failure)
  const refresh = vi.fn().mockResolvedValue({ id: 'same' })
  await expect(submitReviewed(save, refresh, 'client')).rejects.toMatchObject({ ...failure, message: 'The client changed and your edits weren’t saved — review the latest details before trying again.' })
  expect(refresh).toHaveBeenCalledOnce()
  expect(save).toHaveBeenCalledOnce()
})
it.each([{ ...conflict, commandPending: true }, { ...conflict, packageActionPending: true },
  { ...conflict, assessmentImportPending: true }, { status: 409, code: 'AUTH_BUSY' }, { status: 423 },
  { status: 422 }, { status: 503 }, new Error('offline')])('preserves the original error and pending state for %o', async failure => {
  const refresh = vi.fn()
  await expect(submitReviewed(() => Promise.reject(failure), refresh, 'session')).rejects.toBe(failure)
  expect(refresh).not.toHaveBeenCalled()
})
it('preserves the rejected outcome when a refresh fails', async () => {
  await expect(submitReviewed(() => Promise.reject(conflict), () => Promise.reject(new Error('offline')), 'session'))
    .rejects.toMatchObject({ ...conflict, message: 'Your edits weren’t saved and the latest session details couldn’t be loaded — try again later.' })
})

it('only treats an uncoded inline conflict as final when no receipt is pending', () => {
  expect(rejectedInlineEdit({ status: 409 })).toBe(true)
  for (const flag of ['commandPending', 'packageActionPending', 'assessmentImportPending']) {
    expect(rejectedInlineEdit({ status: 409, [flag]: true })).toBe(false)
  }
  expect(rejectedInlineEdit({ status: 409, code: 'AUTH_BUSY' })).toBe(false)
})
