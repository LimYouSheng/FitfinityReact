import { afterEach, expect, it, vi } from 'vitest'
import { associateRecordingFile, recordingAttemptForFile, beginRecordingAttempt, clearRecordingTrace, recordingStep, recordingTraceEnabled, recordingTraceSnapshot, startRecordingTrace, stopRecordingTrace, traceRecording } from './recordingTrace.js'

afterEach(() => { vi.restoreAllMocks(); clearRecordingTrace(); vi.useRealTimers() })

it('does not record or wrap operations until explicitly enabled', () => {
  clearRecordingTrace()
  traceRecording(null, 'ignored')
  expect(beginRecordingAttempt('recorded')).toBeNull()
  expect(recordingTraceSnapshot().events).toEqual([])
  const promise = Promise.resolve('result')
  expect(recordingStep(null, 'ignored', () => promise)).toBe(promise)
})
it('exports only diagnostic scalars and excludes private error text and file fields', () => {
  startRecordingTrace()
  const id = beginRecordingAttempt('recorded')
  traceRecording(id, 'save.failed', { bytes: 123, filename: 'Private client.mp4', token: 'secret-token', caption: 'Private exercise', error: Object.assign(new Error('https://private?token=secret-token'), { code: 'NETWORK_ERROR', status: 503 }), blob: new Blob(['private-bytes']) })
  const value = recordingTraceSnapshot()
  expect(value.events.at(-1)).toMatchObject({ attempt: id, bytes: 123, errorCode: 'NETWORK_ERROR', status: 503 })
  expect(JSON.stringify(value)).not.toMatch(/Private|secret-token|private-bytes|https:/)
})
it('retains the original attempt and events across module reload', async () => {
  startRecordingTrace()
  const id = beginRecordingAttempt('recorded')
  traceRecording(id, 'metadata.started')
  vi.resetModules()
  const restored = await import('./recordingTrace.js')
  expect(restored.recordingTraceEnabled()).toBe(true)
  expect(restored.recordingTraceSnapshot().events.at(-1)).toMatchObject({ attempt: id, event: 'metadata.started' })
})
it('bounds the trace and expires it after twenty-four hours', () => {
  vi.useFakeTimers()
  startRecordingTrace()
  for (let n = 0; n < 450; n++) traceRecording(null, 'sample', { progress: n })
  expect(recordingTraceSnapshot().events).toHaveLength(400)
  vi.advanceTimersByTime(24 * 60 * 60 * 1000)
  expect(recordingTraceEnabled()).toBe(false)
  expect(recordingTraceSnapshot().events).toEqual([])
})
it('continues the original operation when browser storage is unavailable', async () => {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota') })
  startRecordingTrace()
  await expect(recordingStep(null, 'save.upload', () => Promise.resolve('saved'))).resolves.toBe('saved')
  expect(recordingTraceSnapshot().events.at(-1).event).toBe('save.upload.finished')
  expect(recordingTraceSnapshot().storageAvailable).toBe(false)
})
it('records the failed stage without swallowing or replacing the original error', async () => {
  startRecordingTrace()
  const error = Object.assign(new Error('private transport response'), { code: 'NETWORK_ERROR' })
  await expect(recordingStep('attempt', 'save.commit', () => Promise.reject(error))).rejects.toBe(error)
  expect(recordingTraceSnapshot().events.at(-1)).toMatchObject({ event: 'save.commit.failed', errorCode: 'NETWORK_ERROR' })
  expect(JSON.stringify(recordingTraceSnapshot())).not.toContain(error.message)
})
it('keeps late results tied to their attempt and stops without erasing exportable evidence', async () => {
  startRecordingTrace()
  const first = beginRecordingAttempt('recorded')
  const file = new Blob(['not exported'])
  associateRecordingFile(file, first)
  let release
  const pending = recordingStep(first, 'preparation', () => new Promise(resolve => { release = resolve }))
  const second = beginRecordingAttempt('attached')
  release('done'); await pending
  expect(first).not.toBe(second)
  expect(recordingAttemptForFile(file)).toBe(first)
  expect(recordingTraceSnapshot().events.at(-1)).toMatchObject({ attempt: first, event: 'preparation.finished' })
  stopRecordingTrace()
  const count = recordingTraceSnapshot().events.length
  traceRecording(second, 'ignored')
  expect(recordingTraceSnapshot().events).toHaveLength(count)
  clearRecordingTrace()
  expect(recordingTraceSnapshot().events).toEqual([])
})
