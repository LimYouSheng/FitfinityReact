import { expect, it } from 'vitest'
import { portalContext } from './apiPortalContext.js'
import { directorySnapshot } from './apiDirectory.js'
import { directoryData } from '../test/directory.js'
import { sessionInfo, staff } from '../test/api.js'

function context() {
  const raw = directoryData()
  for (const key of ['clients', 'trainers', 'packages', 'viewerId']) delete raw[key]
  return { ...raw, identity: sessionInfo(), canAddClient: true }
}

it('shares verified policies without requiring or manufacturing entity collections', () => {
  const result = portalContext(context(), staff)
  expect(result.packagePolicy).toEqual(directorySnapshot(directoryData(), staff).packagePolicy)
  expect(result.canAddClient).toBe(true)
  expect(result.businessDate).toBe('2026-09-22')
  expect(result).not.toHaveProperty('data')
})

it.each(['clients', 'trainers', 'packages', 'purchases', 'sessions'])('rejects a bootstrap that silently includes %s', key => {
  expect(() => portalContext({ ...context(), [key]: [] }, staff)).toThrow(expect.objectContaining({ code: 'API_RESPONSE' }))
})

it('rejects foreign identities, malformed clocks and missing grants', () => {
  for (const patch of [{ identity: { user: { ...staff, id: 'foreign' } } }, { businessDate: '2026-02-30' }, { serverAt: 'invalid' }, { canAddClient: undefined }]) {
    expect(() => portalContext({ ...context(), ...patch }, staff)).toThrow(expect.objectContaining({ code: 'API_RESPONSE' }))
  }
})

it('rejects finance authority in Admin bootstrap responses', () => {
  const user = { ...staff, role: 'admin' }
  const raw = { ...context(), identity: { ...sessionInfo(), user }, remunerationWorkflows: false }
  expect(portalContext(raw, user).remunerationWorkflows).toBe(false)
  expect(() => portalContext({ ...raw, remunerationWorkflows: true }, user)).toThrow(expect.objectContaining({ code: 'API_RESPONSE' }))
})
