// Supply only the camera and microphone. The app draws and encodes real frames,
// uploads them through the API and plays back the persisted result.
export function provideCamera(page) {
  return page.evaluate(() => {
    if (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) return false
    const getUserMedia = async ({ audio }) => {
      const canvas = document.createElement('canvas')
      canvas.width = 360
      canvas.height = 720
      const context = canvas.getContext('2d')
      const stream = canvas.captureStream(24)
      let sound
      if (audio) {
        sound = new AudioContext()
        const tone = sound.createOscillator()
        const gain = sound.createGain()
        const destination = sound.createMediaStreamDestination()
        gain.gain.value = 0.2
        tone.connect(gain).connect(destination)
        tone.start()
        await sound.resume()
        stream.addTrack(destination.stream.getAudioTracks()[0])
      }
      let position = 0
      const paint = setInterval(() => {
        if (stream.getTracks().every(track => track.readyState === 'ended')) {
          clearInterval(paint)
          void sound?.close()
          return
        }
        context.fillStyle = '#28738c'
        context.fillRect(0, 0, 360, 720)
        context.fillStyle = 'white'
        context.fillRect(position++ % 330, 100, 30, 30)
      }, 40)
      return stream
    }
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia } })
    return true
  })
}
