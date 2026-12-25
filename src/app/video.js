import { validText } from '../utils/validation.js'

// Source files are decoded locally; this does not expand the server upload limit.
export const MAX_SOURCE_EXERCISE_VIDEO_BYTES = 256 * 1024 * 1024
export const MAX_EXERCISE_VIDEO_BYTES = 10 * 1024 * 1024
export const MAX_PREPARED_EXERCISE_VIDEO_BYTES = 5 * 1024 * 1024
export const MAX_EXERCISE_VIDEO_SECONDS = 60

/** Leave room for container overhead and encoder overshoot within the prepared file limit. */
export function preparedVideoRates(duration, includeAudio) {
  const total = Math.floor(MAX_PREPARED_EXERCISE_VIDEO_BYTES * 8 * 0.85 / duration)
  const audioBitsPerSecond = includeAudio ? 64000 : 0
  const videoBitsPerSecond = Math.min(600000, Math.max(180000, total - audioBitsPerSecond))
  return includeAudio ? { videoBitsPerSecond, audioBitsPerSecond } : { videoBitsPerSecond }
}

export function exerciseVideoExpiresAt(video, retentionDays) {
  const recordedExpiry = Date.parse(video?.expiresAt)
  if (Number.isFinite(recordedExpiry)) return new Date(recordedExpiry).toISOString()
  const attachedAt = Date.parse(video?.attachedAt)
  if (!Number.isFinite(attachedAt) || !Number.isInteger(retentionDays) || retentionDays <= 0) return null
  return new Date(attachedAt + retentionDays * 24 * 60 * 60 * 1000).toISOString()
}

export function exerciseVideoExpired(video, now, retentionDays) {
  const expiresAt = exerciseVideoExpiresAt(video, retentionDays)
  return !expiresAt || Date.parse(expiresAt) <= new Date(now).getTime()
}

export function exerciseVideoSourceValidation(file) {
  if (!file || !file.type?.startsWith('video/')) return 'Choose a video file.'
  if (!Number.isSafeInteger(file.size) || file.size <= 0) return 'Choose a non-empty video file.'
  if (file.name && !validText(file.name, 255, { required: true })) return 'Choose a video with a file name of up to 255 characters.'
  if (file.size > MAX_SOURCE_EXERCISE_VIDEO_BYTES) return 'The original video exceeds 256 MB. Record at a lower resolution.'
  return null
}

export function exerciseVideoFileValidation(file) {
  if (!file || !file.type?.startsWith('video/')) return 'Choose a video file.'
  if (!Number.isSafeInteger(file.size) || file.size <= 0) return 'Choose a non-empty video file.'
  if (file.size > MAX_EXERCISE_VIDEO_BYTES) return 'Video must be 10 MB or smaller.'
  if (!['video/mp4', 'video/webm', 'video/quicktime'].includes(file.type.split(';', 1)[0].trim())) return 'Choose an MP4, WebM or MOV recording.'
  return null
}

export function recordingCaptionError(caption) {
  return validText(caption, 10000, { multiline: true }) ? null : 'Shorten the exercise details to fit a caption of up to 10,000 characters.'
}

export function recordingMetadataError({ name, duration, caption = '' }) {
  if (!validText(name, 255, { required: true })) return 'Choose a video with a file name of up to 255 characters.'
  if (duration != null && (!Number.isInteger(duration) || duration < 1 || duration > MAX_EXERCISE_VIDEO_SECONDS)) return 'Choose a recording of up to one minute.'
  return recordingCaptionError(caption)
}

export function exerciseVideoValidation(file, durationSeconds) {
  const fileError = exerciseVideoFileValidation(file)
  if (fileError) return fileError
  return exerciseVideoDurationValidation(durationSeconds)
}

export function exerciseVideoDurationValidation(durationSeconds) {
  if (!Number.isFinite(durationSeconds)) return 'The video duration could not be read.'
  if (durationSeconds <= 0) return 'Choose a video with a positive duration.'
  if (durationSeconds > MAX_EXERCISE_VIDEO_SECONDS) return 'Video must be 1 minute or shorter.'
  return null
}
