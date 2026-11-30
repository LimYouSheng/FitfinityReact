import { expect, it } from 'vitest'
import { createPortalReadState } from './portalReadState.js'

it('keeps the newer read when an older response arrives after a write', async () => {
  const reads = createPortalReadState(() => 0)
  let release
  const old = reads.read('inbox', 0, 0, () => new Promise(resolve => { release = resolve }), () => {})
  await Promise.resolve()
  await reads.read('inbox', 0, 1, async () => ['new'], () => {})
  release(['old'])
  await old
  expect(reads.value('inbox', 0)).toEqual(['new'])
})

it('rejects old-login replies and clears cached private data on the next identity', async () => {
  let generation = 0, release
  const reads = createPortalReadState(() => generation)
  await reads.read('calendar', 0, 0, async () => ['private'], () => {})
  const pending = reads.read('inbox', 0, 0, () => new Promise(resolve => { release = resolve }), () => {})
  const rejected = expect(pending).rejects.toMatchObject({ code: 'SESSION_CHANGED' })
  await Promise.resolve()
  generation = 1
  expect(reads.value('calendar', 1)).toBeUndefined()
  release(['old account'])
  await rejected
  expect(reads.value('inbox', 1)).toBeUndefined()
})
