import { MAX_EXERCISE_VIDEO_SECONDS, MAX_PREPARED_EXERCISE_VIDEO_BYTES } from '../../app/video.js'
import { drawCaptionPanel, drawCoveredVideo, recorderMimeType } from './exerciseVideo.js'

const stopTracks = stream => stream?.getTracks().forEach(track => track.stop())
const limit = MAX_EXERCISE_VIDEO_SECONDS * 1000

// Encode the same captioned frames the Trainer sees. Never hold a second,
// camera-resolution original or send the user into a native file picker.
export function openCamera({ video, canvas, includeAudio, captionLines, status, failed, complete }) {
  let camera, output, recorder, frame, deadline, started, duration, lastTick, previousFrame
  let phase = 'opening'
  const chunks = []
  let bytes = 0
  function release() {
    if (phase === 'closed') return
    phase = 'closed'
    clearTimeout(deadline)
    cancelAnimationFrame(frame)
    document.removeEventListener('visibilitychange', hidden)
    window.removeEventListener('pagehide', interrupt)
    if (recorder) {
      recorder.onstop = recorder.onerror = recorder.ondataavailable = null
      try { if (recorder.state !== 'inactive') recorder.stop() }
      catch { /* Track cleanup still runs if the encoder has already failed. */ }
    }
    stopTracks(output)
    stopTracks(camera)
    video.srcObject = null
    canvas.width = canvas.height = 0
    chunks.length = 0
  }
  function fail(message) {
    if (phase === 'closed') return
    release()
    failed(message)
  }
  function interrupt() {
    fail('Camera interrupted. Nothing was saved. Keep OneFitfinity open and record again.')
  }
  function hidden() { if (document.hidden) interrupt() }
  function finish() {
    if (phase !== 'recording') return
    if (document.hidden || recorder.state !== 'recording') return interrupt()
    phase = 'finishing'
    duration = Math.min(performance.now() - started, limit) / 1000
    clearTimeout(deadline)
    deadline = setTimeout(() => fail('The recording could not finish. Nothing was saved.'), 10000)
    status('finishing')
    try { recorder.stop() } catch { interrupt() }
  }
  function save() {
    if (phase !== 'finishing' || !bytes || duration <= 0) return interrupt()
    const type = (recorder.mimeType || chunks[0].type).split(';')[0]
    if (!['video/mp4', 'video/webm'].includes(type)) return fail('Unsupported camera format. Nothing was saved. Use Attach.')
    const blob = new Blob(chunks, { type })
    release()
    complete({ blob, duration, processed: true, source: 'recorded', audioIncluded: includeAudio, name: type === 'video/mp4' ? 'recording.mp4' : 'recording.webm' })
  }
  function start() {
    if (phase !== 'ready' || document.hidden) return
    try {
      output = canvas.captureStream(24)
      if (includeAudio) output.addTrack(camera.getAudioTracks()[0])
      const mimeType = recorderMimeType(includeAudio)
      recorder = new MediaRecorder(output, {
        ...(mimeType ? { mimeType } : {}), videoBitsPerSecond: 520000,
        ...(includeAudio ? { audioBitsPerSecond: 64000 } : {}),
      })
      recorder.ondataavailable = ({ data }) => {
        if (!data.size || phase === 'closed') return
        bytes += data.size
        if (bytes > MAX_PREPARED_EXERCISE_VIDEO_BYTES) return fail('Recording exceeded 5 MB. Nothing was saved. Record a shorter clip.')
        chunks.push(data)
      }
      recorder.onerror = () => fail('Recording failed. Nothing was saved. Try again or use Attach.')
      recorder.onstop = save
      recorder.start(500)
      started = performance.now()
      phase = 'recording'
      deadline = setTimeout(finish, limit)
      status('recording', 0)
    } catch { fail('Recording could not start. Check camera access or use Attach.') }
  }
  function preview() {
    if (phase === 'closed') return
    canvas.width = canvas.height = 720
    const context = canvas.getContext('2d', { alpha: false })
    if (!context) return fail('Camera preview is unavailable. Use Attach.')
    drawCaptionPanel(context, captionLines, 360, 360, 720)
    function paint() {
      if (phase === 'closed' || phase === 'finishing') return
      const now = performance.now()
      if (now - previousFrame < 1000 / 24) { frame = requestAnimationFrame(paint); return }
      previousFrame = now
      if (video.readyState >= 2 && video.videoWidth && video.videoHeight) {
        try { drawCoveredVideo(context, video, 0, 0, 360, 720) }
        catch { interrupt(); return }
        if (phase === 'opening') {
          clearTimeout(deadline)
          phase = 'ready'
          status('ready')
        }
      }
      if (phase === 'recording') {
        if (now - started >= limit) return finish()
        const tick = Math.floor((now - started) / 1000)
        if (tick !== lastTick) { lastTick = tick; status('recording', tick) }
      }
      frame = requestAnimationFrame(paint)
    }
    paint()
  }
  async function connect() {
    if (!navigator.mediaDevices?.getUserMedia || !globalThis.MediaRecorder || !canvas.captureStream) {
      return fail('This browser cannot record in OneFitfinity. Use Attach to choose a saved video.')
    }
    document.addEventListener('visibilitychange', hidden)
    window.addEventListener('pagehide', interrupt)
    deadline = setTimeout(() => fail('Camera did not open. Check permissions and try again.'), 30000)
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 720 }, height: { ideal: 720 }, frameRate: { ideal: 24, max: 30 } },
        audio: includeAudio,
      })
      if (phase === 'closed') { stopTracks(stream); return }
      camera = stream
      if (!camera.getVideoTracks().length || (includeAudio && !camera.getAudioTracks().length)) return interrupt()
      camera.getTracks().forEach(track => track.addEventListener('ended', interrupt, { once: true }))
      video.srcObject = camera
      await video.play()
      preview()
    } catch (error) {
      const device = includeAudio ? 'Camera or microphone' : 'Camera'
      fail(error.name === 'NotAllowedError' ? device + ' access denied. Allow access in your browser or use Attach.'
        : device + ' unavailable. Close other camera apps or use Attach.')
    }
  }
  void connect()
  return { start, finish, release }
}
