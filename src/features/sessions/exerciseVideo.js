import { traceRecording } from '../../app/recordingTrace.js'
import { MAX_PREPARED_EXERCISE_VIDEO_BYTES, MAX_EXERCISE_VIDEO_SECONDS } from '../../app/video.js'
export { MAX_EXERCISE_VIDEO_BYTES, MAX_EXERCISE_VIDEO_SECONDS, exerciseVideoFileValidation, exerciseVideoValidation } from '../../app/video.js'

const detailValue = detail => typeof detail === 'string' ? detail : detail?.value

function restCaption(rest) {
  if (!rest) return ''
  const seconds = Number.parseInt(rest, 10)
  if (!Number.isFinite(seconds)) return `${rest} rest interval`
  if (seconds === 60) return '1 minute rest interval'
  if (seconds > 60 && seconds % 60 === 0) return `${seconds / 60} minutes rest interval`
  return `${seconds} seconds rest interval`
}

export function exerciseVideoCaptionLines(exercise) {
  return [
    exercise.name,
    exercise.weight,
    exercise.reps && `${exercise.reps} reps`,
    exercise.rounds && `${exercise.rounds} rounds`,
    restCaption(exercise.rest),
    ...(exercise.customDetails ?? []).map(detailValue),
  ].filter(Boolean)
}

export function exerciseVideoCaption(exercise) {
  const [name, ...details] = exerciseVideoCaptionLines(exercise)
  return `${name}${details.length ? ` — ${details.join(' · ')}` : ''}`
}

export function readVideoDuration(file, { signal } = {}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(new DOMException('Cancelled', 'AbortError')); return }
    const url = URL.createObjectURL(file)
    const video = document.createElement('video')
    let finished = false
    const timer = window.setTimeout(() => finish(new Error('Video details could not be read in time. Use Prepare Video with the retained recording.')), 10_000)
    const finish = value => {
      if (finished) return
      finished = true
      window.clearTimeout(timer)
      signal?.removeEventListener('abort', abort)
      video.onloadedmetadata = null
      video.onerror = null
      video.removeAttribute('src')
      URL.revokeObjectURL(url)
      value instanceof Error ? reject(value) : resolve(value)
    }
    const abort = () => finish(new DOMException('Cancelled', 'AbortError'))
    signal?.addEventListener('abort', abort, { once: true })

    video.preload = 'metadata'
    video.muted = true
    video.playsInline = true
    video.onloadedmetadata = () => finish(video.duration)
    video.onerror = () => finish(new Error('The video could not be read.'))
    video.src = url
  })
}

function recorderMimeType(includeAudio) {
  const choices = [includeAudio ? 'video/webm;codecs=vp8,opus' : 'video/webm;codecs=vp8', 'video/webm', 'video/mp4']
  return choices.find(type => globalThis.MediaRecorder?.isTypeSupported?.(type)) ?? ''
}

function drawCoveredVideo(context, video, x, y, width, height) {
  const sourceRatio = video.videoWidth / video.videoHeight
  const targetRatio = width / height
  let sourceX = 0
  let sourceY = 0
  let sourceWidth = video.videoWidth
  let sourceHeight = video.videoHeight

  if (sourceRatio > targetRatio) {
    sourceWidth = video.videoHeight * targetRatio
    sourceX = (video.videoWidth - sourceWidth) / 2
  } else {
    sourceHeight = video.videoWidth / targetRatio
    sourceY = (video.videoHeight - sourceHeight) / 2
  }

  context.drawImage(video, sourceX, sourceY, sourceWidth, sourceHeight, x, y, width, height)
}

function wrapCaptionLine(context, value, maxWidth) {
  const words = String(value).trim().split(/\s+/)
  const lines = []
  let line = ''
  words.forEach(word => {
    const candidate = line ? `${line} ${word}` : word
    if (line && context.measureText(candidate).width > maxWidth) {
      lines.push(line)
      line = word
    } else {
      line = candidate
    }
  })
  if (line) lines.push(line)
  return lines
}

