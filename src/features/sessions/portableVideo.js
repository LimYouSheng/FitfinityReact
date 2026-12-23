import { BlobSource, BufferTarget, Conversion, Input, MP4, Mp4OutputFormat, Output, QTFF, WEBM, canEncodeAudio } from 'mediabunny'
import { MAX_EXERCISE_VIDEO_BYTES, MAX_EXERCISE_VIDEO_SECONDS, preparedVideoRates } from '../../app/video.js'

const formatTag = 'OneFitfinity MP4 v1'
let audioEncoder

async function ensureAac() {
  if (!await canEncodeAudio('aac')) {
    audioEncoder ??= import('@mediabunny/aac-encoder').then(module => module.registerAacEncoder())
      .catch(error => { audioEncoder = undefined; throw error })
    await audioEncoder
  }
}

const inputFor = blob => new Input({ formats: [MP4, WEBM, QTFF], source: new BlobSource(blob) })

async function inspect(input) {
  const video = await input.getPrimaryVideoTrack()
  if (!video) throw new Error('Missing video track.')
  const audio = await input.getPrimaryAudioTrack()
  const width = await video.getDisplayWidth(), height = await video.getDisplayHeight()
  const duration = await video.computeDuration() - await video.getFirstTimestamp()
  // A final encoded frame can extend just past the recorder's one-minute stop.
  if (!(duration > 0 && duration <= MAX_EXERCISE_VIDEO_SECONDS + 1 && width > 0 && height > 0 && width * height <= 4096 * 2160)) {
    throw new Error('Invalid recording dimensions or timeline.')
  }
  const codec = await video.getCodecParameterString()
  const avc = /^avc1\.(42|4d|64)[0-9a-f]{2}(0[a-d]|1[0-9a-f]|2[0-9])$/i.test(codec)
  const aac = !audio || (await audio.getCodecParameterString() === 'mp4a.40.2' && await audio.getNumberOfChannels() <= 2)
  return { video, audio, width, height, duration, avc, aac }
}

/** Remux compatible tracks, rebuilding the timeline from packets rather than trusting recorder headers. */
export async function portableVideo(blob, signal, { forSave = false } = {}) {
  signal?.throwIfAborted()
  if (!blob.size || blob.size > MAX_EXERCISE_VIDEO_BYTES) throw new Error('Invalid recording size.')
  const input = inputFor(blob)
  let job
  const cancel = () => { if (job?.state === 'executing') void job.cancel() }
  try {
    const { video, audio, width, height, duration, avc, aac } = await inspect(input)
    // Reuse verified output on playback and re-export. Repeated remuxes round timestamps.
    if (avc && aac && blob.type === 'video/mp4' && await input.getFormat() === MP4
      && (await input.getMetadataTags()).comment === formatTag
      && Math.abs(await input.getDurationFromMetadata() - duration) < 0.25) return blob
    if (!aac) await ensureAac()
    const target = new BufferTarget()
    const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target })
    const copyVideo = avc && Math.max(width, height) <= 1920 && Math.min(width, height) <= 1080
    const scale = Math.min(1, 1280 / Math.max(width, height), 720 / Math.min(width, height))
    // A converted capture over 5 MiB would fall back to WebM and need conversion on every export.
    const rates = forSave ? preparedVideoRates(duration, Boolean(audio)) : null
    const videoOptions = copyVideo ? { codec: 'avc' } : {
      codec: 'avc', bitrate: rates?.videoBitsPerSecond ?? 780000, keyFrameInterval: 2, forceTranscode: true,
      width: Math.ceil(width * scale / 2) * 2, height: Math.ceil(height * scale / 2) * 2, fit: 'contain',
    }
    job = await Conversion.init({
      input, output, tracks: 'primary', video: videoOptions, showWarnings: false,
      audio: aac ? { codec: 'aac' } : { codec: 'aac', bitrate: rates?.audioBitsPerSecond ?? 96000, numberOfChannels: Math.min(2, await audio.getNumberOfChannels()), sampleRate: 48000 },
      tags: { creationTime: null, comment: formatTag },
    })
    if (!job.isValid || !job.utilizedTracks.includes(video) || (audio && !job.utilizedTracks.includes(audio))) {
      throw new Error('The browser cannot encode all tracks.')
    }
    signal?.throwIfAborted()
    signal?.addEventListener('abort', cancel, { once: true })
    await job.execute()
    signal?.throwIfAborted()
    if (!target.buffer?.byteLength || target.buffer.byteLength > MAX_EXERCISE_VIDEO_BYTES) throw new Error('Invalid output size.')
    const result = new Blob([target.buffer], { type: 'video/mp4' })
    const check = inputFor(result)
    try {
      const verified = await inspect(check)
      if (!verified.avc || !verified.aac || Boolean(verified.audio) !== Boolean(audio)
        || Math.abs(verified.duration - duration) > 0.25) throw new Error('Incomplete conversion.')
    } finally { check.dispose() }
    return result
  } finally {
    signal?.removeEventListener('abort', cancel)
    input.dispose()
  }
}
