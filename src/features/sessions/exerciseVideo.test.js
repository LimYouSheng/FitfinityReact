import { openCamera } from './liveRecording.js'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  MAX_EXERCISE_VIDEO_BYTES,
  readVideoDuration, recorderMimeType,
  prepareExerciseVideo,
  exerciseVideoCaption,
  exerciseVideoCaptionLines,
  exerciseVideoFileValidation,
  exerciseVideoValidation,
} from './exerciseVideo.js'
import { exerciseVideoExpired, exerciseVideoExpiresAt } from '../../app/video.js'
import { normalizeExercisePlan } from '../../app/sessionRules.js'

describe('exercise video rules', () => {
  it('uses the recorded expiry, derives legacy expiry from policy, and expires exactly at the deadline', () => {
    const video = { attachedAt: '2026-09-09T10:15:00Z', expiresAt: '2026-09-16T10:15:00Z' }
    expect(exerciseVideoExpiresAt(video, 30)).toBe('2026-09-16T10:15:00.000Z')
    expect(exerciseVideoExpiresAt({ attachedAt: video.attachedAt }, 7)).toBe('2026-09-16T10:15:00.000Z')
    expect(exerciseVideoExpired(video, new Date('2026-09-16T10:14:59.999Z'), 7)).toBe(false)
    expect(exerciseVideoExpired(video, new Date('2026-09-16T10:15:00Z'), 7)).toBe(true)
    expect(exerciseVideoExpired({}, new Date('2026-09-09T10:15:00Z'), 7)).toBe(true)
    expect(exerciseVideoExpiresAt({ attachedAt: 'invalid' }, 7)).toBeNull()
    expect(exerciseVideoExpiresAt({ attachedAt: video.attachedAt }, 0)).toBeNull()
    const [normalized] = normalizeExercisePlan([{ name: 'Row', videoAttached: true, video: {
      ...video, duration: null, audioIncluded: null, processingStatus: 'deferred',
    } }])
    expect(normalized.video).toMatchObject({ ...video, duration: null, audioIncluded: null, processingStatus: 'deferred' })
  })
  it.each([
    ['1', '1 second'], ['60 sec', '1 minute'], ['120s', '2 minutes'], ['45 seconds', '45 seconds'],
    ['2 min', '2 min'], ['1 minute', '1 minute'], ['30–45 sec', '30–45 sec'], ['1.5 minutes', '1.5 minutes'],
  ])('keeps the prescribed rest interval in recording captions for %s', (rest, caption) => {
    expect(exerciseVideoCaption({ name: 'Squat', reps: '1', rounds: '1', rest }))
      .toBe(`Squat — 1 rep · 1 round · ${caption} rest interval`)
  })
  it('uses planned details as the caption and enforces the upload limits', () => {
    expect(exerciseVideoCaption({
      name: 'Romanian Deadlift',
      weight: '40 kg',
      reps: '8',
      rounds: '2',
      rest: '60 sec',
      customDetails: [{ value: 'Controlled tempo' }],
    })).toBe('Romanian Deadlift — 40 kg · 8 reps · 2 rounds · 1 minute rest interval · Controlled tempo')

    expect(exerciseVideoCaptionLines({
      name: 'Romanian Deadlift',
      weight: '40 kg',
      reps: '8',
      rounds: '2',
      rest: '60 sec',
    })).toEqual(['Romanian Deadlift', '40 kg', '8 reps', '2 rounds', '1 minute rest interval'])

    expect(exerciseVideoFileValidation({ type: 'video/mp4', size: MAX_EXERCISE_VIDEO_BYTES })).toBeNull()
    expect(exerciseVideoFileValidation({ type: 'video/mp4', size: MAX_EXERCISE_VIDEO_BYTES + 1 })).toBe('Video must be 10 MB or smaller.')
    expect(exerciseVideoValidation({ type: 'video/mp4', size: MAX_EXERCISE_VIDEO_BYTES }, 60)).toBeNull()
    expect(exerciseVideoValidation({ type: 'video/mp4', size: MAX_EXERCISE_VIDEO_BYTES + 1 }, 60)).toBe('Video must be 10 MB or smaller.')
    expect(exerciseVideoValidation({ type: 'video/mp4', size: 10 }, 60.01)).toBe('Video must be 1 minute or shorter.')
    expect(exerciseVideoValidation({ type: 'image/png', size: 10 }, 1)).toBe('Choose a video file.')
  })
})


