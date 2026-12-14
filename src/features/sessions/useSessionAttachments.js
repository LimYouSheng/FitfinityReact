import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { MAX_EXERCISE_VIDEO_BYTES } from '../../app/video.js'

const extensions = { 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov' }

function attachment(item, result) {
  const { blob, expiresAt } = result ?? {}
  const expiry = Date.parse(expiresAt)
  if (!Number.isFinite(expiry) || expiry <= Date.now()) throw new Error('The recording has expired or is unavailable.')
  const type = blob?.type.split(';')[0]
  if (!(blob instanceof Blob) || !blob.size || blob.size > MAX_EXERCISE_VIDEO_BYTES || !Object.hasOwn(extensions, type)) {
    throw new Error('The video file is invalid.')
  }
  const name = item.name.replace(/[^a-z0-9]+/gi, '-').slice(0, 72) || 'Exercise'
  return { name: item.name, expiry, file: new File([blob], item.number + '-' + name + '.' + extensions[type], { type }) }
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
    let active = true, timer
    const cache = reads.current
    for (const id of cache.keys()) if (!items.some(item => item.id === id)) cache.delete(id)
    if (!items.length) return
    const files = []
    let next = 0
    async function worker() {
      while (active && next < items.length) {
        const index = next++, item = items[index]
        let pending = cache.get(item.id)
        try {
          if (!pending) {
            pending = Promise.resolve(load(item.id))
            cache.set(item.id, pending)
          }
          files[index] = attachment(item, await pending)
        } catch (error) {
          if (cache.get(item.id) === pending) cache.delete(item.id)
          if (!active) return
          active = false
          setResult({ items, attempt, error: `Could not prepare the video for ${item.name}. ${error.message}` })
        }
      }
    }
    // Limit simultaneous verified downloads on phones. Never share a partial set.
    Promise.resolve().then(async () => {
      await Promise.all([worker(), worker()])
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
