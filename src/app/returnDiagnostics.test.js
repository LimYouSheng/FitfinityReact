import { beforeEach, expect, it, vi } from 'vitest'
import { clearReturnDiagnostics, enableReturnDiagnostics, readReturnDiagnostics, recordReturnEvent, startReturnDiagnostics } from './returnDiagnostics.js'

beforeEach(() => { localStorage.clear(); clearReturnDiagnostics(); vi.useRealTimers() })
it('records nothing until enabled and removes evidence when stopped', async () => {
  const stop = startReturnDiagnostics()
  window.dispatchEvent(new Event('focus'))
  expect(localStorage.length).toBe(0)
  expect(enableReturnDiagnostics()).toBe(true)
  window.dispatchEvent(new Event('focus'))
  expect(readReturnDiagnostics().rows.at(-1).event).toBe('focus')
  const bar = document.createElement('span')
  bar.className = 'resource-loading-bar'
  bar.textContent = 'private value'
  bar.getClientRects = () => [{ width: 50 }]
  document.body.append(bar)
  await Promise.resolve()
  expect(readReturnDiagnostics().rows.at(-1).event).toBe('shimmer-visible')
  bar.append('hidden text')
  await Promise.resolve()
  expect(readReturnDiagnostics().rows.filter(row => row.event === 'shimmer-visible')).toHaveLength(1)
  expect(JSON.stringify(readReturnDiagnostics())).not.toContain('private value')
  bar.remove()
  clearReturnDiagnostics()
  window.dispatchEvent(new Event('focus'))
  expect(localStorage.length).toBe(0)
  const readSpy = vi.spyOn(Storage.prototype, 'getItem')
  recordReturnEvent('portal-read-start')
  expect(readSpy).not.toHaveBeenCalled()
  readSpy.mockRestore()
  stop()
})
it('retains lifecycle evidence across a new document module without recording location or identity', async () => {
  enableReturnDiagnostics()
  expect(readReturnDiagnostics().rows[0].event).toBe('recording-start')
  const oldPage = readReturnDiagnostics().rows[0].page
  vi.resetModules()
  const next = await import('./returnDiagnostics.js')
  const stop = next.startReturnDiagnostics()
  const rows = next.readReturnDiagnostics().rows
  expect(rows[0].page).toBe(oldPage)
  expect(rows[3].page).not.toBe(oldPage)
  expect(Object.keys(rows[0]).sort()).toEqual(['at', 'event', 'hit', 'miss', 'page'])
  stop()
})
it('bounds retained events and expires evidence after 24 hours', () => {
  vi.useFakeTimers()
  enableReturnDiagnostics()
  for (let i = 0; i < 120; i++) recordReturnEvent('portal-read-settled', 12.7)
  expect(readReturnDiagnostics().rows).toHaveLength(100)
  expect(readReturnDiagnostics().rows.at(-1).durationMs).toBe(13)
  vi.advanceTimersByTime(24 * 60 * 60 * 1000)
  expect(readReturnDiagnostics().rows).toEqual([])
  expect(localStorage.length).toBe(0)
})
it('tolerates malformed or unavailable storage without affecting app execution', () => {
  localStorage.setItem('fitfinity.return-diagnostics', 'broken')
  expect(readReturnDiagnostics().rows).toEqual([])
  const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })
  expect(enableReturnDiagnostics()).toBe(false)
  expect(() => recordReturnEvent('focus')).not.toThrow()
  spy.mockRestore()
})