// Exercise the real duration/conversion functions, not mocked exports.
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals() })
function mediaHarness(duration = 1) {
  const create = document.createElement.bind(document)
  const video = create('video'), canvas = create('canvas')
  const context = { fillRect: vi.fn(), drawImage: vi.fn(), fillText: vi.fn(), measureText: () => ({ width: 1 }) }
  vi.spyOn(document, 'createElement').mockImplementation(tag => tag === 'video' ? video : tag === 'canvas' ? canvas : create(tag))
  const createObjectURL = vi.fn(() => 'blob:http://localhost/synthetic-media')
  const revokeObjectURL = vi.fn()
  vi.stubGlobal('URL', class extends URL { static createObjectURL = createObjectURL; static revokeObjectURL = revokeObjectURL })
  vi.spyOn(video, 'pause').mockImplementation(() => {})
  vi.spyOn(video, 'play').mockResolvedValue()
  vi.spyOn(canvas, 'getContext').mockReturnValue(context)
  Object.defineProperties(video, { duration: { value: duration }, videoWidth: { value: 100 }, videoHeight: { value: 100 } })
  return { video, canvas, context, createObjectURL, revokeObjectURL }
}
const markup = '<svg onload="globalThis.mediaProbeExecuted=true"></svg>'

it('duration reader uses the exact File object as blob bytes and never its active contents or name as a URL', async () => {
  const { video, createObjectURL, revokeObjectURL } = mediaHarness()
  const file = new File([markup], 'javascript:globalThis.mediaProbeExecuted=true', { type: 'video/webm' })
  const result = readVideoDuration(file)
  expect(createObjectURL).toHaveBeenCalledExactlyOnceWith(file)
  expect(video.getAttribute('src')).toBe('blob:http://localhost/synthetic-media')
  video.onloadedmetadata()
  await expect(result).resolves.toBe(1)
  expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:http://localhost/synthetic-media')
  expect(video.hasAttribute('src')).toBe(false)
  expect(document.querySelector('[onload]')).toBeNull()
})

it('caption conversion uses a blob video source and canvas text for active captions, with abort cleanup', async () => {
  const { video, canvas, context, createObjectURL, revokeObjectURL } = mediaHarness()
  const stop = vi.fn()
  canvas.captureStream = vi.fn(() => ({ getTracks: () => [{ stop }] }))
  vi.stubGlobal('HTMLCanvasElement', { prototype: { captureStream: vi.fn() } })
  vi.stubGlobal('MediaRecorder', class { state = 'inactive'; start() { this.state = 'recording' } stop() { this.state = 'inactive' } })
  const file = new File([markup], 'javascript:globalThis.mediaProbeExecuted=true', { type: 'video/webm' })
  const controller = new AbortController()
  const result = prepareExerciseVideo(file, [markup], undefined, { signal: controller.signal })
  const rejection = expect(result).rejects.toThrow('The video could not be prepared.')
  expect(createObjectURL).toHaveBeenCalledExactlyOnceWith(file)
  expect(video.getAttribute('src')).toBe('blob:http://localhost/synthetic-media')
  await video.onloadedmetadata()
  expect(context.drawImage).toHaveBeenCalled()
  expect(context.fillText).toHaveBeenCalledWith(markup, expect.any(Number), expect.any(Number))
  expect(document.querySelector('[onload]')).toBeNull()
  controller.abort()
  await rejection
  expect(stop).toHaveBeenCalledOnce()
  expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:http://localhost/synthetic-media')
  expect(video.hasAttribute('src')).toBe(false)
})

it('rejects a camera conversion when the available canvas capture implementation throws', async () => {
  const { video, canvas, revokeObjectURL } = mediaHarness()
  canvas.captureStream = vi.fn(() => { throw new Error('Device encoder unavailable') })
  vi.stubGlobal('HTMLCanvasElement', { prototype: { captureStream: canvas.captureStream } })
  vi.stubGlobal('MediaRecorder', class {})
  const result = prepareExerciseVideo(new File(['clip'], 'camera.mp4', { type: 'video/mp4' }), ['Squat'])
  const rejected = expect(result).rejects.toThrow()
  await video.onloadedmetadata()
  await rejected
  expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:http://localhost/synthetic-media')
})

it('releases stalled playback and ignores its late start so the camera original can be reviewed', async () => {
  const { video, canvas, context, revokeObjectURL } = mediaHarness()
  const stopTrack = vi.fn()
  canvas.captureStream = vi.fn(() => ({ getTracks: () => [{ stop: stopTrack }] }))
  vi.stubGlobal('HTMLCanvasElement', { prototype: { captureStream: canvas.captureStream } })
  const stopRecorder = vi.fn()
  vi.stubGlobal('MediaRecorder', class {
    state = 'inactive'
    start() { this.state = 'recording' }
    stop() { this.state = 'inactive'; stopRecorder() }
  })
  let startPlayback
  video.play.mockImplementation(() => new Promise(resolve => { startPlayback = resolve }))
  Object.defineProperty(video, 'paused', { value: false })
  vi.useFakeTimers()
  try {
    const result = prepareExerciseVideo(new File(['clip'], 'camera.mp4', { type: 'video/mp4' }), ['Squat'])
    const preparing = video.onloadedmetadata()
    expect(video.play).toHaveBeenCalledOnce()
    vi.runOnlyPendingTimers()
    expect(stopRecorder).toHaveBeenCalledOnce()
    expect(stopTrack).toHaveBeenCalledOnce()
    await expect(result).rejects.toThrow()
    expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:http://localhost/synthetic-media')
    startPlayback()
    await preparing
    expect(context.drawImage).toHaveBeenCalledOnce()
  } finally { vi.useRealTimers() }
})

