import { useState } from 'react'
import ConfirmDialog from './ConfirmDialog.jsx'
import { clearReturnDiagnostics, enableReturnDiagnostics, readReturnDiagnostics } from '../app/returnDiagnostics.js'

export default function ReturnDiagnostics() {
  const [open, setOpen] = useState(false)
  return <>
    <button data-action-size="creation" className="secondary-button" onClick={() => setOpen(true)}>App diagnostics</button>
    {open && <ReturnDiagnosticsDialog onClose={() => setOpen(false)} />}
  </>
}

export function ReturnDiagnosticsDialog({ onClose }) {
  const [report, setReport] = useState(readReturnDiagnostics)
  const [notice, setNotice] = useState('')
  const refresh = () => { setReport(readReturnDiagnostics()); setNotice('') }
  const text = JSON.stringify(report, null, 2)
  return <ConfirmDialog open title="App return diagnostics" hideConfirm cancelLabel="Close" onCancel={onClose}>
      <p>Records restarts, app returns, cache counts, load times and rotation on this device for 24 hours. No account details or credentials are recorded or uploaded.</p>
      <p>Start recording, then rotate your device or switch apps and return. Reopen this panel and copy the report. A new page ID means the page restarted.</p>
      <div className="inline-actions">
        <button data-action-size="creation" className="secondary-button" onClick={() => { const saved = enableReturnDiagnostics(); refresh(); if (!saved) setNotice('Browser storage is unavailable. Recording could not start.') }}>Start recording</button>
        <button data-action-size="creation" className="secondary-button" onClick={refresh}>Refresh report</button>
        <button data-action-size="creation" className="secondary-button" onClick={async () => { try { const latest = readReturnDiagnostics(); setReport(latest); await navigator.clipboard.writeText(JSON.stringify(latest, null, 2)); setNotice('Report copied.') } catch { setNotice('Copy unavailable. Select and copy the report below.') } }}>Copy report</button>
        <button data-action-size="creation" className="secondary-button" onClick={() => { clearReturnDiagnostics(); refresh() }}>Stop and clear</button>
      </div>
      <p role="status">{notice || (report?.until ? 'Recording enabled.' : 'Recording off.')}</p>
      <textarea aria-label="Diagnostic report" readOnly rows={10} value={text ?? ''} />
    </ConfirmDialog>
}
