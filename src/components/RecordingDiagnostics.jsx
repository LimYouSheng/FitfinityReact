import { useEffect, useState } from 'react'
import { RECORDING_TRACE_CHANGED, clearRecordingTrace, downloadRecordingTrace, recordingTraceSnapshot, stopRecordingTrace, traceRecording } from '../app/recordingTrace.js'

/** Export remains accessible after the recording dialog closes or the page reloads. */
export default function RecordingDiagnostics() {
  const [state, setState] = useState(recordingTraceSnapshot)
  useEffect(() => {
    const changed = () => setState(recordingTraceSnapshot())
    const visibility = () => traceRecording(null, 'page.visibility', { hidden: document.hidden })
    const focus = () => traceRecording(null, 'page.focus')
    const blur = () => traceRecording(null, 'page.blur')
    const hide = event => traceRecording(null, 'page.hide', { persisted: event.persisted })
    const show = event => traceRecording(null, 'page.show', { persisted: event.persisted })
    const failure = event => traceRecording(null, 'page.unhandled-error', { error: event.error ?? event.reason })
    traceRecording(null, 'page.mounted')
    window.addEventListener(RECORDING_TRACE_CHANGED, changed)
    document.addEventListener('visibilitychange', visibility)
    const navigation = () => traceRecording(null, 'page.navigation')
    const listeners = { focus, blur, hashchange: navigation, pagehide: hide, pageshow: show, error: failure, unhandledrejection: failure }
    for (const [name, handler] of Object.entries(listeners)) window.addEventListener(name, handler)
    return () => {
      traceRecording(null, 'page.unmounted')
      window.removeEventListener(RECORDING_TRACE_CHANGED, changed)
      document.removeEventListener('visibilitychange', visibility)
      for (const [name, handler] of Object.entries(listeners)) window.removeEventListener(name, handler)
    }
  }, [])
  if (!state.enabled && !state.events.length) return null
  return <aside className="recording-diagnostics" aria-label="Recording diagnostics">
    <span>Recording trace {state.enabled ? 'on' : 'stopped'} · this tab only{state.storageAvailable === false ? ' · storage unavailable: export before reload' : ''}</span>
    <button type="button" className="secondary-button" onClick={downloadRecordingTrace}>Export trace</button>
    {state.enabled && <button type="button" className="secondary-button" onClick={stopRecordingTrace}>Stop trace</button>}
    <button type="button" className="secondary-button" onClick={clearRecordingTrace}>Clear trace</button>
  </aside>
}