it('keeps processing a progressing camera clip beyond the stall window and returns its final bytes', async () => {
  const { video, canvas } = mediaHarness(24)
  canvas.captureStream = vi.fn(() => ({ getTracks: () => [] }))
  vi.stubGlobal('HTMLCanvasElement', { prototype: { captureStream: canvas.captureStream } })
  const encoded = new Blob(['encoded recording'], { type: 'video/webm' })
  vi.stubGlobal('MediaRecorder', class {
    state = 'inactive'
    start() { this.state = 'recording' }
    stop() {
      this.state = 'inactive'
      this.ondataavailable({ data: encoded })
      this.onstop()
    }
  })
  vi.useFakeTimers()
  try {
    const result = prepareExerciseVideo(new File(['source'], 'camera.mp4', { type: 'video/mp4' }), ['Squat'])
    await video.onloadedmetadata()
    for (const elapsed of [8, 16, 24]) {
      vi.advanceTimersByTime(8000)
      video.currentTime = elapsed
      video.dispatchEvent(new Event('timeupdate'))
    }
    Object.defineProperty(video, 'ended', { value: true })
    video.dispatchEvent(new Event('ended'))
    const prepared = await result
    expect(prepared).toMatchObject({ duration: 24, audioIncluded: false })
    expect(await prepared.blob.text()).toBe('encoded recording')
    expect(vi.getTimerCount()).toBe(0)
  } finally { vi.useRealTimers() }
})

it('rejects an asynchronous frame drawing failure instead of finishing with a frozen frame', async () => {
  const { video, canvas, context, revokeObjectURL } = mediaHarness()
  const stop = vi.fn()
  canvas.captureStream = vi.fn(() => ({ getTracks: () => [{ stop }] }))
  vi.stubGlobal('HTMLCanvasElement', { prototype: { captureStream: canvas.captureStream } })
  vi.stubGlobal('MediaRecorder', class {
    state = 'inactive'
    start() { this.state = 'recording' }
    stop() { this.state = 'inactive' }
  })
  Object.defineProperty(video, 'paused', { value: false })
  let nextFrame
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation(callback => { nextFrame = callback; return 1 })
  const result = prepareExerciseVideo(new File(['clip'], 'camera.mp4', { type: 'video/mp4' }), ['Squat'])
  await video.onloadedmetadata()
  context.drawImage.mockImplementationOnce(() => { throw new Error('Video frame unavailable') })
  nextFrame()
  await expect(result).rejects.toThrow()
  expect(stop).toHaveBeenCalledOnce()
  expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:http://localhost/synthetic-media')
  expect(video.onended).toBeNull()
})


it('metadata timeout releases the video source and late events cannot settle it again', async () => {
  vi.useFakeTimers()
  const { video, revokeObjectURL } = mediaHarness()
  const controller = new AbortController()
  const result = readVideoDuration(new File(['clip'], 'clip.mp4', { type: 'video/mp4' }), { signal: controller.signal })
  const lateMetadata = video.onloadedmetadata
  const rejected = expect(result).rejects.toThrow('Video details could not be read in time.')
  await vi.advanceTimersByTimeAsync(10_000)
  await rejected
  lateMetadata()
  controller.abort()
  expect(revokeObjectURL).toHaveBeenCalledTimes(1)
  expect(video.hasAttribute('src')).toBe(false)
  expect(video.onloadedmetadata).toBeNull()
})

it('uses only the saved name for an exercise without targets and includes only supplied details', () => {
  const [walk, squat] = normalizeExercisePlan([
    { name: 'Monster Walk', customDetails: [{ value: '  ' }] },
    { name: 'Sumo Squat', weight: '8 kg' },
  ])
  expect(walk).toMatchObject({ weight: '', reps: '', rounds: '', rest: '', customDetails: [] })
  expect(exerciseVideoCaptionLines(walk)).toEqual(['Monster Walk'])
  expect(exerciseVideoCaption(walk)).toBe('Monster Walk')
  expect(exerciseVideoCaption(squat)).toBe('Sumo Squat — 8 kg')
})

