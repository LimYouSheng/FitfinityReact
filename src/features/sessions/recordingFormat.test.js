// @vitest-environment node
import { readFileSync } from 'node:fs'
import { Conversion, InputVideoTrack } from 'mediabunny'
import { afterEach, expect, it, vi } from 'vitest'
import { prepareCapture, shareableRecording } from './recordingFormat.js'

afterEach(() => vi.restoreAllMocks())

function recording(kind) {
  const name = kind + '-one-second.webm'
  const blob = new Blob([readFileSync('tests/fixtures/' + name)], { type: 'video/webm' })
  return { blob, name, processed: true }
}

it.each(['tone', 'silent'])('budgets a full minute of %s WebM before saving and keeps the original if encoding fails', async kind => {
  const capture = recording(kind)
  // Inspect real tracks. Simulate a minute without checking in a large media fixture.
  vi.spyOn(InputVideoTrack.prototype, 'getFirstTimestamp').mockResolvedValue(0)
  vi.spyOn(InputVideoTrack.prototype, 'computeDuration').mockResolvedValue(60)
  const init = vi.spyOn(Conversion, 'init').mockRejectedValue(new Error('No encoder'))
  expect(await prepareCapture(capture)).toBe(capture)
  expect(init).toHaveBeenCalledOnce()
  const [{ video, audio }] = init.mock.calls[0]
  expect(video).toMatchObject({ codec: 'avc', forceTranscode: true })
  expect(video.bitrate).toBeGreaterThanOrEqual(180000)
  expect(video.bitrate).toBeLessThanOrEqual(600000)
  if (kind === 'tone') expect(audio).toMatchObject({ codec: 'aac', bitrate: 64000 })
  else expect(audio.bitrate).toBeUndefined()
  expect((video.bitrate + (audio.bitrate ?? 0)) * 60 / 8).toBeLessThanOrEqual(5 * 1024 * 1024 * 0.85)
})

it('retains the existing conversion quality for legacy WebM exports', async () => {
  const init = vi.spyOn(Conversion, 'init').mockRejectedValue(new Error('No encoder'))
  await expect(shareableRecording(recording('tone').blob)).rejects.toThrow('No encoder')
  expect(init).toHaveBeenCalledWith(expect.objectContaining({
    video: expect.objectContaining({ bitrate: 780000 }),
    audio: expect.objectContaining({ bitrate: 96000 }),
  }))
})

it('reuses a verified saved MP4 after downloading it for another export', async () => {
  const name = 'camera-one-second.mp4'
  const blob = new Blob([readFileSync('tests/fixtures/' + name)], { type: 'video/mp4' })
  const saved = await prepareCapture({ name, blob, processed: true })
  expect(saved.normalized).toBe(true)
  const downloaded = new Blob([await saved.blob.arrayBuffer()], { type: 'video/mp4' })
  const init = vi.spyOn(Conversion, 'init')
  expect(await shareableRecording(downloaded)).toBe(downloaded)
  expect(init).not.toHaveBeenCalled()
})
