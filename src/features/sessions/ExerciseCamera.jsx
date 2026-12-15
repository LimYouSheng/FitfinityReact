import { useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import BusyLabel from '../../components/BusyLabel.jsx'
import { openCamera } from './liveRecording.js'

export default function ExerciseCamera({ includeAudio, captionLines, onComplete, onCancel }) {
  const video = useRef(null), canvas = useRef(null), camera = useRef(null)
  const [stage, setStage] = useState({ phase: 'opening' })
  const complete = useEffectEvent(onComplete)
  const failed = useEffectEvent(onCancel)
  const [caption] = useState(captionLines)
  useLayoutEffect(() => {
    const capture = openCamera({
      video: video.current, canvas: canvas.current, includeAudio, captionLines: caption,
      status: (phase, seconds) => setStage({ phase, seconds }),
      complete: clip => complete(clip), failed: message => failed(message),
    })
    camera.current = capture
    return () => { capture.release(); camera.current = null }
  }, [includeAudio, caption])
  const { phase, seconds } = stage
  const recording = phase === 'recording'
  return <div className="exercise-video-dialog">
    <div className="camera-preview">
      <video ref={video} playsInline muted aria-hidden="true" />
      <canvas className="exercise-video-preview" aria-label="Camera preview" ref={canvas} width="720" height="720" />
    </div>
    <div role="status" className="camera-status">
      {recording ? <strong role="timer">Recording · 0:{String(seconds).padStart(2, '0')} / 1:00</strong>
        : phase === 'ready' ? includeAudio ? 'Microphone on · 1 minute maximum' : '1 minute maximum'
          : phase === 'opening' ? 'Opening camera' : 'Finishing recording'}
    </div>
    <div className="exercise-video-choices">
      <button data-action-size="video" className="secondary-button" type="button" disabled={phase === 'finishing'} onClick={() => onCancel()}>Cancel</button>
      <button data-action-size="video" className={recording ? 'danger-button' : 'primary-button'} type="button"
        disabled={!recording && phase !== 'ready'} onClick={() => recording ? camera.current?.finish() : camera.current?.start()}>
        {recording ? 'Stop' : phase === 'ready' ? 'Start' : <BusyLabel>{phase === 'opening' ? 'Opening' : 'Finishing'}</BusyLabel>}
      </button>
    </div>
  </div>
}
