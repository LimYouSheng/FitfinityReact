import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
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
  catch { throw new Error('Could not create a compatible MP4. Try another device or deselect this recording.') }
  if (expiry <= Date.now()) throw new Error('The recording has expired.')
  return { mp4, expiry }
}

function attachment(item, { mp4, expiry }) {
  const name = exerciseTitle(item.name).replace(/[^a-z0-9]+/gi, '-').slice(0, 72).replace(/^-+|-+$/g, '') || 'Exercise'
  return { name: item.name, expiry, file: new File([mp4], item.number + '-' + name + '.mp4', { type: 'video/mp4' }) }
}

export function expiredVideo(files) {
  const expired = files.find(item => item.expiry <= Date.now())
  return expired ? `The video for ${expired.name} has expired. Deselect it to continue.` : ''
}

/** Each mounted export owns its media. Reuse only still-selected reads in this session version. */
export default function useSessionAttachments(videos, loadRecording) {
  const key = JSON.stringify(videos.map(({ id, name, number }) => ({ id, name, number })))
  const items = useMemo(() => JSON.parse(key), [key])
  const reads = useRef(new Map())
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
    let next = 0
    async function worker() {
      while (active && next < items.length) {
        const index = next++, item = items[index]
        let pending = cache.get(item.id)
        try {
          if (!pending) {
            const controller = new AbortController()
            pending = { controller, result: Promise.resolve(load(item.id)).then(data => prepareAttachment(data, controller.signal)) }
            cache.set(item.id, pending)
          }
          files[index] = attachment(item, await pending.result)
        } catch (error) {
          if (cache.get(item.id) === pending) cache.delete(item.id)
          if (!active) return
          active = false
          setResult({ items, attempt, error: `Could not prepare the video for ${item.name}. ${error.message}` })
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
