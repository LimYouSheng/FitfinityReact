import { recordReturnEvent } from '../../app/returnDiagnostics.js'
import BusyLabel from '../../components/BusyLabel.jsx'
import PdfAction from '../../components/PdfAction.jsx'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import { useEffect, useRef, useState } from 'react'
import ConfirmDialog from '../../components/ConfirmDialog.jsx'
import { browserReportService, reportShareError } from '../../services/reportService.js'
import useAssessmentArchive from './useAssessmentArchive.js'
import { encodeFormFiles } from '../../utils/formPdfFiles.js'

export default function AssessmentPdfExchange({ person, definition, services, disabled, verifying = false, onSaved, onEditChange, autoPrepare = true }) {
  const input = useRef(null)
  const [state, setState] = useState(null)
  const [action, setAction] = useState(null)
  const busy = action !== null
  // Returning from a native share sheet rechecks access. Keep the prepared
  // dialog mounted, but allow no file actions until that check settles.
  const blocked = disabled || verifying || busy
  const locked = blocked || Boolean(state)
  const [error, setError] = useState('')
  const live = useRef(true)
  const [recovered, setRecovered] = useState(false)
  const archive = useAssessmentArchive({ person, services, enabled: !disabled, idle: autoPrepare && !definition && recovered && !locked })
  useEffect(() => {
    live.current = true
    services.recoverAssessmentPdfImport().then(value => {
      if (!live.current) return
      if (value.pending?.personId === person.id) setState({ mode: 'import', input: value.pending, uncertain: true })
      else if (!value.pending) setRecovered(true)
    }).catch(failure => { if (live.current) setError(failure.message) })
    return () => { live.current = false }
  }, [person.id, services])
  if (disabled && state?.mode === 'export') setState(null)
  useEffect(() => { onEditChange?.(Boolean(state)); return () => onEditChange?.(false) }, [state, onEditChange])
  const perform = async (name, work) => {
    if (blocked) return
    setAction(name)
    setError('')
    try { await work() }
    catch (failure) { if (live.current) setError(failure.message || 'The form operation could not be completed.') }
    finally { if (live.current) setAction(null) }
  }
  const prepare = () => perform('export', async () => {
    const result = await archive.prepare()
    if (definition && result) {
      const file = result.files.find(item => item.name === definition.source)
      if (!file) throw new Error('This form was missing from the returned PDFs.')
      return browserReportService.download(file)
    }
    if (live.current && result) setState({ mode: 'export', ...result })
  })
  const review = files => perform('import', async () => {
    if (definition && (files.length !== 1 || files[0].name !== definition.source)) throw new Error('Choose the original PDF for this form.')
    const input = { personId: person.id, files: await encodeFormFiles(files) }
    if (!live.current) return
    recordReturnEvent('pdf-preview-request')
    const preview = await services.reviewAssessmentPdfs(input)
    if (definition && preview.rows?.some(row => row.formId !== definition.id)) throw new Error('The returned PDF does not match this form.')
    if (live.current) setState({ mode: 'import', input: { ...input, expected: preview.expected }, preview })
  })
  const save = () => perform('save', async () => {
    try {
      await services.importAssessmentPdfs(state.input)
    } catch (failure) {
      if (live.current && !(failure.status >= 400 && failure.status < 500)) setState(value => ({ ...value, uncertain: true }))
      throw failure
    }
    if (!live.current) return
    await onSaved()
    if (live.current) setState(null)
  })
  const close = () => { if (!busy) { setState(null); setError('') } }
  let canShare = false
  try { canShare = Boolean(state?.files && navigator.share && navigator.canShare?.({ files: state.files })) } catch { /* Download remains available. */ }
  return <div className="assessment-pdf-exchange">
    <div ref={archive.toolbar} className="assessment-pdf-actions" role="group" aria-label="Assessment PDFs">
      <PdfAction label={definition ? 'Export this form' : 'Share All 11 Forms'} title={definition ? 'Export this form' : 'Export all 11 forms'} disabled={locked} busy={action === 'export'} onClick={prepare} />
      <PdfAction icon="import" label={definition ? 'Import this form' : 'Import Forms'} disabled={locked} busy={action === 'import'} onClick={() => {
        archive.discard()
        recordReturnEvent('pdf-picker-open')
        input.current?.click()
      }} />
      <input ref={input} hidden autoComplete="off" type="file" multiple={!definition} accept="application/pdf,.pdf" aria-label="Import returned assessment PDFs" disabled={locked}
        onChange={event => {
          recordReturnEvent('pdf-picker-return')
          const files = Array.from(event.target.files ?? [])
          event.target.value = ''
          if (files.length) void review(files)
        }} />
    </div>
    {error && !state && <FailureFeedback error={error} />}
    {state?.mode === 'export' && <ConfirmDialog open title={`Share forms · ${person.name}`} hideConfirm cancelLabel={null} cancelDisabled={busy} onCancel={close}>
      <p>Fill in the PDFs digitally and return them with the original filenames.</p>
      <div className="inline-actions">
        {canShare && <button data-action-size="assessment" type="button" className="primary-button" disabled={blocked} onClick={() => perform('share', async () => {
          try { await navigator.share({ files: state.files }) }
          catch (failure) { if (failure.name !== 'AbortError') throw new Error(reportShareError(failure, 'assessment'), { cause: failure }) }
        })}>{action === 'share' ? <BusyLabel>Sharing</BusyLabel> : verifying ? <BusyLabel>Share All 11 PDFs</BusyLabel> : 'Share All 11 PDFs'}</button>}
        <button data-action-size="assessment" type="button" className="secondary-button" disabled={blocked} onClick={() => browserReportService.download(state.archive)} aria-label="Download All as ZIP">
          {verifying && !canShare ? <BusyLabel>Download ZIP</BusyLabel> : 'Download ZIP'}
        </button>
      </div>
      {error && <FailureFeedback error={error} />}
    </ConfirmDialog>}
    {state?.mode === 'import' && <ConfirmDialog explicitClose open title={`Import forms · ${person.name}`}
      busyLabel={action === 'save' && 'Saving'} confirmLabel={state.uncertain ? 'Check Original Import' : 'Import'}
      confirmDisabled={blocked || state.preview?.rows.some(row => row.status === 'blocked')}
      cancelDisabled={busy} onConfirm={save} onCancel={close}>
      {state.uncertain ? <FailureFeedback error="Check the original import before trying again." /> : <>
        <p>Each PDF replaces all answers, including blanks, and saves the form as a draft.</p>
        {state.preview?.rows.map(row => <div key={row.formId} className="assessment-import-row">
          <strong>{row.title}</strong>
          {row.status === 'blocked' && <FailureFeedback error={row.reason} />}
        </div>)}
      </>}
      {error && <FailureFeedback error={error} />}
    </ConfirmDialog>}
  </div>
}