function captureHarness({ audio = false, delayed = false } = {}) {
  vi.useFakeTimers()
  const { video, canvas } = mediaHarness()
  Object.defineProperty(video, 'readyState', { value: 4 })
  const track = () => Object.assign(new EventTarget(), { stop: vi.fn() })
  const camera = track(), microphone = track(), output = track()
  const stream = { getTracks: () => audio ? [camera, microphone] : [camera],
    getVideoTracks: () => [camera], getAudioTracks: () => audio ? [microphone] : [] }
  const addTrack = vi.fn()
  canvas.captureStream = () => ({ addTrack, getTracks: () => [output] })
  let resolve
  const getUserMedia = vi.fn(() => delayed ? new Promise(accept => { resolve = accept }) : Promise.resolve(stream))
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } })
  vi.stubGlobal('requestAnimationFrame', vi.fn())
  vi.stubGlobal('cancelAnimationFrame', vi.fn())
  let encoder
  vi.stubGlobal('MediaRecorder', class {
    constructor() { encoder = this }
    mimeType = 'video/mp4;codecs=avc1'
    start() { this.state = 'recording' }
    stop() {
      this.state = 'inactive'
      this.ondataavailable?.({ data: new Blob(['encoded']) })
      this.onstop?.()
    }
  })
  const complete = vi.fn(), failed = vi.fn(), status = vi.fn()
  const action = openCamera({ video, canvas, includeAudio: audio, captionLines: ['Walk'], status, failed, complete })
  return { ...action, ready: () => resolve(stream), getUserMedia, addTrack, camera, microphone,
    encoder: () => encoder, output, video, status, complete, failed }
}

it('records silently by default, stops at a minute and releases capture before one automatic save', async () => {
  const capture = captureHarness()
  await vi.advanceTimersByTimeAsync(0)
  expect(capture.status).toHaveBeenCalledWith('ready')
  expect(capture.getUserMedia).toHaveBeenCalledWith(expect.objectContaining({ audio: false,
    video: expect.objectContaining({ facingMode: { ideal: 'environment' } }) }))
  capture.start()
  expect(capture.addTrack).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(59999)
  expect(capture.complete).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1)
  capture.finish()
  expect(capture.complete).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    duration: 60, audioIncluded: false, processed: true, source: 'recorded', blob: expect.objectContaining({ type: 'video/mp4' }),
  }))
  expect(capture.camera.stop.mock.invocationCallOrder[0]).toBeLessThan(capture.complete.mock.invocationCallOrder[0])
  expect(capture.output.stop).toHaveBeenCalledTimes(1)
  expect(capture.video.srcObject).toBeNull()
})

it('includes a microphone only on request and never saves an interrupted recording', async () => {
  const capture = captureHarness({ audio: true })
  await vi.advanceTimersByTimeAsync(0)
  capture.start()
  expect(capture.addTrack).toHaveBeenCalledWith(capture.microphone)
  window.dispatchEvent(new Event('pagehide'))
  await vi.advanceTimersByTimeAsync(60000)
  expect(capture.failed).toHaveBeenCalledExactlyOnceWith('The camera stopped before saving — keep OneFitfinity open and record again.')
  expect(capture.microphone.stop).toHaveBeenCalledTimes(1)
  expect(capture.complete).not.toHaveBeenCalled()
})

it('releases a camera granted after Cancel without starting or saving', async () => {
  const capture = captureHarness({ delayed: true })
  capture.release()
  capture.ready()
  await vi.advanceTimersByTimeAsync(30000)
  expect(capture.camera.stop).toHaveBeenCalledTimes(1)
  expect(capture.status).not.toHaveBeenCalled()
  expect(capture.failed).not.toHaveBeenCalled()
  expect(capture.complete).not.toHaveBeenCalled()
})

it('discards oversized camera chunks before upload and reports the size limit', async () => {
  const capture = captureHarness()
  await vi.advanceTimersByTimeAsync(0)
  capture.start()
  capture.encoder().ondataavailable({ data: { size: 5 * 1024 * 1024 + 1 } })
  expect(capture.failed).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('5 MB'))
  expect(capture.complete).not.toHaveBeenCalled()
  expect(capture.camera.stop).toHaveBeenCalledTimes(1)
})

it.each([false, true])('prefers compatible MP4 before WebM and keeps a fallback (audio=%s)', audio => {
  const mp4 = audio ? 'video/mp4;codecs=avc1.42E01E,mp4a.40.2' : 'video/mp4;codecs=avc1.42E01E'
  const webm = audio ? 'video/webm;codecs=vp8,opus' : 'video/webm;codecs=vp8'
  const supported = new Set([mp4, 'video/mp4', webm, 'video/webm'])
  vi.stubGlobal('MediaRecorder', { isTypeSupported: type => supported.has(type) })
  try {
    for (const type of [...supported]) {
      expect(recorderMimeType(audio)).toBe(type)
      supported.delete(type)
    }
    expect(recorderMimeType(audio)).toBe('')
  } finally { vi.unstubAllGlobals() }
})
