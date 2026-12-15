import { useRef, useState } from 'react'

/** Show an explicit playback action while loading the stored clip's first frame. */
export default function ExerciseVideoPreview({ url, saving = false, onFailure }) {
  const video = useRef(null)
  const [playing, setPlaying] = useState(false)
  const play = async () => {
    try { await video.current?.play() }
    catch { onFailure() }
  }
  return <div className="exercise-video-player">
    <video ref={video} className="exercise-video-preview" src={url} controls={!saving} playsInline preload="auto"
      onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} onError={onFailure} />
    {!playing && !saving && <button type="button" className="exercise-video-play" aria-label="Play video" onClick={play}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 11 7-11 7Z" /></svg>
    </button>}
  </div>
}
