import { recordReturnEvent } from '../../app/returnDiagnostics.js'
import BusyLabel from '../../components/BusyLabel.jsx'
import PdfAction from '../../components/PdfAction.jsx'
import useReadRetention from '../../hooks/useReadRetention.js'
import { originalPdfHistoryKey } from '../../services/apiPortalClientReads.js'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import { useEffect, useRef, useState } from 'react'
import ConfirmDialog from '../../components/ConfirmDialog.jsx'
import { assessmentFields, assessmentForm } from '../../app/assessmentForms.js'
import { browserReportService, reportShareError } from '../../services/reportService.js'
import useAssessmentArchive from './useAssessmentArchive.js'
import { encodeFormFiles, formFiles } from '../../utils/formPdfFiles.js'
import { formatTimestamp } from '../../utils/date.js'

export default function AssessmentPdfExchange({ person, services, disabled, onSaved, onEditChange, timeZone }) {
  const input = useRef(null)
  const [state, setState] = useState(null)
  useReadRetention(state?.mode === 'history' ? [originalPdfHistoryKey({ personId: person.id, offset: state.page.offset })] : [])
  const [action, setAction] = useState(null)
  const busy = action !== null
  const locked = disabled || busy || Boolean(state)
  const [error, setError] = useState('')
  const live = useRef(true)
  const [recovered, setRecovered] = useState(false)
  const archive = useAssessmentArchive({ person, services, enabled: !disabled, idle: recovered && !locked })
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
  useEffect(() => { onEditChange(Boolean(state)); return () => onEditChange(false) }, [state, onEditChange])
  const perform = async (name, work) => {
    if (busy || disabled) return
    setAction(name)
    setError('')
    try { await work() }
    catch (failure) { if (live.current) setError(failure.message || 'The form operation could not be completed.') }
    finally { if (live.current) setAction(null) }
  }
  const prepare = () => perform('export', async () => {
    const result = await archive.prepare()
    if (live.current && result) setState({ mode: 'export', ...result })
  })
  const review = files => perform('import', async () => {
    const input = { personId: person.id, files: await encodeFormFiles(files) }
    if (!live.current) return
    recordReturnEvent('pdf-preview-request')
    const preview = await services.reviewAssessmentPdfs(input)
    if (live.current) setState({ mode: 'import', input: { ...input, expected: preview.expected }, preview })
  })
  const save = () => perform('save', async () => {
    try {
      await services.importAssessmentPdfs(state.input)
      if (live.current) { setState(null); onSaved() }
    } catch (failure) {
      if (live.current && !(failure.status >= 400 && failure.status < 500)) setState(value => ({ ...value, uncertain: true }))
      throw failure
    }
  })
  const close = () => { if (!busy) { setState(null); setError('') } }
  const history = offset => perform(state?.mode === 'history' ? (offset > state.page.offset ? 'next' : 'previous') : 'history', async () => {
    const page = await services.readOriginalAssessmentPdfs({ personId: person.id, offset })
    if (live.current) setState({ mode: 'history', page })
  })
  let canShare = false
  try { canShare = Boolean(state?.files && navigator.share && navigator.canShare?.({ files: state.files })) } catch { /* Download remains available. */ }
  return <div className="assessment-pdf-exchange">
    <div ref={archive.toolbar} className="assessment-pdf-actions" role="group" aria-label="Assessment PDFs">
      <button type="button" data-action-size="report" className="secondary-button small pdf-history" disabled={locked} aria-busy={action === 'history'}
        onClick={() => history(0)} aria-label="Imported PDF History">PDF History{action === 'history' && <BusyLabel />}</button>
      <PdfAction label="Share All 11 Forms" title="Export all 11 forms" disabled={locked} busy={action === 'export'} onClick={prepare} />
      <PdfAction icon="import" label="Import Forms" disabled={locked} busy={action === 'import'} onClick={() => {
        archive.discard()
        recordReturnEvent('pdf-picker-open')
        input.current?.click()
      }} />
      <input ref={input} hidden autoComplete="off" type="file" multiple accept="application/pdf,.pdf" aria-label="Import returned assessment PDFs" disabled={locked}
        onChange={event => {
          recordReturnEvent('pdf-picker-return')
          const files = Array.from(event.target.files ?? [])
          event.target.value = ''
          if (files.length) void review(files)
        }} />
    </div>
    {error && !state && <FailureFeedback error={error} />}
    {state?.mode === 'history' && <ConfirmDialog open title={`Original returned forms for ${person.name}`} hideConfirm cancelLabel="Close" onCancel={close} cancelDisabled={busy}>
      {!state.page.items.length && <p>No PDFs have been imported.</p>}
      {state.page.items.map(row => <div key={row.id}><p>{row.filename}</p><button aria-label={row.filename} data-action-size="assessment" type="button" className="secondary-button" disabled={busy} aria-busy={action === row.id} onClick={() => perform(row.id, async () => {
        const value = await services.readOriginalAssessmentPdf({ id: row.id })
        if (live.current) browserReportService.download(formFiles([value])[0])
       })}>{action === row.id ? <BusyLabel>Download</BusyLabel> : 'Download PDF'}</button><p>{formatTimestamp(row.createdAt, timeZone)}</p></div>)}
      <div className="inline-actions">
        <button data-action-size="assessment" type="button" className="secondary-button" disabled={busy || !state.page.offset} onClick={() => history(state.page.offset - 25)}>{action === 'previous' ? <BusyLabel>Previous</BusyLabel> : 'Previous'}</button>
        <button data-action-size="assessment" type="button" className="secondary-button" disabled={busy || !state.page.hasMore} onClick={() => history(state.page.offset + 25)}>{action === 'next' ? <BusyLabel>Next</BusyLabel> : 'Next'}</button>
      </div>
      {error && <FailureFeedback error={error} />}
    </ConfirmDialog>}
    {state?.mode === 'export' && <ConfirmDialog open title={`Share forms for ${person.name}`} hideConfirm cancelLabel="Close" cancelDisabled={busy} onCancel={close}>
      <p>Fill and save the PDF fields digitally. Keep all filenames unchanged. Return the original files, including any partly filled forms. Do not print, scan or flatten them.</p>
      <div className="inline-actions">
        {canShare && <button data-action-size="assessment" type="button" className="primary-button" disabled={busy} onClick={() => perform('share', async () => {
          try { await navigator.share({ files: state.files }) }
          catch (failure) { if (failure.name !== 'AbortError') throw new Error(reportShareError(failure), { cause: failure }) }
        })}>{action === 'share' ? <BusyLabel>Sharing</BusyLabel> : 'Share All 11 PDFs'}</button>}
        <button data-action-size="assessment" type="button" className="secondary-button" disabled={busy} onClick={() => browserReportService.download(state.archive)} aria-label="Download All as ZIP">Download ZIP</button>
      </div>
      {!canShare && <p>Download the ZIP and share its 11 PDFs using your email or messaging app.</p>}
      {error && <FailureFeedback error={error} />}
    </ConfirmDialog>}
    {state?.mode === 'import' && <ConfirmDialog open title={`Review returned forms for ${person.name}`}
      busyLabel={action === 'save' && 'Saving'} confirmLabel={state.uncertain ? 'Check Original Import' : 'Save Drafts and Retain PDFs'}
      confirmDisabled={busy || disabled || state.preview?.rows.some(row => row.status === 'blocked')}
      cancelDisabled={busy} onConfirm={save} onCancel={close}>
      <p>Only the answers shown below will change. Blank fields preserve existing answers. Saved answers remain drafts for staff review.</p>
      {state.uncertain && <FailureFeedback error="Save not confirmed. The original files and request will be reused." />}
      {state.preview?.rows.map(row => {
        const labels = Object.fromEntries(assessmentFields(assessmentForm(row.formId)).map(field => [field.id, field.label]))
        return <section key={row.formId}><h3>{row.title}</h3><p>{row.reason}</p>
          <dl>{Object.entries(row.changes).map(([name, value]) => <div key={name}><dt>{labels[name] ?? name}</dt><dd>{String(value)}</dd></div>)}</dl>
        </section>
      })}
      {error && <FailureFeedback error={error} />}
    </ConfirmDialog>}
  </div>
}
