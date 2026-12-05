import { expect, it } from 'vitest'
import { createPortalReadScheduler } from './portalReadScheduler.js'

it('reserves foreground capacity while two speculative reads are held', async () => {
  const scheduler = createPortalReadScheduler()
  const started = [], releases = []
  const held = name => () => new Promise(resolve => { started.push(name); releases.push(resolve) })
  const first = scheduler.run(held('one'), { speculative: true })
  const second = scheduler.run(held('two'), { speculative: true })
  const third = scheduler.run(held('three'), { speculative: true })
  await Promise.resolve()
  expect(started).toEqual(['one', 'two'])
  const foreground = scheduler.run(async () => { started.push('visible'); return 'ready' })
  expect(await foreground).toBe('ready')
  expect(started).toEqual(['one', 'two', 'visible'])
  releases[0]()
  await first
  await Promise.resolve(); await Promise.resolve()
  expect(started).toEqual(['one', 'two', 'visible', 'three'])
  releases[1](); releases[2]()
  await Promise.all([second, third])
})

it('pauses queued warming while hidden without blocking an explicit foreground read', async () => {
  const scheduler = createPortalReadScheduler()
  scheduler.pause()
  let warmed = false
  const pending = scheduler.run(async () => { warmed = true }, { speculative: true })
  expect(await scheduler.run(async () => 'user')).toBe('user')
  expect(warmed).toBe(false)
  scheduler.pause(false)
  await pending
  expect(warmed).toBe(true)
})

it('rejects queued old-login work and continues after an independent failure', async () => {
  const scheduler = createPortalReadScheduler()
  scheduler.pause()
  let dispatched = false
  const pending = scheduler.run(async () => { dispatched = true }, { speculative: true })
  const rejected = expect(pending).rejects.toMatchObject({ code: 'SESSION_CHANGED' })
  scheduler.clear()
  await rejected
  scheduler.pause(false)
  await expect(scheduler.run(async () => { throw new Error('failure') })).rejects.toThrow('failure')
  expect(await scheduler.run(async () => 'next')).toBe('next')
  expect(dispatched).toBe(false)
})

it('promotes a queued exact resource when a user opens it', async () => {
  const scheduler = createPortalReadScheduler()
  scheduler.pause()
  let started = false
  const pending = scheduler.run(async () => { started = true; return 'selected' }, { speculative: true, key: '0/calendar' })
  scheduler.promote('0/calendar')
  expect(await pending).toBe('selected')
  expect(started).toBe(true)
})
