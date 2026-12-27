import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { recordReturnEvent } from '../../app/returnDiagnostics.js'
import { MAX_EXERCISE_VIDEO_BYTES } from '../../app/video.js'

import { exerciseTitle, shareableRecording } from './recordingFormat.js'

const videoTypes = ['video/mp4', 'video/webm', 'video/quicktime']

async function prepareAttachment(result, signal) {
  const { blob, expiresAt } = result ?? {}
  const expiry = Date.parse(expiresAt)
  if (!Number.isFinite(expiry) || expiry <= Date.now()) throw new Error('The recording has expired or is unavailable.')
  const type = blob?.type.split(';')[0]
  if (!(blob instanceof Blob) || !blob.size || blob.size > MAX_EXERCISE_VIDEO_BYTES || !videoTypes.includes(type)) {
    throw new Error('The video file is invalid.')
  }
  let mp4
  try { mp4 = await shareableRecording(blob, signal) }
  catch { throw new Error('Could not create a compatible MP4 — try another device or deselect this recording.') }
  if (expiry <= Date.now()) throw new Error('The recording has expired.')
  return { mp4, expiry }
}

function attachment(item, { mp4, expiry }) {
  const name = exerciseTitle(item.name).replace(/[^a-z0-9]+/gi, '-').slice(0, 72).replace(/^-+|-+$/g, '') || 'Exercise'
  return { name: item.name, expiry, file: new File([mp4], item.number + '-' + name + '.mp4', { type: 'video/mp4' }) }
}

export function expiredVideoMessage(video) {
  return `Deselect the expired video for ${video.name} to continue.`
}

export function expiredVideo(files) {
  const expired = files.find(item => item.expiry <= Date.now())
  return expired ? expiredVideoMessage(expired) : ''
}

/** Each mounted export owns its media. Reuse only still-selected reads in this session version. */
export default function useSessionAttachments(videos, loadRecording) {
  const key = JSON.stringify(videos.map(({ id, name, number }) => ({ id, name, number })))
  const items = useMemo(() => JSON.parse(key), [key])
  const reads = useRef(new Map())
  const encoder = useRef(Promise.resolve())
  const load = useEffectEvent(id => loadRecording(id, true))
  const [result, setResult] = useState(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const cache = reads.current
    return () => {
      for (const entry of cache.values()) entry.controller.abort()
      cache.clear()
    }
  }, [])

  useEffect(() => {
    let active = true, timer
    const cache = reads.current
    for (const [id, entry] of cache) if (!items.some(item => item.id === id)) {
      entry.controller.abort()
      cache.delete(id)
    }
    if (!items.length) return
    const files = []
    // Start at most one extra read. Observe rejection immediately even if a
    // selection change drops that clip before the encoder reaches it.
    function read(id) {
      if (!cache.has(id)) {
        const controller = new AbortController()
        const started = performance.now()
        const source = Promise.resolve().then(() => {
          controller.signal.throwIfAborted()
          return load(id)
        }).then(data => {
          recordReturnEvent('export-video-read', performance.now() - started)
          return { data }
        }, error => ({ error }))
        cache.set(id, { controller, source })
      }
      return cache.get(id)
    }
    async function worker() {
      for (const [index, item] of items.entries()) {
        if (!active) return
        const pending = read(item.id)
        if (items[index + 1]) read(items[index + 1].id)
        try {
          if (!pending.result) {
            const source = await pending.source
            if (!active) return
            if ('error' in source) throw source.error
            // A reselected earlier clip must not start a second encoder while
            // the still-selected clip from the previous render is processing.
            pending.result = encoder.current.then(async () => {
              pending.controller.signal.throwIfAborted()
              const started = performance.now()
              const result = await prepareAttachment(source.data, pending.controller.signal)
              recordReturnEvent('export-video-prepare', performance.now() - started)
              return result
            })
            encoder.current = pending.result.then(() => {}, () => {})
            delete pending.source
          }
          files[index] = attachment(item, await pending.result)
        } catch (error) {
          if (cache.get(item.id) === pending) cache.delete(item.id)
          if (!active) return
          active = false
          setResult({ items, attempt, error: `Could not prepare the video for ${item.name} — ${error.message}` })
        }
      }
    }
    // Use one encoder at a time on phones. Never share a partial set.
    Promise.resolve().then(async () => {
      await worker()
      if (!active) return
      function checkExpiry() {
        const error = expiredVideo(files)
        if (error) {
          cache.clear()
          setResult({ items, attempt, error })
          return
        }
        timer = setTimeout(checkExpiry, Math.min(...files.map(item => item.expiry)) - Date.now() + 1)
      }
      setResult({ items, attempt, files })
      checkExpiry()
    })
    return () => { active = false; clearTimeout(timer) }
  }, [items, attempt])
  const current = items.length && result?.items === items && result.attempt === attempt ? result : null
  return { files: current?.files ?? [], error: current?.error, preparing: items.length > 0 && !current,
    retry: () => setAttempt(value => value + 1) }
}