function drawCaptionPanel(context, captionLines, x, width, height) {
  context.fillStyle = '#ffffff'
  context.fillRect(x, 0, width, height)
  context.fillStyle = '#111111'
  context.textAlign = 'center'
  context.textBaseline = 'middle'

  const renderedLines = []
  captionLines.forEach((line, index) => {
    context.font = `${index === 0 ? 700 : 650} ${index === 0 ? 34 : 28}px Arial, sans-serif`
    wrapCaptionLine(context, line, width - 64).forEach(part => renderedLines.push({ part, heading: index === 0 }))
  })

  const lineHeight = 48
  const totalHeight = renderedLines.length * lineHeight
  let y = (height - totalHeight) / 2 + lineHeight / 2
  renderedLines.forEach(({ part, heading }) => {
    context.font = `${heading ? 700 : 650} ${heading ? 34 : 28}px Arial, sans-serif`
    context.fillText(part, x + width / 2, y)
    y += lineHeight
  })
}

// Mix only this clip's audio into the captioned canvas; never capture a microphone.
export function prepareExerciseVideo(file, captionLines, onProgress = () => {}, { signal, includeAudio = false, traceAttempt = null } = {}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(new DOMException('Cancelled', 'AbortError')); return }
    if (!globalThis.MediaRecorder || !globalThis.HTMLCanvasElement?.prototype.captureStream) {
      reject(new Error('Video preparation is not supported in this browser.'))
      return
    }

    const sourceUrl = URL.createObjectURL(file)
    const video = document.createElement('video')
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d')
    let audioContext
    let audioSource
    let audioDestination
    let recorder
    let stream
    let stallTimer
    let animationFrame = 0
    let settled = false
    const chunks = []

    const cleanUp = () => {
      signal?.removeEventListener('abort', abort)
      window.clearTimeout(stallTimer)
      window.cancelAnimationFrame(animationFrame)
      if (recorder) {
        recorder.ondataavailable = recorder.onerror = recorder.onstop = null
        if (recorder.state !== 'inactive') recorder.stop()
      }
      stream?.getTracks().forEach(track => track.stop())
      video.onloadedmetadata = null
      video.ontimeupdate = null
      video.onended = null
      video.onerror = null
      audioSource?.disconnect()
      audioDestination?.disconnect()
      audioDestination?.stream.getTracks().forEach(track => track.stop())
      if (audioContext && audioContext.state !== 'closed') void audioContext.close().catch(() => {})
      video.pause()
      video.removeAttribute('src')
      URL.revokeObjectURL(sourceUrl)
    }

    const fail = error => {
      traceRecording(traceAttempt, 'encoder.failed', { error })
      if (settled) return
      settled = true
      cleanUp()
      reject(error instanceof Error ? error : new Error('The video could not be prepared.'))
    }
    const abort = () => fail(new DOMException('Cancelled', 'AbortError'))
    signal?.addEventListener('abort', abort, { once: true })

    if (!context) {
      fail(new Error('The video canvas could not be created.'))
      return
    }

    const drawFrame = () => {
      try {
        drawCoveredVideo(context, video, 0, 0, canvas.width / 2, canvas.height)
        drawCaptionPanel(context, captionLines, canvas.width / 2, canvas.width / 2, canvas.height)
        return true
      } catch (error) {
        fail(error)
        return false
      }
    }

    // Native camera return can leave a decoder, audio context or recorder pending
    // without an error event. Only advancing playback renews the stall deadline.
    const awaitProgress = () => {
      window.clearTimeout(stallTimer)
      stallTimer = window.setTimeout(() => { traceRecording(traceAttempt, 'encoder.stalled'); fail(new Error('Video preparation stopped progressing.')) }, 10_000)
    }
    let lastTime = 0
    video.ontimeupdate = () => {
      if (video.currentTime > lastTime) {
        lastTime = video.currentTime
        awaitProgress()
      }
    }
    awaitProgress()
    video.preload = 'auto'
    video.muted = true
    video.playsInline = true
    video.onerror = () => { traceRecording(traceAttempt, 'encoder.decoder-error', { mediaError: video.error?.code }); fail(new Error('The video could not be read.')) }
    video.onloadedmetadata = async () => {
      traceRecording(traceAttempt, 'encoder.metadata', { duration: video.duration, readyState: video.readyState })
      const duration = video.duration
      if (!Number.isFinite(duration) || duration <= 0) {
        fail(new Error('The video duration could not be read.'))
        return
      }
      if (duration > MAX_EXERCISE_VIDEO_SECONDS) {
        fail(new Error('Video must be 1 minute or shorter.'))
        return
      }

      let mimeType
      try {
        canvas.width = 720
        canvas.height = 720
        stream = canvas.captureStream(24)
        mimeType = recorderMimeType(includeAudio)
        const targetBytes = MAX_PREPARED_EXERCISE_VIDEO_BYTES * 0.85
        const videoBitsPerSecond = Math.min(600000, Math.max(180000, Math.floor((targetBytes * 8) / duration) - (includeAudio ? 64000 : 0)))
        if (includeAudio) {
          const AudioContext = globalThis.AudioContext || globalThis.webkitAudioContext
          if (!AudioContext) throw new Error('Audio processing is unavailable.')
          audioContext = new AudioContext()
          audioSource = audioContext.createMediaElementSource(video)
          audioDestination = audioContext.createMediaStreamDestination()
          audioSource.connect(audioDestination)
          // No speaker connection: conversion stays quiet without muting the source.
          video.muted = false
          traceRecording(traceAttempt, 'audio.resume-started')
          await audioContext.resume()
          traceRecording(traceAttempt, 'audio.resumed')
          if (settled) return
          audioDestination.stream.getAudioTracks().forEach(track => stream.addTrack(track))
        }
        recorder = new MediaRecorder(stream, {
          ...(mimeType ? { mimeType } : {}),
          videoBitsPerSecond,
          ...(includeAudio ? { audioBitsPerSecond: 64000 } : {}),
        })
      } catch (error) {
        traceRecording(traceAttempt, 'encoder.start-failed', { error })
        fail(new Error('Video preparation could not start in this browser.'))
        return
      }

      recorder.ondataavailable = event => {
        if (event.data.size) chunks.push(event.data)
      }
      recorder.onerror = () => fail(new Error('The video could not be prepared.'))
      recorder.onstop = () => {
        traceRecording(traceAttempt, 'encoder.stopped')
        if (settled) return
        if (!video.ended) {
          fail(new Error('Recording stopped before the clip finished.'))
          return
        }
        settled = true
        const blob = new Blob(chunks, { type: recorder.mimeType || mimeType || 'video/webm' })
        cleanUp()
        if (blob.size > MAX_PREPARED_EXERCISE_VIDEO_BYTES) {
          reject(new Error('The prepared video is still above 5 MB. Try a lower-resolution clip.'))
          return
        }
        onProgress(100)
        resolve({ blob, duration, audioIncluded: includeAudio })
      }

      const render = () => {
        if (settled || video.ended || video.paused || !drawFrame()) return
        onProgress(Math.min(99, Math.round((video.currentTime / duration) * 100)))
        animationFrame = window.requestAnimationFrame(render)
      }

      video.onended = () => {
        if (drawFrame() && recorder.state === 'recording') recorder.stop()
      }

      try {
        if (!drawFrame()) return
        traceRecording(traceAttempt, 'encoder.starting')
        recorder.start(500)
        traceRecording(traceAttempt, 'encoder.play-requested')
        await video.play()
        traceRecording(traceAttempt, 'encoder.playing')
        if (!settled) render()
      } catch (error) {
        traceRecording(traceAttempt, 'encoder.play-failed', { error })
        fail(new Error('The browser could not play the video for preparation.'))
      }
    }
    video.src = sourceUrl
  })
}
