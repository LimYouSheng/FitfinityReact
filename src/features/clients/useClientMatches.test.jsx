import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import useClientMatches from './useClientMatches.js'

afterEach(cleanup)
const trainer = { id: 'trainer', version: 1, status: 'active', name: 'Reviewed trainer' }
const draft = { packageId: 'package', packageVersion: 1, startDate: '2027-06-07', sessionsPerWeek: 1, genderPreference: 'No gender preference', clientPreferences: [{ days: ['Monday'], from: '18:00', to: '19:00' }] }
const match = { trainerId: 'trainer', trainerVersion: 1, matches: 1, total: 1, schedule: [{ day: 'Monday', from: '18:00', to: '19:00' }] }
const trainers = [trainer]

it('waits for the current onboarding preview when returning to a previously matched draft', async () => {
  const first = Promise.withResolvers(), other = Promise.withResolvers(), current = Promise.withResolvers()
  const preview = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(other.promise).mockReturnValueOnce(current.promise)
  const { result, rerender } = renderHook(({ day }) => useClientMatches(preview, { ...draft, startDate: day }, trainers, true), { initialProps: { day: draft.startDate } })
  await act(async () => first.resolve([match]))
  expect(result.current.matches).toHaveLength(1)
  rerender({ day: '2027-06-14' })
  rerender({ day: draft.startDate })
  expect(result.current).toMatchObject({ loading: true, matches: [] })
  await act(async () => other.resolve([match]))
  expect(result.current).toMatchObject({ loading: true, matches: [] })
  await act(async () => current.resolve([]))
  expect(result.current).toMatchObject({ loading: false, matches: [] })
  expect(preview).toHaveBeenCalledTimes(3)
})

it('ignores a late match from an older draft', async () => {
  const resolve = []
  const preview = vi.fn(() => new Promise(done => resolve.push(done)))
  const { result, rerender } = renderHook(({ day }) => useClientMatches(preview, { ...draft, startDate: day }, trainers, true), { initialProps: { day: draft.startDate } })
  expect(result.current.loading).toBe(true)
  rerender({ day: '2027-06-14' })
  await act(async () => resolve[1]([]))
  expect(result.current.matches).toEqual([])
  await act(async () => resolve[0]([match]))
  expect(result.current.matches).toEqual([])
  expect(result.current.loading).toBe(false)
})

it('rejects a match whose Trainer profile was not reviewed and supports an explicit retry', async () => {
  const stale = [{ ...match, trainerVersion: 2 }]
  const preview = vi.fn().mockResolvedValueOnce(stale).mockResolvedValueOnce(stale).mockResolvedValueOnce([match])
  const { result } = renderHook(() => useClientMatches(preview, draft, trainers, true))
  await waitFor(() => expect(result.current.error).toContain('Trainer details changed'))
  expect(result.current.matches).toEqual([])
  expect(result.current.error).not.toMatch(/reload/i)
  expect(preview).toHaveBeenCalledTimes(2)
  act(() => result.current.retry())
  await waitFor(() => expect(result.current.matches[0]?.trainer).toEqual(trainer))
  expect(result.current.error).toBe('')
})

it('checks a changed Trainer version once and only presents the latest authorized match', async () => {
  const updated = { ...match, trainerVersion: 2 }
  const preview = vi.fn().mockResolvedValueOnce([updated]).mockResolvedValueOnce([{ ...updated, trainerName: 'Current Trainer' }])
  const { result } = renderHook(() => useClientMatches(preview, draft, trainers, true))
  await waitFor(() => expect(result.current.matches[0]?.trainer.name).toBe('Current Trainer'))
  expect(result.current.matches[0].trainer.version).toBe(2)
  expect(preview).toHaveBeenCalledTimes(2)
  expect(preview.mock.calls[1]).toEqual(preview.mock.calls[0])
})

it('does not request matching while a creation is being reconciled', () => {
  const preview = vi.fn()
  const { result } = renderHook(() => useClientMatches(preview, draft, trainers, false))
  expect(result.current.matches).toEqual([])
  expect(preview).not.toHaveBeenCalled()
})

it('uses authorized match labels without roster membership or refetching for unrelated roster edits', async () => {
  const preview = vi.fn().mockResolvedValue([{ ...match, trainerName: 'Scoped matching label' }])
  const { result, rerender } = renderHook(({ rows }) => useClientMatches(preview, draft, rows, true), { initialProps: { rows: [] } })
  await waitFor(() => expect(result.current.matches[0]?.trainer.name).toBe('Scoped matching label'))
  rerender({ rows: [{ ...trainer, version: 9, name: 'Unrelated old roster label' }] })
  expect(preview).toHaveBeenCalledTimes(1)
  expect(result.current.matches[0].trainer.version).toBe(1)
  expect(result.current.matches[0].trainer.name).toBe('Scoped matching label')
})
