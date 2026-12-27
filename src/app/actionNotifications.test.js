import { expect, it } from 'vitest'
import { catalogueNotification, planNotification, scheduleNotification } from './actionNotifications.js'

it('distinguishes submitted requests from immediately applied schedule changes', () => {
  expect(scheduleNotification('Availability', { outcome: 'requested' })).toEqual({ tone: 'info', message: 'Request submitted for approval.' })
  expect(scheduleNotification('Availability', { outcome: 'applied' })).toEqual({ tone: 'success', message: 'Availability saved.' })
})

it.each(['Exercise', 'Package'])('reports the submitted %s action independently of the portal snapshot', label => {
  const active = { id: 'item', draft: { status: 'active' } }
  const inactive = { id: 'item', draft: { status: 'inactive' } }
  expect(catalogueNotification(label, { draft: active.draft })).toBeNull()
  expect(catalogueNotification(label, active)).toEqual({ tone: 'success', message: `${label} saved.` })
  expect(catalogueNotification(label, inactive)).toEqual({ tone: 'success', message: `${label} saved.` })
  expect(catalogueNotification(label, { ...inactive, statusOnly: true })).toEqual({ tone: 'warning', message: `${label} deactivated.` })
  expect(catalogueNotification(label, { ...active, statusOnly: true, retryOnly: true })).toEqual({ tone: 'success', message: `${label} reactivated.` })
})

it('reports a confirmed attachment removal with the exercise save', () => {
  expect(catalogueNotification('Exercise', { id: 'item', removeMedia: true })).toEqual({ tone: 'warning', message: 'Exercise saved and attachment removed.' })
})

it('reports plan video changes without treating an unchanged video copy as a new upload', () => {
  const item = { id: 'e1', videoAttached: true, video: { attachedAt: '2026-09-06T12:00:00Z', size: 42 } }
  expect(planNotification([item], [structuredClone(item)]).message).toBe('Exercise plan saved.')
  expect(planNotification([item], [{ ...item, videoAttached: false, video: null }])).toEqual({
    tone: 'warning', message: 'Exercise plan saved and video removed.',
  })
  expect(planNotification([item], [{ id: item.id }]).message).toBe('Exercise plan saved.')
  expect(planNotification([item], [], { copied: true }).message).toBe('Exercise plan saved and video removed.')
  expect(planNotification([], [item], { copied: true }).message).toBe('Previous exercise plan copied.')
  expect(planNotification([], [item]).message).toBe('Video saved.')
})
