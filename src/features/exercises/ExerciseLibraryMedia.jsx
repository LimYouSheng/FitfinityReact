import FailureFeedback from '../../components/FailureFeedback.jsx'
import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import { useEffect, useEffectEvent, useState } from 'react'

export default function ExerciseLibraryMedia({ media, file, onLoad }) {
  const [url, setUrl] = useState('')
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const mediaId = media?.id
  const loadMedia = useEffectEvent(id => onLoad(id))
  useEffect(() => {
    let cancelled = false, createdUrl = ''
    setUrl(''); setError('')
    if (!file && !mediaId) return
    const load = async () => {
      try {
        const blob = file || await loadMedia(mediaId)
        if (cancelled) return
        if (!blob) throw new Error('This attachment is not available in this browser.')
        createdUrl = URL.createObjectURL(blob)
        setUrl(createdUrl)
      } catch (failure) { if (!cancelled) setError(failure.message || 'Could not load this attachment.') }
    }
    load()
    return () => { cancelled = true; if (createdUrl) URL.revokeObjectURL(createdUrl) }
  }, [file, mediaId, revision])
  if (!media && !file) return null
  if (error) return <FailureFeedback error={error} reading={!file} onRecover={() => setRevision(value => value + 1)} />
  if (!url) return <LoadingIndicator variant="spinner" label="Loading attachment…" />
  const type = file?.type || media.type
  const unavailable = () => setError('This browser cannot preview this video format.')
  const checkVideoMetadata = event => {
    const video = event.currentTarget
    // SVG may decode as a zero-duration track; valid WebM may initially report Infinity.
    if (!(video.duration > 0) || video.videoWidth <= 0 || video.videoHeight <= 0) unavailable()
  }
  return <div className="library-media-preview">
    {type.startsWith('image/') ? <img src={url} alt="Exercise reference" /> : <video src={url} controls playsInline preload="none" onLoadedMetadata={checkVideoMetadata} onError={unavailable} />}
  </div>
}
