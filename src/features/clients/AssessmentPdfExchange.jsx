import { ClientFileActivity, useChangedPerson, useObsoleteDecision } from './useClientDecision.js'
import { rejectedReview, unavailableReview, unsavedEdits } from '../../app/rejectedReview.js'
import { useNotifications } from '../../components/NotificationProvider.jsx'
import { ASSESSMENT_FORMS } from '../../app/assessmentForms.js'
import { recordReturnEvent } from '../../app/returnDiagnostics.js'
import BusyLabel from '../../components/BusyLabel.jsx'
import PdfAction from '../../components/PdfAction.jsx'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import { useContext, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import ConfirmDialog from '../../components/ConfirmDialog.jsx'
import { browserReportService, reportShareError } from '../../services/reportService.js'
import useAssessmentArchive from './useAssessmentArchive.js'
import useReviewLifetime from '../../hooks/useReviewLifetime.js'
import { encodeFormFiles, validPdfContent } from '../../utils/formPdfFiles.js'

export default function AssessmentPdfExchange({ archive: shared, person, definition, services, disabled, verifying = false, onSaved, onRejected, onRecovered, onEditChange, onSubmitting, autoPrepare = true }) {
  const { runAction } = useNotifications()
  const input = useRef(null)
  const [state, setState] = useState(null)
  const [retained, setRetained] = useState(null)
  const [action, setAction] = useState(null)
  const [waiting, setWaiting] = useState(null)
  useLayoutEffect(() => {
    if (action !== 'save' || !onSubmitting) return
    onSubmitting(true)
    return () => onSubmitting(false)
  }, [action, onSubmitting])
  const busy = action !== null
  // Returning from a native share sheet rechecks access. Keep the prepared
  // dialog mounted, but allow no file actions until that check settles.
  const blocked = disabled || verifying || busy
  const locked = Boolean(disabled || busy || waiting || state)
  const spinner = waiting?.name ?? action
  const [error, setError] = useState('')
  const live = useRef(true)
  const [recovered, setRecovered] = useState(false)
  const archive = useAssessmentArchive({ person, services, shared, owner: !definition, enabled: !disabled, idle: autoPrepare && !definition && recovered && !locked && !verifying })
  const changed = useChangedPerson(person)
  const beginFile = useReviewLifetime(Boolean(changed), JSON.stringify([person.id, person.version]))
  const setFileTasks = useContext(ClientFileActivity)
  const active = Boolean(waiting || action || state)
  useLayoutEffect(() => {
    if (!active || !setFileTasks) return
    setFileTasks(count => count + 1)
    return () => setFileTasks(count => count - 1)
  }, [active, setFileTasks])
  // A preparation can outlive the original person. Allow a submitted import
  // or native share to finish under its own receipt or result.
  const preparing = Boolean(waiting || action === 'export' || action === 'import')
  useObsoleteDecision(changed && (preparing || Boolean(state && !state.uncertain && !busy)), () => {
    setWaiting(null)
    setState(null)
    archive.discard()
    if (definition && state) void onRejected?.().catch(() => {})
  }, preparing || state?.mode === 'export' ? 'The client changed — review the latest details before trying again.' : undefined)
  const confirmed = useEffectEvent(receipt => onRecovered?.(receipt.input.personId, receipt.result.importId))
  useEffect(() => {
    live.current = true
    let current = true
    services.recoverAssessmentPdfImport({ personId: person.id }).then(value => {
      if (!current) return
      if (value.recovered?.input.personId === person.id) {
        confirmed(value.recovered)
        return
      }
      if (value.pending?.personId === person.id && (!definition || value.pending.files.length === 1 && value.pending.files[0].filename === definition.source)) {
        setRetained({ mode: 'import', input: value.pending, uncertain: true })
        setError('Open Import to check your unconfirmed files.')
      } else if (!value.pending) setRecovered(true)
    }).catch(failure => { if (current) setError(failure.message) })
    return () => { current = false; live.current = false }
  }, [person.id, services, definition])
  if (disabled && state?.mode === 'export') setState(null)
  useEffect(() => { onEditChange?.(Boolean(state)); return () => onEditChange?.(false) }, [state, onEditChange])
  const perform = async (name, work) => {
    if (blocked) return
    setAction(name)
    setError('')
    const current = name === 'import' || name === 'export' ? beginFile() : () => live.current
    try { await work(current) }
    catch (failure) { if (current()) setError(failure.message || 'The form operation could not be completed.') }
    finally { if (live.current) setAction(null) }
  }
  const prepare = () => perform('export', async current => {
    recordReturnEvent('pdf-export-request')
    const result = await archive.prepare()
    if (!current()) return
    if (!result) throw new Error('The forms changed. Try exporting again.')
    recordReturnEvent('pdf-export-ready')
    if (definition) {
      const file = result.files.find(item => item.name === definition.source)
      if (!file) throw new Error('This form was missing from the returned PDFs.')
      return browserReportService.download(file)
    }
    setState({ mode: 'export', ...result })
  })
  const review = files => perform('import', async current => {
    if (definition && (files.length !== 1 || files[0].name !== definition.source)) throw new Error('Choose the original PDF for this form.')
    if (new Set(files.map(file => file.name)).size !== files.length || files.some(file => !ASSESSMENT_FORMS.some(form => form.source === file.name))) {
      throw new Error('Choose each original assessment PDF once with its original filename.')
    }
    const input = { personId: person.id, files: await encodeFormFiles(files) }
    if (!current()) return
    if (input.files.some(file => !validPdfContent(file.content))) throw new Error('Choose the original assessment PDFs with valid PDF content.')
    recordReturnEvent('pdf-preview-request')
    const preview = await services.reviewAssessmentPdfs(input)
    if (!current()) return
    if (definition && preview.rows?.some(row => row.formId !== definition.id)) throw new Error('The returned PDF does not match this form.')
    setState({ mode: 'import', input: { ...input, expected: preview.expected }, preview })
  })
  // Android can report focus before the picker delivers its files. Only defer
  // preparation, never the native gesture, the share itself or a confirmed write.
  const start = (name, files) => {
    if (locked) return
    if (verifying || changed) {
      recordReturnEvent('pdf-wait-access')
      setError('')
      setWaiting({ name, files })
    } else if (files) void review(files)
    else void prepare()
  }
  const resume = useEffectEvent(() => {
    setWaiting(null)
    if (waiting.files) void review(waiting.files)
    else void prepare()
  })
  useEffect(() => {
    if (!waiting || changed) return
    const cancel = () => {
      setWaiting(null)
      setError('Could not verify access to the forms. Please try again.')
    }
    if (disabled || state) return cancel()
    if (!verifying) return resume()
    const timer = setTimeout(cancel, 10000)
    return () => clearTimeout(timer)
  }, [waiting, verifying, disabled, state, changed])
  const openPicker = () => {
    archive.discard()
    if (retained) {
      setState(retained)
      setError('')
      return
    }
    recordReturnEvent('pdf-picker-open')
    try {
      // WebKit can silently ignore showPicker() on a hidden file input.
      if (navigator.userActivation?.isActive === false) throw new Error('Tap required')
      input.current.click()
    } catch {
      recordReturnEvent('pdf-picker-failed')
      setError('Could not open the file picker. Tap Import again.')
    }
  }
  const save = () => perform('save', async () => {
    try {
      await services.importAssessmentPdfs(state.uncertain ? { ...state.input, retryOnly: true } : state.input)
    } catch (failure) {
      if (live.current && onRejected && rejectedReview(failure)) {
        setRetained(null)
        // Refreshing can retire this dialog. Keep the outcome with the same
        // notification scope and never retry the rejected import.
        await runAction(async () => {
          try { return await onRejected() } catch { return null }
        }, latest => ({
          tone: 'error', message: latest
            ? unsavedEdits('The health forms changed', 'review the latest forms before importing again')
            : unavailableReview('health form'),
        }))
        if (live.current) setState(null)
        return
      }
      if (live.current && state.uncertain && failure.assessmentImportPending === false) {
        setRetained(null)
        setState(null)
      } else if (live.current && (failure.assessmentImportPending ?? !(failure.status >= 400 && failure.status < 500))) {
        const pending = { ...state, uncertain: true }
        setRetained(pending)
        setState(pending)
      }
      throw failure
    }
    if (!live.current) return
    setRetained(null)
    await onSaved()
    if (live.current) setState(null)
  })
  const close = () => { if (!busy) { setState(null); setError('') } }
  let canShare = false
  try { canShare = Boolean(state?.files && navigator.share && navigator.canShare?.({ files: state.files })) } catch { /* Download remains available. */ }
  return <div className="assessment-pdf-exchange">
    <div ref={archive.toolbar} className="assessment-pdf-actions" role="group" aria-label="Assessment PDFs">
      <PdfAction label={definition ? 'Export this form' : 'Share All 11 Forms'} title={definition ? 'Export this form' : 'Export all 11 forms'} disabled={locked} busy={spinner === 'export'} onClick={() => start('export')} />
      <PdfAction icon="import" label={definition ? 'Import this form' : 'Import Forms'} disabled={locked} busy={spinner === 'import'} onClick={openPicker} />
      <input ref={input} hidden autoComplete="off" type="file" multiple={!definition} accept="application/pdf,.pdf" aria-label="Import returned assessment PDFs" disabled={locked}
        onChange={event => {
          recordReturnEvent('pdf-picker-return')
          const files = Array.from(event.target.files ?? [])
          event.target.value = ''
          if (files.length) start('import', files)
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
      busyLabel={action === 'save' && 'Saving'} confirmLabel="Import"
      confirmDisabled={blocked || state.preview?.rows.some(row => row.status === 'blocked')}
      cancelDisabled={busy} onConfirm={save} onCancel={close}>
      <p>Each PDF replaces all answers, including blanks, and saves the form as a draft.</p>
      {!state.preview && state.input.files.map(file => <p key={file.filename}>{file.filename}</p>)}
      {state.preview?.rows.map(row => <div key={row.formId} className="assessment-import-row">
          <strong>{row.title}</strong>
          {row.status === 'blocked' && <FailureFeedback error={row.reason} />}
        </div>)}
      {error && <FailureFeedback error={error} />}
    </ConfirmDialog>}
  </div>
}
